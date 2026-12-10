import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDatabase } from '../src/main/db/database'
import { createRepositories } from '../src/main/db/repositories'
import {
  DESKTOP_DOWNLOADS_FOLDER_NAME,
  DesktopDownloadService
} from '../src/main/downloads/desktopDownloadService'
import type { CommandRunner } from '../src/main/party/partyDownloader'
import {
  DEFAULT_LIBRARY_SETTINGS,
  DEFAULT_PARTY_SETTINGS,
  type FolderRecord,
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

describe('DesktopDownloadService', () => {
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

  function setupService(options: {
    tools?: PartyToolStatus
    runner?: CommandRunner
  } = {}) {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pulsedeck-desktop-dl-'))
    tempDirs.push(rootDir)
    const userDataDir = path.join(rootDir, 'userData')
    const defaultMusicDir = path.join(rootDir, 'Music')
    fs.mkdirSync(userDataDir, { recursive: true })
    fs.mkdirSync(defaultMusicDir, { recursive: true })

    const db = createDatabase(path.join(userDataDir, 'library.db'))
    openDbs.push(db)
    const repos = createRepositories(db)

    const scanner = {
      scanFolder: vi.fn(async (folder: FolderRecord) => {
        const files = fs
          .readdirSync(folder.path)
          .filter((name) => name.endsWith('.m4a') || name.endsWith('.mp3'))
          .map((name) => path.join(folder.path, name))
        repos.tracks.upsertBatch(
          files.map((filePath) => ({
            folderId: folder.id,
            filePath,
            fileSize: 32,
            fileMtime: Date.now(),
            format: filePath.endsWith('.mp3') ? ('mp3' as const) : ('m4a' as const),
            title: 'Midnight City',
            artist: 'M83',
            album: folder.name,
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

    const watcher = { watchFolder: vi.fn() }
    const jobSnapshots: Array<ReturnType<DesktopDownloadService['getJobs']>> = []
    const onTracksChanged = vi.fn()
    const resolveLink = vi.fn(async () => ({
      title: 'Resolved Link Track',
      artist: 'Link Artist',
      artworkUrl: 'https://example.com/art.jpg'
    }))
    const searchCatalog = vi.fn(async (query: string) => [
      {
        id: 'cat-1',
        title: `${query} (Original Mix)`,
        artist: 'Catalog Artist',
        album: 'Catalog EP',
        durationSec: 215,
        artworkUrl: 'https://example.com/cover.jpg'
      }
    ])

    const service = new DesktopDownloadService({
      userDataDir,
      defaultMusicDir,
      repos,
      scanner,
      watcher,
      onJobsChanged: (jobs) => {
        jobSnapshots.push(jobs)
      },
      onTracksChanged,
      runner:
        options.runner ??
        (async (command, _args, runOpts) => {
          if (command.includes('spotdl')) {
            return { code: 1, stdout: '', stderr: 'fallback to yt-dlp' }
          }
          await fs.promises.writeFile(
            path.join(runOpts.cwd, 'M83 - Midnight City.m4a'),
            Buffer.from('AUDIO_BYTES')
          )
          return { code: 0, stdout: 'ok', stderr: '' }
        }),
      detectTools: async () => options.tools ?? createToolStatus(),
      searchCatalog,
      resolveLink
    })

    return {
      rootDir,
      userDataDir,
      defaultMusicDir,
      repos,
      scanner,
      watcher,
      jobSnapshots,
      onTracksChanged,
      resolveLink,
      searchCatalog,
      service
    }
  }

  it('detects Spotify & YouTube links in searchOnline and searches external catalog for text queries', async () => {
    const { service, resolveLink, searchCatalog } = setupService()

    const spotifyRes = await service.searchOnline(
      'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT?si=12345'
    )
    expect(spotifyRes.mode).toBe('link')
    expect(spotifyRes.link?.provider).toBe('spotify')
    expect(spotifyRes.link?.normalizedUrl).toBe(
      'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT'
    )
    expect(spotifyRes.link?.title).toBe('Resolved Link Track')
    expect(spotifyRes.toolsAvailable).toBe(true)
    expect(resolveLink).toHaveBeenCalledTimes(1)

    const ytMusicRes = await service.searchOnline(
      'https://music.youtube.com/watch?v=dQw4w9WgXcQ&feature=share'
    )
    expect(ytMusicRes.mode).toBe('link')
    expect(ytMusicRes.link?.provider).toBe('youtube')
    expect(ytMusicRes.link?.normalizedUrl).toBe(
      'https://music.youtube.com/watch?v=dQw4w9WgXcQ'
    )

    const searchRes = await service.searchOnline('Bicep Glue')
    expect(searchRes.mode).toBe('search')
    expect(searchRes.link).toBeNull()
    expect(searchRes.results).toHaveLength(1)
    expect(searchCatalog).toHaveBeenCalledWith('Bicep Glue')
  })

  it('downloads tracks into the configured permanent folder even when Party allowMissingDownloads is false', async () => {
    const { rootDir, userDataDir, repos, watcher, jobSnapshots, onTracksChanged, service } =
      setupService()

    const customDir = path.join(rootDir, 'PermanentLibrary')
    repos.settings.set('party', { ...DEFAULT_PARTY_SETTINGS, allowMissingDownloads: false })
    repos.settings.set('library', {
      ...DEFAULT_LIBRARY_SETTINGS,
      downloadFolderPath: customDir
    })

    const initialJob = await service.startDownload({
      source: 'catalog-search',
      title: 'Midnight City',
      artist: 'M83',
      postAction: 'queue-next'
    })
    expect(['queued', 'downloading', 'completed']).toContain(initialJob.status)

    // Wait for async queue completion
    await vi.waitFor(() => {
      const latest = service.getJobs().find((j) => j.id === initialJob.id)
      expect(latest?.status).toBe('completed')
    })

    const completed = service.getJobs().find((j) => j.id === initialJob.id)!
    expect(completed.toolUsed).toBe('yt-dlp')
    expect(completed.postAction).toBe('queue-next')
    expect(completed.trackId).not.toBeNull()

    const track = repos.tracks.getById(completed.trackId!)
    expect(track).not.toBeNull()
    expect(track!.filePath.startsWith(customDir)).toBe(true)
    expect(track!.filePath).not.toContain(path.join(userDataDir, 'party-downloads'))
    expect(fs.existsSync(track!.filePath)).toBe(true)
    expect(watcher.watchFolder).toHaveBeenCalledTimes(1)
    expect(onTracksChanged).toHaveBeenCalled()
    expect(jobSnapshots.some((snap) => snap.some((j) => j.status === 'completed'))).toBe(true)
  })

  it('guards against choosing party-downloads as the permanent folder and fails gracefully without CLI tools', async () => {
    const { userDataDir, defaultMusicDir, repos, service } = setupService({
      tools: createToolStatus({
        spotdl: { available: false, resolvedPath: null, version: null },
        ytDlp: { available: false, resolvedPath: null, version: null }
      })
    })

    const partyDownloadsPath = path.join(userDataDir, 'party-downloads')
    expect(service.isPartyDownloadsPath(partyDownloadsPath)).toBe(true)

    repos.settings.set('library', {
      ...DEFAULT_LIBRARY_SETTINGS,
      downloadFolderPath: partyDownloadsPath
    })
    const destination = service.resolveDownloadDestination()
    expect(destination.dir).toBe(path.join(defaultMusicDir, DESKTOP_DOWNLOADS_FOLDER_NAME))

    const failedJob = await service.startDownload({
      source: 'youtube-url',
      title: 'Test Song',
      artist: 'Test Artist',
      externalUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'
    })
    expect(failedJob.status).toBe('failed')
    expect(failedJob.errorMessage).toContain('Tools Setup')
  })
})
