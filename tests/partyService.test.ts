import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDatabase } from '../src/main/db/database'
import { createRepositories } from '../src/main/db/repositories'
import { PartyService } from '../src/main/party/partyService'
import { ArtworkCache } from '../src/main/scanner/artworkCache'
import type { FolderRecord, PartySessionState } from '../src/shared/types'

describe('PartyService HTTP API & Session Lifecycle', () => {
  const tempDirs: string[] = []
  const openDbs: Array<{ close: () => void }> = []
  const activeServices: PartyService[] = []

  afterEach(async () => {
    while (activeServices.length > 0) {
      await activeServices.pop()?.stop()
    }
    while (openDbs.length > 0) {
      try {
        openDbs.pop()?.close()
      } catch {
        // ignore close errors
      }
    }
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()
      if (dir) {
        fs.rmSync(dir, { recursive: true, force: true })
      }
    }
  })

  function setupService(autoApprove = false) {
    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pulsedeck-party-svc-'))
    tempDirs.push(userDataDir)

    const db = createDatabase(path.join(userDataDir, 'library.db'))
    openDbs.push(db)
    const repos = createRepositories(db)

    repos.settings.set('party', {
      ...repos.settings.getAll().party,
      requirePin: true,
      pin: '1357',
      autoApprove
    })

    const folder = repos.folders.add(path.join(userDataDir, 'Music'), 'Music')
    repos.tracks.upsertBatch([
      {
        folderId: folder.id,
        filePath: path.join(userDataDir, 'Music', 'daft-one-more.mp3'),
        fileSize: 1024,
        fileMtime: 1000,
        format: 'mp3',
        title: 'One More Time',
        artist: 'Daft Punk',
        album: 'Discovery',
        bpm: 123,
        camelotKey: '10B',
        duration: 320
      },
      {
        folderId: folder.id,
        filePath: path.join(userDataDir, 'Music', 'justice-genesis.mp3'),
        fileSize: 2048,
        fileMtime: 1000,
        format: 'mp3',
        title: 'Genesis',
        artist: 'Justice',
        album: 'Cross',
        bpm: 117,
        camelotKey: '4A',
        duration: 234
      }
    ])

    const states: PartySessionState[] = []
    const service = new PartyService({
      userDataDir,
      repos,
      scanner: {
        scanFolder: async (f: FolderRecord) => ({
          folderId: f.id,
          folderName: f.name,
          scanned: 0,
          total: 0,
          added: 0,
          updated: 0,
          missing: 0,
          phase: 'done' as const
        })
      },
      artworkCache: new ArtworkCache(userDataDir),
      onStateChanged: (state) => {
        states.push(state)
      },
      onTracksChanged: vi.fn()
    })
    activeServices.push(service)

    return { service, repos, states, userDataDir, track1: repos.tracks.query({ search: 'One More Time' })[0] }
  }

  it('serves CSP-protected guest HTML without innerHTML, gates with PIN, searches SQLite safely, handles approval & voting, and stops cleanly', async () => {
    const { service, track1 } = setupService(false)
    const started = await service.start('127.0.0.1', 0)
    expect(started.active).toBe(true)
    expect(started.port).toBeGreaterThan(0)

    const baseUrl = `http://127.0.0.1:${started.port}`

    // 1. Verify Guest HTML & security headers
    const htmlRes = await fetch(`${baseUrl}/`)
    expect(htmlRes.status).toBe(200)
    expect(htmlRes.headers.get('content-security-policy')).toContain("object-src 'none'")
    const html = await htmlRes.text()
    expect(html).toContain('PulseDeck Party')
    expect(html).not.toMatch(/\.innerHTML\s*=/)

    // 2. Reject invalid PIN on join
    const wrongPin = started.pin === '9999' ? '0000' : '9999'
    const badJoin = await fetch(`${baseUrl}/api/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nickname: 'Leo', pin: wrongPin })
    })
    expect(badJoin.status).toBe(401)

    // 3. Join with valid PIN
    const goodJoin = await fetch(`${baseUrl}/api/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nickname: 'Leo', pin: started.pin })
    })
    expect(goodJoin.status).toBe(200)
    const sessionData = (await goodJoin.json()) as { token: string; guestId: string; nickname: string }
    expect(sessionData.nickname).toBe('Leo')
    expect(sessionData.token.length).toBeGreaterThan(10)

    // 4. Search library tracks (including SQL wildcards safely)
    const searchRes = await fetch(`${baseUrl}/api/search?q=${encodeURIComponent('One More')}`, {
      headers: { 'x-party-token': sessionData.token }
    })
    expect(searchRes.status).toBe(200)
    const searchJson = (await searchRes.json()) as {
      localMatches: Array<{ id: number; title: string }>
    }
    expect(searchJson.localMatches).toHaveLength(1)
    expect(searchJson.localMatches[0].id).toBe(track1.id)

    // 5. Submit local request -> pending moderation -> host approves -> renderer mark-enqueued -> queued
    const reqRes = await fetch(`${baseUrl}/api/request`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-party-token': sessionData.token
      },
      body: JSON.stringify({ source: 'local', trackId: track1.id })
    })
    expect(reqRes.status).toBe(201)
    const reqPayload = (await reqRes.json()) as { mode: string; request: { id: string; status: string } }
    expect(reqPayload.request.status).toBe('pending')

    const afterApprove = service.moderateRequest(reqPayload.request.id, 'approve')
    expect(afterApprove.requests[0].status).toBe('approved')
    expect(afterApprove.requests[0].enqueuedInRenderer).toBe(false)

    const afterEnqueue = service.moderateRequest(reqPayload.request.id, 'mark-enqueued')
    expect(afterEnqueue.requests[0].status).toBe('queued')
    expect(afterEnqueue.requests[0].enqueuedInRenderer).toBe(true)

    // 6. Guest playback snapshot + voting
    service.syncPlayback({
      nowPlaying: null,
      upNext: [
        {
          trackId: track1.id,
          title: track1.title,
          artist: track1.artist,
          album: track1.album,
          duration: track1.duration,
          bpm: track1.bpm,
          camelotKey: track1.camelotKey,
          locked: true
        }
      ]
    })

    const joinGuest2 = await fetch(`${baseUrl}/api/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nickname: 'Sofia', pin: started.pin })
    })
    const guest2 = (await joinGuest2.json()) as { token: string }

    const voteRes = await fetch(`${baseUrl}/api/vote`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-party-token': guest2.token
      },
      body: JSON.stringify({ trackId: track1.id })
    })
    expect(voteRes.status).toBe(200)
    expect(service.getState().votesByTrackId[track1.id]).toBe(2)

    // 7. Stop server immediately & verify starting a new party rotates PIN and invalidates old tokens
    const stopped = await service.stop()
    expect(stopped.active).toBe(false)
    await expect(fetch(`${baseUrl}/api/health`)).rejects.toThrow()

    const restarted = await service.start('127.0.0.1', 0)
    expect(restarted.pin).toMatch(/^\d{4}$/)
    expect(restarted.pin).not.toBe(started.pin)
    const oldTokenSearch = await fetch(
      `http://127.0.0.1:${restarted.port}/api/search?q=One`,
      { headers: { 'x-party-token': sessionData.token } }
    )
    expect(oldTokenSearch.status).toBe(401)
  })

  it('auto-approves requests and converts duplicate requests for already-queued tracks into upvotes', async () => {
    const { service, track1 } = setupService(true)
    const started = await service.start('127.0.0.1', 0)
    const baseUrl = `http://127.0.0.1:${started.port}`

    const joinRes = await fetch(`${baseUrl}/api/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nickname: 'Marco', pin: started.pin })
    })
    const guest1 = (await joinRes.json()) as { token: string }

    const firstReq = await fetch(`${baseUrl}/api/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-party-token': guest1.token },
      body: JSON.stringify({ source: 'local', trackId: track1.id })
    })
    expect(firstReq.status).toBe(201)
    const firstJson = (await firstReq.json()) as { request: { id: string; status: string } }
    expect(firstJson.request.status).toBe('approved')

    const afterEnqueue = service.moderateRequest(firstJson.request.id, 'mark-enqueued')
    expect(afterEnqueue.requests[0].status).toBe('queued')

    service.syncPlayback({
      nowPlaying: null,
      upNext: [
        {
          trackId: track1.id,
          title: track1.title,
          artist: track1.artist,
          album: track1.album,
          duration: track1.duration,
          bpm: track1.bpm,
          camelotKey: track1.camelotKey,
          locked: true
        }
      ]
    })

    const joinRes2 = await fetch(`${baseUrl}/api/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nickname: 'Elena', pin: started.pin })
    })
    const guest2 = (await joinRes2.json()) as { token: string }

    const dupReq = await fetch(`${baseUrl}/api/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-party-token': guest2.token },
      body: JSON.stringify({ source: 'local', trackId: track1.id })
    })
    expect(dupReq.status).toBe(200)
    const dupJson = (await dupReq.json()) as { mode: string; voteCount: number }
    expect(dupJson.mode).toBe('upvoted')
    expect(dupJson.voteCount).toBe(2)
  })

  it('auto-cleans leftover party-downloads files on stop even across restarts', async () => {
    const { service, userDataDir } = setupService(true)
    const downloadsDir = path.join(userDataDir, 'party-downloads')
    fs.mkdirSync(downloadsDir, { recursive: true })
    const leftoverFile = path.join(downloadsDir, 'leftover.m4a')
    fs.writeFileSync(leftoverFile, Buffer.from('FAKE_AUDIO'))

    const started = await service.start('127.0.0.1', 0)
    expect(started.downloadedFilesCount).toBe(1)

    const stopped = await service.stop()
    expect(stopped.downloadedFilesCount).toBe(0)
    expect(fs.existsSync(leftoverFile)).toBe(false)
  })
})
