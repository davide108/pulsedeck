import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDatabase } from '../src/main/db/database'
import { createRepositories } from '../src/main/db/repositories'
import { PartyService } from '../src/main/party/partyService'
import { ArtworkCache } from '../src/main/scanner/artworkCache'
import type { FolderRecord, PartySessionState } from '../src/shared/types'

describe('PartyService Session Recap & Reset', () => {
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
    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pulsedeck-party-recap-'))
    tempDirs.push(userDataDir)

    const db = createDatabase(path.join(userDataDir, 'library.db'))
    openDbs.push(db)
    const repos = createRepositories(db)

    repos.settings.set('party', {
      ...repos.settings.getAll().party,
      requirePin: true,
      pin: '2468',
      autoApprove,
      allowMissingDownloads: false,
      allowMissingBookmarks: true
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
        filePath: path.join(userDataDir, 'Music', 'daft-around.mp3'),
        fileSize: 1024,
        fileMtime: 1000,
        format: 'mp3',
        title: 'Around the World',
        artist: 'daft punk',
        album: 'Homework',
        bpm: 121,
        camelotKey: '8A',
        duration: 429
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
      },
      {
        folderId: folder.id,
        filePath: path.join(userDataDir, 'Music', 'disclosure-latch.mp3'),
        fileSize: 2048,
        fileMtime: 1000,
        format: 'mp3',
        title: 'Latch',
        artist: 'Disclosure',
        album: 'Settle',
        bpm: 122,
        camelotKey: '5A',
        duration: 256
      },
      {
        folderId: folder.id,
        filePath: path.join(userDataDir, 'Music', 'mystery-id.mp3'),
        fileSize: 1024,
        fileMtime: 1000,
        format: 'mp3',
        title: 'Mystery Dub',
        artist: 'Unknown Artist',
        album: 'Bootlegs',
        bpm: 126,
        camelotKey: '9A',
        duration: 210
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

    const allTracks = repos.tracks.query({})
    const findTrack = (title: string) => {
      const found = allTracks.find((t) => t.title === title)
      if (!found) throw new Error(`Missing test track ${title}`)
      return found
    }

    return {
      service,
      repos,
      states,
      trackOneMore: findTrack('One More Time'),
      trackAround: findTrack('Around the World'),
      trackGenesis: findTrack('Genesis'),
      trackLatch: findTrack('Latch'),
      trackMystery: findTrack('Mystery Dub')
    }
  }

  async function joinGuest(
    baseUrl: string,
    pin: string,
    nickname: string,
    guestToken?: string
  ): Promise<{ token: string; guestId: string; nickname: string }> {
    const res = await fetch(`${baseUrl}/api/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nickname, pin, guestToken })
    })
    expect(res.status).toBe(200)
    return (await res.json()) as { token: string; guestId: string; nickname: string }
  }

  it('computes accurate PartySessionRecap on stop and delivers it in state updates', async () => {
    const { service, states, trackOneMore, trackAround, trackGenesis, trackLatch } =
      setupService(false)

    const started = await service.start('127.0.0.1', 0)
    expect(started.active).toBe(true)
    expect(started.lastRecap).toBeNull()

    const baseUrl = `http://127.0.0.1:${started.port}`

    // Join 3 distinct guests, plus re-join Guest 1 with existing token (should not double count)
    const guest1 = await joinGuest(baseUrl, started.pin, 'Alex')
    await joinGuest(baseUrl, started.pin, 'Alex DJ', guest1.token)
    const guest2 = await joinGuest(baseUrl, started.pin, 'Maya')
    const guest3 = await joinGuest(baseUrl, started.pin, 'Noah')

    // Request 1: One More Time (Daft Punk) by Alex DJ -> approved & queued
    const r1Res = await fetch(`${baseUrl}/api/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-party-token': guest1.token },
      body: JSON.stringify({ source: 'local', trackId: trackOneMore.id })
    })
    expect(r1Res.status).toBe(201)
    const r1 = (await r1Res.json()) as { request: { id: string } }
    service.moderateRequest(r1.request.id, 'approve')
    service.moderateRequest(r1.request.id, 'mark-enqueued')

    // Request 2: Around the World (daft punk - different casing) by Maya -> approved
    const r2Res = await fetch(`${baseUrl}/api/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-party-token': guest2.token },
      body: JSON.stringify({ source: 'local', trackId: trackAround.id })
    })
    expect(r2Res.status).toBe(201)
    const r2 = (await r2Res.json()) as { request: { id: string } }
    service.moderateRequest(r2.request.id, 'approve')

    // Request 3: Genesis (Justice) by Noah -> dismissed (should not count as accepted)
    const r3Res = await fetch(`${baseUrl}/api/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-party-token': guest3.token },
      body: JSON.stringify({ source: 'local', trackId: trackGenesis.id })
    })
    expect(r3Res.status).toBe(201)
    const r3 = (await r3Res.json()) as { request: { id: string } }
    service.moderateRequest(r3.request.id, 'dismiss')

    // Sync playback snapshot including an Auto-DJ track (Latch) that was not requested
    service.syncPlayback({
      nowPlaying: null,
      upNext: [
        {
          trackId: trackOneMore.id,
          title: trackOneMore.title,
          artist: trackOneMore.artist,
          album: trackOneMore.album,
          duration: trackOneMore.duration,
          bpm: trackOneMore.bpm,
          camelotKey: trackOneMore.camelotKey,
          locked: true
        },
        {
          trackId: trackLatch.id,
          title: trackLatch.title,
          artist: trackLatch.artist,
          album: trackLatch.album,
          duration: trackLatch.duration,
          bpm: trackLatch.bpm,
          camelotKey: trackLatch.camelotKey,
          locked: false
        }
      ]
    })

    // Maya and Noah upvote One More Time -> total 3 votes (Alex DJ + Maya + Noah)
    for (const token of [guest2.token, guest3.token]) {
      const voteRes = await fetch(`${baseUrl}/api/vote`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-party-token': token },
        body: JSON.stringify({ trackId: trackOneMore.id })
      })
      expect(voteRes.status).toBe(200)
    }

    // Alex DJ votes on Auto-DJ track Latch -> 1 vote
    const latchVoteRes = await fetch(`${baseUrl}/api/vote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-party-token': guest1.token },
      body: JSON.stringify({ trackId: trackLatch.id })
    })
    expect(latchVoteRes.status).toBe(200)

    const stopped = await service.stop()
    expect(stopped.active).toBe(false)
    expect(stopped.requests).toEqual([])
    expect(stopped.votesByTrackId).toEqual({})
    expect(stopped.requesterByTrackId).toEqual({})

    const recap = stopped.lastRecap
    expect(recap).not.toBeNull()
    expect(recap!.sessionId.length).toBeGreaterThan(0)
    expect(recap!.endedAt).toBeGreaterThanOrEqual(recap!.startedAt)
    expect(recap!.durationSec).toBeGreaterThanOrEqual(0)
    expect(recap!.totalGuests).toBe(3)
    expect(recap!.totalRequests).toBe(3)
    expect(recap!.acceptedRequests).toBe(2)
    expect(recap!.downloadedRequests).toBe(0)
    // Votes: One More Time (3 in trackVoters) + Around the World (1 in trackVoters) + Latch (1 in trackVoters) + Genesis (1 pending/dismissed request vote) = 6
    expect(recap!.totalVotesCast).toBe(6)
    expect(recap!.topArtist).toEqual({
      artist: 'Daft Punk',
      requestCount: 2
    })
    expect(recap!.mostUpvotedTrack).toEqual({
      trackId: trackOneMore.id,
      title: 'One More Time',
      artist: 'Daft Punk',
      votes: 3,
      requestedBy: 'Alex DJ'
    })

    // Confirm onStateChanged emitted the recap to the host UI
    const lastEmitted = states[states.length - 1]
    expect(lastEmitted.active).toBe(false)
    expect(lastEmitted.lastRecap).toEqual(recap)

    // Calling stop() again while already inactive must preserve lastRecap
    const stoppedAgain = await service.stop()
    expect(stoppedAgain.lastRecap).toEqual(recap)
  })

  it('excludes placeholder artists when real artists exist and resets state cleanly on second party', async () => {
    const { service, trackGenesis, trackLatch, trackMystery } = setupService(true)

    const session1 = await service.start('127.0.0.1', 0)
    const baseUrl1 = `http://127.0.0.1:${session1.port}`
    const guest1 = await joinGuest(baseUrl1, session1.pin, 'Sam')

    // Submit 2 placeholder-artist requests (Unknown Artist + External Search) and 1 real artist (Justice)
    const mysteryRes = await fetch(`${baseUrl1}/api/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-party-token': guest1.token },
      body: JSON.stringify({ source: 'local', trackId: trackMystery.id })
    })
    expect(mysteryRes.status).toBe(201)

    const extRes = await fetch(`${baseUrl1}/api/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-party-token': guest1.token },
      body: JSON.stringify({
        source: 'missing-search',
        title: 'Rare Track',
        artist: 'External Search'
      })
    })
    expect(extRes.status).toBe(201)

    const justiceRes = await fetch(`${baseUrl1}/api/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-party-token': guest1.token },
      body: JSON.stringify({ source: 'local', trackId: trackGenesis.id })
    })
    expect(justiceRes.status).toBe(201)

    const stopped1 = await service.stop()
    expect(stopped1.lastRecap).not.toBeNull()
    expect(stopped1.lastRecap!.topArtist).toEqual({
      artist: 'Justice',
      requestCount: 1
    })

    // Start a second party: lastRecap must clear and prior requests/votes must be gone
    const session2 = await service.start('127.0.0.1', 0)
    expect(session2.active).toBe(true)
    expect(session2.lastRecap).toBeNull()
    expect(session2.requests).toEqual([])
    expect(session2.votesByTrackId).toEqual({})
    expect(session2.requesterByTrackId).toEqual({})

    const baseUrl2 = `http://127.0.0.1:${session2.port}`
    const guest2 = await joinGuest(baseUrl2, session2.pin, 'Chloe')

    // Vote on an Auto-DJ queue track without submitting any requests
    service.syncPlayback({
      nowPlaying: null,
      upNext: [
        {
          trackId: trackLatch.id,
          title: trackLatch.title,
          artist: trackLatch.artist,
          album: trackLatch.album,
          duration: trackLatch.duration,
          bpm: trackLatch.bpm,
          camelotKey: trackLatch.camelotKey,
          locked: false
        }
      ]
    })

    const voteRes = await fetch(`${baseUrl2}/api/vote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-party-token': guest2.token },
      body: JSON.stringify({ trackId: trackLatch.id })
    })
    expect(voteRes.status).toBe(200)

    const stopped2 = await service.stop()
    expect(stopped2.lastRecap).not.toBeNull()
    expect(stopped2.lastRecap!.sessionId).not.toBe(stopped1.lastRecap!.sessionId)
    expect(stopped2.lastRecap!.totalGuests).toBe(1)
    expect(stopped2.lastRecap!.totalRequests).toBe(0)
    expect(stopped2.lastRecap!.acceptedRequests).toBe(0)
    expect(stopped2.lastRecap!.totalVotesCast).toBe(1)
    expect(stopped2.lastRecap!.topArtist).toBeNull()
    expect(stopped2.lastRecap!.mostUpvotedTrack).toEqual({
      trackId: trackLatch.id,
      title: 'Latch',
      artist: 'Disclosure',
      votes: 1,
      requestedBy: null
    })
  })
})
