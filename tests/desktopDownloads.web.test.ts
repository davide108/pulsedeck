// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import React, { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FilterBar } from '@/components/library/FilterBar'
import { OnlineSearchResults } from '@/components/library/OnlineSearchResults'
import { SettingsView } from '@/components/settings/SettingsView'
import {
  resetDownloadStoreHandledIds,
  useDownloadStore
} from '@/store/useDownloadStore'
import { useLibraryStore } from '@/store/useLibraryStore'
import { usePartyStore } from '@/store/usePartyStore'
import { usePlayerStore } from '@/store/usePlayerStore'
import type { IpcApi } from '@shared/ipc'
import {
  DEFAULT_APP_SETTINGS,
  DEFAULT_APPEARANCE_SETTINGS,
  DEFAULT_AUDIO_SETTINGS,
  DEFAULT_AUTO_DJ_CONFIG,
  DEFAULT_LIBRARY_SETTINGS,
  DEFAULT_PARTY_SETTINGS,
  DEFAULT_TRACK_TABLE_COLUMNS,
  type DesktopDownloadJob,
  type PartySessionState,
  type PartyToolStatus,
  type PlaylistSyncSessionState,
  type TrackRecord
} from '@shared/types'

function makeTrack(id: number, overrides: Partial<TrackRecord> = {}): TrackRecord {
  return {
    id,
    folderId: 1,
    filePath: `/music/track-${id}.flac`,
    fileSize: 12_000_000,
    fileMtime: 1_700_000_000_000,
    format: 'flac',
    title: `Track ${id}`,
    artist: `Artist ${id}`,
    album: `Album ${id}`,
    albumArtist: null,
    genre: 'Electronic',
    year: 2025,
    trackNumber: id,
    duration: 240,
    artworkPath: null,
    bpm: 124,
    bpmSource: 'analyzed',
    musicalKey: 'Am',
    camelotKey: '8A',
    keySource: 'analyzed',
    replaygainDb: -1.2,
    energy: 0.72,
    waveformPeaks: null,
    introCueSec: 8,
    outroCueSec: 225,
    hotCues: [],
    beatgridOffsetSec: null,
    analysisStatus: 'done',
    isLiked: false,
    playCount: 0,
    lastPlayedAt: null,
    isMissing: false,
    addedAt: 1_700_000_000_000,
    ...overrides
  }
}

function makePartyTools(): PartyToolStatus {
  return {
    checkedAt: 0,
    platform: 'win32',
    spotdl: { available: true, resolvedPath: 'spotdl', version: '4.2.0' },
    ytDlp: { available: true, resolvedPath: 'yt-dlp', version: '2025.01.01' },
    ffmpeg: { available: true, resolvedPath: 'ffmpeg', version: '7.0' }
  }
}

function makePartySession(): PartySessionState {
  return {
    active: false,
    port: null,
    primaryUrl: null,
    allUrls: [],
    qrSvgDataUrl: null,
    pin: '4829',
    connectedGuests: 0,
    settings: { ...DEFAULT_PARTY_SETTINGS },
    tools: makePartyTools(),
    requests: [],
    votesByTrackId: {},
    requesterByTrackId: {},
    downloadedFilesCount: 0,
    lastRecap: null
  }
}

let jobsListener: ((jobs: DesktopDownloadJob[]) => void) | null = null

function createMockIpcApi(): IpcApi {
  const noopUnsub = () => () => {}
  return {
    platform: 'win32',
    folders: {
      list: vi.fn(async () => []),
      add: vi.fn(async () => null),
      remove: vi.fn(async () => {}),
      toggleActive: vi.fn(async () => null),
      rescan: vi.fn(async () => {})
    },
    tracks: {
      query: vi.fn(async () => []),
      getById: vi.fn(async () => null),
      getFacets: vi.fn(async () => ({
        genres: [],
        keys: [],
        minBpm: null,
        maxBpm: null,
        totalTracks: 0,
        analyzedTracks: 0,
        likedTracks: 0
      })),
      getPendingAnalysis: vi.fn(async () => []),
      saveAnalysis: vi.fn(async () => {}),
      markMissing: vi.fn(async () => {}),
      revealInFolder: vi.fn(async () => {}),
      updateMetadata: vi.fn(async () => null),
      reloadMetadata: vi.fn(async () => null),
      inspectFile: vi.fn(async () => null),
      pickArtwork: vi.fn(async () => null),
      toggleLike: vi.fn(async () => null),
      setHotCue: vi.fn(async () => null),
      clearHotCue: vi.fn(async () => null),
      setBeatgridOffset: vi.fn(async () => null)
    },
    lyrics: {
      getForTrack: vi.fn(async () => null),
      save: vi.fn(async () => {
        throw new Error('not needed')
      }),
      importFile: vi.fn(async () => null),
      updateOffset: vi.fn(async () => null),
      delete: vi.fn(async () => {})
    },
    playlists: {
      list: vi.fn(async () => []),
      create: vi.fn(async () => {
        throw new Error('not needed')
      }),
      rename: vi.fn(async () => null),
      delete: vi.fn(async () => {}),
      addTrack: vi.fn(async () => {}),
      removeTrack: vi.fn(async () => {}),
      reorderTracks: vi.fn(async () => {})
    },
    history: {
      recordPlay: vi.fn(async () => {
        throw new Error('not needed')
      }),
      getRecent: vi.fn(async () => [])
    },
    settings: {
      getAll: vi.fn(async () => ({ ...DEFAULT_APP_SETTINGS })),
      set: vi.fn(async () => ({ ...DEFAULT_APP_SETTINGS }))
    },
    window: {
      minimize: vi.fn(async () => {}),
      maximizeToggle: vi.fn(async () => false),
      close: vi.fn(async () => {}),
      setMiniPlayer: vi.fn(async () => {}),
      isMaximized: vi.fn(async () => false)
    },
    updater: {
      getState: vi.fn(async () => ({
        status: 'idle' as const,
        currentVersion: '2.0.0',
        latestVersion: null,
        releaseName: null,
        releaseDate: null,
        releaseNotes: null,
        releaseUrl: null,
        downloadPercent: 0,
        bytesPerSecond: 0,
        transferredBytes: 0,
        totalBytes: 0,
        canAutoInstall: false,
        checkedAt: null,
        error: null
      })),
      checkForUpdates: vi.fn(),
      downloadUpdate: vi.fn(),
      quitAndInstall: vi.fn(async () => {}),
      openReleasePage: vi.fn(async () => {})
    },
    party: {
      getState: vi.fn(async () => makePartySession()),
      start: vi.fn(async () => makePartySession()),
      stop: vi.fn(async () => makePartySession()),
      updateSettings: vi.fn(async () => makePartySession()),
      regeneratePin: vi.fn(async () => makePartySession()),
      checkTools: vi.fn(async () => makePartyTools()),
      moderateRequest: vi.fn(async () => makePartySession()),
      clearRequests: vi.fn(async () => makePartySession()),
      cleanDownloads: vi.fn(async () => makePartySession()),
      syncPlayback: vi.fn(),
      openTvWindow: vi.fn(async () => true),
      closeTvWindow: vi.fn(async () => {}),
      isTvWindowOpen: vi.fn(async () => false),
      getPlaybackSnapshot: vi.fn(async () => ({ nowPlaying: null, upNext: [] })),
      sendTvSpectrum: vi.fn(),
      sendTvCommand: vi.fn()
    },
    sync: {
      getState: vi.fn(async () => null as unknown as PlaylistSyncSessionState),
      startPlaylist: vi.fn(async () => null as unknown as PlaylistSyncSessionState),
      stop: vi.fn(async () => null as unknown as PlaylistSyncSessionState)
    },
    downloads: {
      searchOnline: vi.fn(async (query: string) => ({
        mode: 'search' as const,
        query,
        link: null,
        results: [],
        toolsAvailable: true
      })),
      start: vi.fn(async (input) => ({
        id: 'job-1',
        source: input.source,
        title: input.title,
        artist: input.artist,
        album: input.album ?? null,
        artworkUrl: input.artworkUrl ?? null,
        externalUrl: input.externalUrl ?? null,
        postAction: input.postAction ?? 'library',
        status: 'queued' as const,
        toolUsed: null,
        trackId: null,
        errorMessage: null,
        createdAt: 0,
        updatedAt: 0
      })),
      cancel: vi.fn(async () => []),
      clearFinished: vi.fn(async () => []),
      getJobs: vi.fn(async () => []),
      pickFolder: vi.fn(async () => 'D:\\Music\\My Downloads'),
      getDefaultFolder: vi.fn(async () => 'C:\\Users\\test\\Music\\PulseDeck Downloads')
    },
    events: {
      onScanProgress: vi.fn(noopUnsub),
      onTracksChanged: vi.fn(noopUnsub),
      onMediaCommand: vi.fn(noopUnsub),
      onWindowStateChanged: vi.fn(noopUnsub),
      onUpdateState: vi.fn(noopUnsub),
      onPartyState: vi.fn(noopUnsub),
      onPartyTvState: vi.fn(noopUnsub),
      onPartyPlayback: vi.fn(noopUnsub),
      onPartySpectrum: vi.fn(noopUnsub),
      onPartyTvCommand: vi.fn(noopUnsub),
      onSyncState: vi.fn(noopUnsub),
      onDownloadJobs: vi.fn((cb) => {
        jobsListener = cb
        return () => {
          if (jobsListener === cb) jobsListener = null
        }
      })
    }
  }
}

const activeMounts: Array<{ root: Root; container: HTMLDivElement }> = []

async function mount(element: ReactElement) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  activeMounts.push({ root, container })
  await act(async () => {
    root.render(element)
  })
  return { root, container }
}

function setReactInputValue(input: HTMLInputElement, value: string) {
  const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  valueSetter?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  jobsListener = null
  resetDownloadStoreHandledIds()
  Object.defineProperty(window, 'api', {
    configurable: true,
    writable: true,
    value: createMockIpcApi()
  })

  useDownloadStore.setState({
    jobs: [],
    defaultDownloadFolder: 'C:\\Users\\test\\Music\\PulseDeck Downloads',
    isInitialized: true
  })

  useLibraryStore.setState({
    activeView: 'tracks',
    workspaceMode: 'listen',
    activeSettingsTab: 'library',
    visibleTableColumns: { ...DEFAULT_TRACK_TABLE_COLUMNS },
    allTracks: [],
    tracks: [],
    folders: [],
    playlists: [],
    filter: {
      search: '',
      genre: null,
      camelotKey: null,
      bpmMin: null,
      bpmMax: null,
      folderId: null,
      sortBy: undefined,
      sortDir: 'asc'
    },
    isInitialized: true,
    refreshAll: vi.fn(async () => {})
  })

  usePlayerStore.setState({
    autoDjConfig: { ...DEFAULT_AUTO_DJ_CONFIG },
    audioSettings: { ...DEFAULT_AUDIO_SETTINGS },
    appearanceSettings: { ...DEFAULT_APPEARANCE_SETTINGS },
    librarySettings: { ...DEFAULT_LIBRARY_SETTINGS },
    autoDjQueue: [],
    toasts: []
  })

  usePartyStore.setState({
    session: makePartySession(),
    setupModalOpen: false
  })
})

afterEach(async () => {
  while (activeMounts.length > 0) {
    const entry = activeMounts.pop()
    if (!entry) continue
    await act(async () => {
      entry.root.unmount()
    })
    entry.container.remove()
  }
  document.body.innerHTML = ''
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('PulseDeck Desktop Search & Download Pipeline', () => {
  it('automatically detects pasted Spotify links inside FilterBar search and triggers link downloads', async () => {
    vi.useFakeTimers()
    const spotifyUrl = 'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT?si=abc'

    vi.mocked(window.api.downloads.searchOnline).mockResolvedValue({
      mode: 'link',
      query: spotifyUrl,
      link: {
        provider: 'spotify',
        normalizedUrl: 'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT',
        title: 'Midnight City',
        artist: 'M83',
        artworkUrl: null
      },
      results: [],
      toolsAvailable: true
    })

    function Harness() {
      const search = useLibraryStore((s) => s.filter.search ?? '')
      return React.createElement(
        React.Fragment,
        null,
        React.createElement(FilterBar),
        React.createElement(OnlineSearchResults, { query: search, localMatchCount: 0 })
      )
    }

    const { container } = await mount(React.createElement(Harness))
    const input = container.querySelector(
      'input[aria-label="Filter library tracks"]'
    ) as HTMLInputElement

    await act(async () => {
      setReactInputValue(input, spotifyUrl)
    })

    expect(container.querySelector('[data-detected-link-card="spotify"]')).not.toBeNull()

    await act(async () => {
      vi.advanceTimersByTime(100)
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(window.api.downloads.searchOnline).toHaveBeenCalledWith(spotifyUrl)
    expect(container.textContent).toContain('Midnight City')
    expect(container.textContent).toContain('M83')

    const downloadBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Download'
    ) as HTMLButtonElement
    await act(async () => {
      downloadBtn.click()
    })

    expect(window.api.downloads.start).toHaveBeenCalledWith(
      expect.objectContaining({
        source: 'spotify-url',
        externalUrl: 'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT',
        title: 'Midnight City',
        artist: 'M83',
        postAction: 'library'
      })
    )
  })

  it('automatically searches external catalog, flags owned tracks, and runs Up Next post-action on completion', async () => {
    vi.useFakeTimers()
    const ownedTrack = makeTrack(1, { title: 'Glue', artist: 'Bicep' })
    const downloadedTrack = makeTrack(55, { title: 'Apricots', artist: 'Bicep' })
    const addTrackToAutoDjQueue = vi.fn()

    useLibraryStore.setState({ allTracks: [ownedTrack] })
    usePlayerStore.setState({ addTrackToAutoDjQueue })

    vi.mocked(window.api.tracks.getById).mockResolvedValue(downloadedTrack)
    vi.mocked(window.api.downloads.searchOnline).mockResolvedValue({
      mode: 'search',
      query: 'Bicep',
      link: null,
      results: [
        {
          id: '1',
          title: 'Glue',
          artist: 'Bicep',
          album: 'Bicep',
          durationSec: 269,
          artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/art/300x300bb.jpg'
        },
        {
          id: '2',
          title: 'Apricots',
          artist: 'Bicep',
          album: 'Isles',
          durationSec: 246,
          artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/apricots/300x300bb.jpg'
        }
      ],
      toolsAvailable: true
    })

    const cleanup = await useDownloadStore.getState().init()

    const { container } = await mount(
      React.createElement(OnlineSearchResults, { query: 'Bicep', localMatchCount: 0 })
    )

    await act(async () => {
      vi.advanceTimersByTime(350)
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(window.api.downloads.searchOnline).toHaveBeenCalledWith('Bicep')
    expect(container.textContent).toContain('In Library')

    // External HTTPS artwork renders with no-referrer policy and falls back on error
    const artImgs = Array.from(container.querySelectorAll('img'))
    expect(artImgs.length).toBeGreaterThanOrEqual(2)
    expect(artImgs[0].getAttribute('referrerpolicy')).toBe('no-referrer')
    await act(async () => {
      artImgs[0].dispatchEvent(new Event('error'))
    })
    expect(container.querySelectorAll('img')).toHaveLength(artImgs.length - 1)

    // Index HTML CSP allows remote HTTPS artwork thumbnails
    const indexHtml = readFileSync(resolve(__dirname, '../src/renderer/index.html'), 'utf8')
    expect(indexHtml).toMatch(/img-src[^;]*https:/)

    const queueApricotsBtn = container.querySelector(
      'button[aria-label="Download Apricots and add to Up Next"]'
    ) as HTMLButtonElement
    expect(queueApricotsBtn).not.toBeNull()

    await act(async () => {
      queueApricotsBtn.click()
    })

    expect(window.api.downloads.start).toHaveBeenCalledWith(
      expect.objectContaining({
        source: 'catalog-search',
        title: 'Apricots',
        artist: 'Bicep',
        postAction: 'queue-next'
      })
    )

    // Simulate main-process completion event
    await act(async () => {
      jobsListener?.([
        {
          id: 'job-1',
          source: 'catalog-search',
          title: 'Apricots',
          artist: 'Bicep',
          album: 'Isles',
          artworkUrl: null,
          externalUrl: null,
          postAction: 'queue-next',
          status: 'completed',
          toolUsed: 'yt-dlp',
          trackId: 55,
          errorMessage: null,
          createdAt: 0,
          updatedAt: 1
        }
      ])
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(addTrackToAutoDjQueue).toHaveBeenCalledWith(downloadedTrack)
    cleanup()
  })

  it('exposes the permanent Download Folder setting inside Settings > Library & DSP Analyzer', async () => {
    const { container } = await mount(React.createElement(SettingsView))
    expect(container.textContent).toContain('Download Folder')
    expect(container.textContent).toContain('PulseDeck Downloads')

    const chooseBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Choose Folder'
    ) as HTMLButtonElement
    expect(chooseBtn).toBeDefined()

    await act(async () => {
      chooseBtn.click()
    })
    expect(window.api.downloads.pickFolder).toHaveBeenCalledTimes(1)
    expect(usePlayerStore.getState().librarySettings.downloadFolderPath).toBe(
      'D:\\Music\\My Downloads'
    )
  })
})
