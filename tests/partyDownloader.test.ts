import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDatabase } from '../src/main/db/database'
import { createRepositories } from '../src/main/db/repositories'
import {
  PARTY_DOWNLOADS_FOLDER_NAME,
  PartyDownloader,
  buildSpotdlArgs,
  buildYtdlpArgs,
  type CommandRunner
} from '../src/main/party/partyDownloader'
import {
  DEFAULT_PARTY_SETTINGS,
  type FolderRecord,
  type PartyGuestRequest,
  type PartyToolStatus
} from '../src/shared/types'

function createToolStatus(overrides: Partial<PartyToolStatus> = {}): PartyToolStatus {
  return {
    checkedAt: Date.now(),
    platform: process.platform,
    spotdl: { available: true, resolvedPath: '/usr/local/bin/spotdl', version: '4.2.0' },
    ytDlp: { available: true, resolvedPath: '/usr/local/bin/yt-dlp', version: '2025.01.01' },
    ffmpeg: { available: true, resolvedPath: '/usr/local/bin/ffmpeg', version: '7.0' },
    ...overrides
  }
}

function makeRequest(overrides: Partial<PartyGuestRequest> = {}): PartyGuestRequest {
  const now = Date.now()
  return {
    id: 'req-1',
    guestId: 'guest-1',
    guestName: 'Mia',
    source: 'missing-search',
    status: 'approved',
    createdAt: now,
    updatedAt: now,
    trackId: null,
    title: 'Midnight City',
    artist: 'M83',
    album: null,
    durationSec: 243,
    artworkUrl: null,
    externalUrl: null,
    voteGuestIds: ['guest-1'],
    voteCount: 1,
    enqueuedInRenderer: false,
    ...overrides
  }
}

describe('PartyDownloader', () => {
  const tempDirs: string[] = []
  const openDbs: Array<{ close: () => void }> = []

  afterEach(() => {
    while (openDbs.length > 0) {
      try {
        openDbs.pop()?.close()
      } catch {
        // ignore cleanup error
      }
    }
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()
      if (dir) {
        fs.rmSync(dir, { recursive: true, force: true })
      }
    }
  })

  it('always places "--" before external targets in spotdl and yt-dlp args to prevent flag injection', () => {
    const maliciousQuery = '--exec "echo pwned" && rm -rf /'
    const spotdlArgs = buildSpotdlArgs(maliciousQuery, '/tmp/stage', '/usr/bin/ffmpeg')
    const sepIdx = spotdlArgs.indexOf('--')
    expect(sepIdx).toBeGreaterThan(-1)
    expect(spotdlArgs[sepIdx + 1]).toBe(maliciousQuery)

    const ytdlpArgs = buildYtdlpArgs(`ytsearch1:${maliciousQuery}`, '/tmp/stage/%(title)s.%(ext)s', true)
    const ytSepIdx = ytdlpArgs.indexOf('--')
    expect(ytSepIdx).toBeGreaterThan(-1)
    expect(ytdlpArgs[ytSepIdx + 1]).toBe(`ytsearch1:${maliciousQuery}`)
  })

  it('falls back from spotdl to yt-dlp, promotes audio from outside-folder staging, indexes into SQLite, and cleans up', async () => {
    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pulsedeck-party-dl-'))
    tempDirs.push(userDataDir)

    const db = createDatabase(path.join(userDataDir, 'library.db'))
    openDbs.push(db)
    const repos = createRepositories(db)

    const invocations: Array<{ command: string; args: string[]; cwd: string }> = []
    const runner: CommandRunner = async (command, args, options) => {
      invocations.push({ command, args, cwd: options.cwd })
      if (command.includes('spotdl')) {
        return { code: 1, stdout: '', stderr: 'Spotify rate limit reached' }
      }
      // Simulate yt-dlp writing an extracted m4a file inside staging dir (options.cwd)
      await fs.promises.writeFile(path.join(options.cwd, 'M83 - Midnight City.m4a'), Buffer.from('FAKE_AUDIO_BYTES'))
      return { code: 0, stdout: 'Done', stderr: '' }
    }

    const scanner = {
      scanFolder: vi.fn(async (folder: FolderRecord) => {
        const files = fs
          .readdirSync(folder.path)
          .filter((name) => name.endsWith('.m4a'))
          .map((name) => path.join(folder.path, name))
        repos.tracks.upsertBatch(
          files.map((filePath) => ({
            folderId: folder.id,
            filePath,
            fileSize: 16,
            fileMtime: Date.now(),
            format: 'm4a' as const,
            title: 'Midnight City',
            artist: 'M83',
            album: 'Party Downloads',
            duration: 243
          }))
        )
        return {
          folderId: folder.id,
          folderName: folder.name,
          scanned: files.length,
          total: files.length,
          added: files.length,
          updated: 0,
          missing: 0,
          phase: 'done' as const
        }
      })
    }

    const emitTracksChanged = vi.fn()
    const downloader = new PartyDownloader({
      userDataDir,
      repos,
      scanner,
      emitTracksChanged,
      getSettings: () => ({ ...DEFAULT_PARTY_SETTINGS }),
      getTools: () => createToolStatus(),
      runner
    })

    const result = await downloader.enqueue(makeRequest())

    expect(result.toolUsed).toBe('yt-dlp')
    expect(invocations).toHaveLength(2)
    expect(invocations[0].command).toContain('spotdl')
    expect(invocations[1].command).toContain('yt-dlp')
    // Staging happens in party-staging, completely outside party-downloads
    expect(invocations[1].cwd).toContain('party-staging')
    expect(result.track.filePath).toContain(path.join(userDataDir, 'party-downloads'))
    expect(fs.existsSync(result.track.filePath)).toBe(true)
    expect(emitTracksChanged).toHaveBeenCalledTimes(1)
    expect(repos.folders.list().some((f) => f.name === PARTY_DOWNLOADS_FOLDER_NAME)).toBe(true)
    expect(await downloader.getDownloadedFilesCount()).toBe(1)

    await downloader.cleanDownloads()
    expect(await downloader.getDownloadedFilesCount()).toBe(0)
    expect(repos.folders.list().some((f) => f.name === PARTY_DOWNLOADS_FOLDER_NAME)).toBe(false)
    expect(emitTracksChanged).toHaveBeenCalledTimes(2)
  })
})
