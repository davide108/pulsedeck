import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createDatabase } from '../src/main/db/database'
import { createRepositories } from '../src/main/db/repositories'
import { ArtworkCache } from '../src/main/scanner/artworkCache'
import { PlaylistSyncService } from '../src/main/sync/playlistSyncService'
import type { PlaylistSyncManifest, PlaylistSyncSessionState } from '../src/shared/types'

describe('PlaylistSyncService HTTP Server & Transfer Flow', () => {
  const tempDirs: string[] = []
  const openDbs: Array<{ close: () => void }> = []
  const activeServices: PlaylistSyncService[] = []

  afterEach(async () => {
    while (activeServices.length > 0) {
      await activeServices.pop()?.stop()
    }
    while (openDbs.length > 0) {
      try {
        openDbs.pop()?.close()
      } catch {
        // Ignore DB close errors
      }
    }
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()
      if (dir) {
        fs.rmSync(dir, { recursive: true, force: true })
      }
    }
  })

  async function setupEnvironment() {
    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pulsedeck-sync-test-'))
    tempDirs.push(userDataDir)

    const musicDir = path.join(userDataDir, 'Music')
    fs.mkdirSync(musicDir, { recursive: true })

    const track1Bytes = Buffer.from('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'utf8')
    const track2Bytes = Buffer.from('FLAC_AUDIO_PAYLOAD_FOR_TRACK_2', 'utf8')
    const outOfPlaylistBytes = Buffer.from('OUTSIDE_TRACK_DO_NOT_SERVE', 'utf8')

    const track1Path = path.join(musicDir, 'Track One.mp3')
    const track2Path = path.join(musicDir, 'Track Two.flac')
    const outsidePath = path.join(musicDir, 'Secret Track.mp3')

    fs.writeFileSync(track1Path, track1Bytes)
    fs.writeFileSync(track2Path, track2Bytes)
    fs.writeFileSync(outsidePath, outOfPlaylistBytes)

    const artworkCache = new ArtworkCache(userDataDir)
    const artBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02])
    const artFilename = await artworkCache.save(artBytes, 'image/png')

    const db = createDatabase(path.join(userDataDir, 'library.db'))
    openDbs.push(db)
    const repos = createRepositories(db)

    const folder = repos.folders.add(musicDir, 'Music')
    repos.tracks.upsertBatch([
      {
        folderId: folder.id,
        filePath: track1Path,
        fileSize: track1Bytes.length,
        fileMtime: 1000,
        format: 'mp3',
        title: 'Track One',
        artist: 'Artist Alpha',
        album: 'Album A',
        artworkPath: artFilename,
        duration: 185
      },
      {
        folderId: folder.id,
        filePath: track2Path,
        fileSize: track2Bytes.length,
        fileMtime: 1001,
        format: 'flac',
        title: 'Track Two',
        artist: 'Artist Beta',
        album: 'Album B',
        duration: 210
      },
      {
        folderId: folder.id,
        filePath: outsidePath,
        fileSize: outOfPlaylistBytes.length,
        fileMtime: 1002,
        format: 'mp3',
        title: 'Secret Track',
        artist: 'Artist Gamma',
        album: 'Album C',
        duration: 150
      }
    ])

    const allTracks = repos.tracks.query({})
    const t1 = allTracks.find((t) => t.title === 'Track One')!
    const t2 = allTracks.find((t) => t.title === 'Track Two')!
    const tOut = allTracks.find((t) => t.title === 'Secret Track')!

    const playlist = repos.playlists.create('Road Trip', 'Weekend mix')
    repos.playlists.addTrack(playlist.id, t1.id)
    repos.playlists.addTrack(playlist.id, t2.id)
    repos.tracks.toggleLike(t2.id, true)

    const states: PlaylistSyncSessionState[] = []
    const service = new PlaylistSyncService({
      repos,
      artworkCache,
      preferredPort: 0,
      bindHost: '127.0.0.1',
      onStateChanged: (state) => {
        states.push(state)
      }
    })
    activeServices.push(service)

    return {
      service,
      states,
      playlist,
      t1,
      t2,
      tOut,
      track1Bytes,
      track2Bytes,
      artBytes
    }
  }

  it('serves playlist manifest, enforces token/PIN auth + rate limits, streams Range/artwork, and stops cleanly', async () => {
    const env = await setupEnvironment()
    const state = await env.service.startPlaylist({
      type: 'playlist',
      playlistId: env.playlist.id
    })

    expect(state.active).toBe(true)
    expect(state.playlistName).toBe('Road Trip')
    expect(state.totalTracks).toBe(2)
    expect(state.totalBytes).toBe(env.track1Bytes.length + env.track2Bytes.length)
    expect(state.pin).toMatch(/^\d{4}$/)
    expect(state.token.length).toBeGreaterThanOrEqual(16)
    expect(state.qrSvgDataUrl).toContain('data:image/svg+xml')

    const baseUrl = `http://127.0.0.1:${state.port}`

    // Helper page renders playlist info cleanly without auth
    const helperRes = await fetch(`${baseUrl}/sync?token=${state.token}`)
    expect(helperRes.status).toBe(200)
    const helperHtml = await helperRes.text()
    expect(helperHtml).toContain('Road Trip')
    expect(helperHtml).toContain(state.pin)

    // Unauthenticated manifest request returns 401
    const unauthRes = await fetch(`${baseUrl}/api/sync/v1/manifest`)
    expect(unauthRes.status).toBe(401)

    // Token auth succeeds and returns exact ordered manifest
    const manifestRes = await fetch(`${baseUrl}/api/sync/v1/manifest?token=${state.token}`)
    expect(manifestRes.status).toBe(200)
    const manifest = (await manifestRes.json()) as PlaylistSyncManifest
    expect(manifest.protocolVersion).toBe(1)
    expect(manifest.sourceType).toBe('playlist')
    expect(manifest.playlistName).toBe('Road Trip')
    expect(manifest.tracks.map((t) => t.filename)).toEqual(['Track One.mp3', 'Track Two.flac'])
    expect(manifest.tracks[0].hasArtwork).toBe(true)
    expect(manifest.tracks[1].hasArtwork).toBe(false)

    // PIN header auth also works
    const pinManifestRes = await fetch(`${baseUrl}/api/sync/v1/manifest`, {
      headers: { 'X-Sync-Pin': state.pin }
    })
    expect(pinManifestRes.status).toBe(200)

    // Out-of-playlist track ID returns 404 (strict session allowlist)
    const outsideRes = await fetch(
      `${baseUrl}/api/sync/v1/tracks/${env.tOut.id}/file`,
      { headers: { 'X-Sync-Token': state.token } }
    )
    expect(outsideRes.status).toBe(404)

    // Full download streams exact bytes and updates transferredTrackIds
    const dlRes = await fetch(`${baseUrl}${manifest.tracks[0].downloadPath}`, {
      headers: { 'X-Sync-Token': state.token }
    })
    expect(dlRes.status).toBe(200)
    expect(dlRes.headers.get('content-type')).toBe('audio/mpeg')
    expect(dlRes.headers.get('accept-ranges')).toBe('bytes')
    const dlBuf = Buffer.from(await dlRes.arrayBuffer())
    expect(dlBuf.equals(env.track1Bytes)).toBe(true)

    // Partial HTTP Range download returns 206 with exact slice
    const rangeRes = await fetch(`${baseUrl}${manifest.tracks[1].downloadPath}`, {
      headers: {
        'X-Sync-Token': state.token,
        Range: 'bytes=0-9'
      }
    })
    expect(rangeRes.status).toBe(206)
    expect(rangeRes.headers.get('content-range')).toBe(
      `bytes 0-9/${env.track2Bytes.length}`
    )
    const rangeBuf = Buffer.from(await rangeRes.arrayBuffer())
    expect(rangeBuf.equals(env.track2Bytes.subarray(0, 10))).toBe(true)

    // Artwork endpoint streams cached PNG
    const artRes = await fetch(`${baseUrl}${manifest.tracks[0].artworkPath}`, {
      headers: { 'X-Sync-Token': state.token }
    })
    expect(artRes.status).toBe(200)
    expect(artRes.headers.get('content-type')).toBe('image/png')
    const artBuf = Buffer.from(await artRes.arrayBuffer())
    expect(artBuf.equals(env.artBytes)).toBe(true)

    // Completion report updates session completion state
    const completeRes = await fetch(`${baseUrl}/api/sync/v1/complete`, {
      method: 'POST',
      headers: {
        'X-Sync-Token': state.token,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        matchedCount: 1,
        downloadedCount: 1,
        skippedCount: 0,
        deviceName: 'Test Pixel Phone'
      })
    })
    expect(completeRes.status).toBe(200)

    const updatedState = env.service.getState()
    expect(updatedState.manifestFetchedCount).toBe(2)
    expect(updatedState.transferredTrackIds).toContain(env.t1.id)
    expect(updatedState.bytesSent).toBeGreaterThanOrEqual(env.track1Bytes.length + 10)
    expect(updatedState.completion).toMatchObject({
      matchedCount: 1,
      downloadedCount: 1,
      skippedCount: 0,
      deviceName: 'Test Pixel Phone'
    })

    // Wrong PIN lockouts return 429 after 10 failures
    for (let i = 0; i < 10; i++) {
      const badRes = await fetch(`${baseUrl}/api/sync/v1/manifest`, {
        headers: { 'X-Sync-Pin': '0000' }
      })
      expect(badRes.status).toBe(401)
    }
    const lockedRes = await fetch(`${baseUrl}/api/sync/v1/manifest`, {
      headers: { 'X-Sync-Pin': '0000' }
    })
    expect(lockedRes.status).toBe(429)

    // Stop shuts down server and resets state
    const stopped = await env.service.stop()
    expect(stopped.active).toBe(false)
    expect(stopped.port).toBeNull()
    await expect(fetch(`${baseUrl}/api/sync/v1/manifest?token=${state.token}`)).rejects.toThrow()
  })

  it('supports exporting Liked Songs as a sync session', async () => {
    const env = await setupEnvironment()
    const state = await env.service.startPlaylist({ type: 'liked' })

    expect(state.active).toBe(true)
    expect(state.playlistName).toBe('Liked Songs')
    expect(state.totalTracks).toBe(1)

    const baseUrl = `http://127.0.0.1:${state.port}`
    const res = await fetch(`${baseUrl}/api/sync/v1/manifest?token=${state.token}`)
    expect(res.status).toBe(200)
    const manifest = (await res.json()) as PlaylistSyncManifest
    expect(manifest.sourceType).toBe('liked')
    expect(manifest.tracks.map((t) => t.trackId)).toEqual([env.t2.id])
  })

  it('supports exporting a single track or multiple selected tracks over Wi-Fi', async () => {
    const env = await setupEnvironment()

    // Single track
    const singleState = await env.service.startPlaylist({
      type: 'tracks',
      trackIds: [env.t1.id]
    })
    expect(singleState.active).toBe(true)
    expect(singleState.playlistName).toBe('Track One')
    expect(singleState.totalTracks).toBe(1)

    const singleBaseUrl = `http://127.0.0.1:${singleState.port}`
    const singleRes = await fetch(`${singleBaseUrl}/api/sync/v1/manifest?token=${singleState.token}`)
    expect(singleRes.status).toBe(200)
    const singleManifest = (await singleRes.json()) as PlaylistSyncManifest
    expect(singleManifest.sourceType).toBe('tracks')
    expect(singleManifest.playlistName).toBe('Track One')
    expect(singleManifest.tracks.map((t) => t.trackId)).toEqual([env.t1.id])

    // Outside track must remain blocked
    const blockedRes = await fetch(
      `${singleBaseUrl}/api/sync/v1/tracks/${env.tOut.id}/file?token=${singleState.token}`
    )
    expect(blockedRes.status).toBe(404)

    // Multiple selected tracks (order preserved, duplicate IDs deduplicated)
    const multiState = await env.service.startPlaylist({
      type: 'tracks',
      trackIds: [env.t2.id, env.t1.id, env.t2.id]
    })
    expect(multiState.active).toBe(true)
    expect(multiState.playlistName).toBe('2 Selected Songs')
    expect(multiState.totalTracks).toBe(2)

    const multiBaseUrl = `http://127.0.0.1:${multiState.port}`
    const multiRes = await fetch(`${multiBaseUrl}/api/sync/v1/manifest?token=${multiState.token}`)
    expect(multiRes.status).toBe(200)
    const multiManifest = (await multiRes.json()) as PlaylistSyncManifest
    expect(multiManifest.sourceType).toBe('tracks')
    expect(multiManifest.tracks.map((t) => t.trackId)).toEqual([env.t2.id, env.t1.id])

    // Empty selection throws a clear error
    await expect(
      env.service.startPlaylist({ type: 'tracks', trackIds: [] })
    ).rejects.toThrow('No playable audio files found on disk for the selected songs.')
  })
})
