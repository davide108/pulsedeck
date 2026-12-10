// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import React, { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CamelotWheel } from '@/components/crate/CamelotWheel'
import { CrateView } from '@/components/crate/CrateView'
import { TrackInspectorPanel } from '@/components/crate/TrackInspectorPanel'
import { useLibraryStore } from '@/store/useLibraryStore'
import { usePartyStore } from '@/store/usePartyStore'
import { usePlayerStore } from '@/store/usePlayerStore'
import {
  computeCrateSummary,
  computeSetlistTransitionBadge,
  filterCrateTracks
} from '@/utils/crateSetlist'
import type { IpcApi } from '@shared/ipc'
import {
  DEFAULT_APPEARANCE_SETTINGS,
  DEFAULT_APP_SETTINGS,
  DEFAULT_AUDIO_SETTINGS,
  DEFAULT_AUTO_DJ_CONFIG,
  DEFAULT_LIBRARY_SETTINGS,
  DEFAULT_PARTY_SETTINGS,
  DEFAULT_TRACK_TABLE_COLUMNS,
  type FolderRecord,
  type PartySessionState,
  type PartyToolStatus,
  type PlaylistRecord,
  type PlaylistSyncSessionState,
  type TrackLyricsRecord,
  type TrackRecord,
  type TrackTechnicalInfo
} from '@shared/types'

const REPO_ROOT = resolve(__dirname, '..')

function readRepoFile(relPath: string): string {
  return readFileSync(resolve(REPO_ROOT, relPath), 'utf8')
}

function makeTrack(id: number, overrides: Partial<TrackRecord> = {}): TrackRecord {
  return {
    id,
    folderId: 1,
    filePath: `/Music/track-${id}.flac`,
    fileSize: 32_000_000,
    fileMtime: 1_700_000_000_000,
    format: 'flac',
    title: `Track ${id}`,
    artist: `Artist ${id}`,
    album: `Album ${id}`,
    albumArtist: `Artist ${id}`,
    genre: 'Melodic Techno',
    year: 2024,
    trackNumber: id,
    duration: 300,
    artworkPath: null,
    bpm: 124,
    bpmSource: 'analyzed',
    musicalKey: 'Am',
    camelotKey: '8A',
    keySource: 'analyzed',
    replaygainDb: -6.4,
    energy: 0.78,
    waveformPeaks: [0.3, 0.7, 0.9],
    introCueSec: 8,
    outroCueSec: 260,
    hotCues: [
      { slot: 0, timeSec: 16, label: 'Drop', color: '#ef4444' },
      { slot: 1, timeSec: 96, label: 'Break', color: '#f59e0b' }
    ],
    beatgridOffsetSec: 0,
    analysisStatus: 'done',
    isMissing: false,
    playCount: id,
    lastPlayedAt: null,
    addedAt: 1_700_000_000_000 + id * 1000,
    metadataEditedAt: null,
    isLiked: false,
    likedAt: null,
    ...overrides
  }
}

function makePartyTools(): PartyToolStatus {
  return {
    platform: 'win32',
    checkedAt: 1_700_000_000_000,
    spotdl: { available: false, resolvedPath: null, version: null },
    ytDlp: { available: false, resolvedPath: null, version: null },
    ffmpeg: { available: false, resolvedPath: null, version: null }
  }
}

function makePartySession(overrides: Partial<PartySessionState> = {}): PartySessionState {
  return {
    active: false,
    port: DEFAULT_PARTY_SETTINGS.port,
    pin: DEFAULT_PARTY_SETTINGS.pin,
    allUrls: [],
    primaryUrl: null,
    qrSvgDataUrl: null,
    connectedGuests: 0,
    settings: { ...DEFAULT_PARTY_SETTINGS },
    tools: makePartyTools(),
    requests: [],
    votesByTrackId: {},
    requesterByTrackId: {},
    downloadedFilesCount: 0,
    lastRecap: null,
    ...overrides
  }
}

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
        genres: ['Melodic Techno', 'Deep House'],
        keys: ['8A', '9A'],
        minBpm: 120,
        maxBpm: 128,
        totalTracks: 10,
        analyzedTracks: 8,
        likedTracks: 2
      })),
      getPendingAnalysis: vi.fn(async () => []),
      saveAnalysis: vi.fn(async () => {}),
      markMissing: vi.fn(async () => {}),
      revealInFolder: vi.fn(async () => {}),
      updateMetadata: vi.fn(async () => null),
      reloadMetadata: vi.fn(async () => null),
      inspectFile: vi.fn(async (trackId: number): Promise<TrackTechnicalInfo> => ({
        trackId,
        filePath: `/Music/track-${trackId}.flac`,
        fileExists: true,
        fileSize: 32_000_000,
        container: 'FLAC',
        codec: 'FLAC',
        codecProfile: null,
        bitrate: 1_642_000,
        sampleRate: 48_000,
        bitsPerSample: 24,
        numberOfChannels: 2,
        lossless: true,
        duration: 300,
        hasEmbeddedLyrics: false
      })),
      pickArtwork: vi.fn(async () => null),
      toggleLike: vi.fn(async () => null),
      setHotCue: vi.fn(async () => null),
      clearHotCue: vi.fn(async () => null),
      setBeatgridOffset: vi.fn(async () => null)
    },
    lyrics: {
      getForTrack: vi.fn(async (trackId: number): Promise<TrackLyricsRecord> => ({
        trackId,
        syncedLyrics: '[00:10.00] Line one',
        plainLyrics: 'Line one',
        source: 'lrclib',
        providerTrackName: null,
        providerArtistName: null,
        isInstrumental: false,
        offsetMs: 0,
        updatedAt: 1_700_000_000_000
      })),
      save: vi.fn(async () => null as unknown as TrackLyricsRecord),
      importFile: vi.fn(async () => null),
      updateOffset: vi.fn(async () => null),
      delete: vi.fn(async () => {})
    },
    playlists: {
      list: vi.fn(async () => []),
      create: vi.fn(async () => null as never),
      rename: vi.fn(async () => null),
      delete: vi.fn(async () => {}),
      addTrack: vi.fn(async () => {}),
      removeTrack: vi.fn(async () => {}),
      reorderTracks: vi.fn(async () => {})
    },
    history: {
      recordPlay: vi.fn(async () => ({
        id: 1,
        trackId: 1,
        durationPlayedSec: 0,
        wasSkippedEarly: false,
        source: 'manual' as const,
        playedAt: Date.now()
      })),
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
      checkForUpdates: vi.fn(async () => ({} as never)),
      downloadUpdate: vi.fn(async () => ({} as never)),
      quitAndInstall: vi.fn(async () => {}),
      openReleasePage: vi.fn(async () => {})
    },
    party: {
      getState: vi.fn(async () => makePartySession()),
      start: vi.fn(async () => makePartySession({ active: true })),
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
      getState: vi.fn(async (): Promise<PlaylistSyncSessionState> => ({
        active: false,
        sessionId: null,
        source: null,
        playlistName: null,
        totalTracks: 0,
        totalBytes: 0,
        port: null,
        primaryUrl: null,
        syncUrl: null,
        allUrls: [],
        qrSvgDataUrl: null,
        pin: '4829',
        token: '',
        manifestFetchedCount: 0,
        transferredTrackIds: [],
        bytesSent: 0,
        currentTransferTrackTitle: null,
        lastClientActivityAt: null,
        completion: null
      })),
      startPlaylist: vi.fn(async (source): Promise<PlaylistSyncSessionState> => ({
        active: true,
        sessionId: 'sync-1',
        source,
        playlistName: 'Late Night Deep',
        totalTracks: 2,
        totalBytes: 64_000_000,
        port: 4646,
        primaryUrl: 'http://192.168.1.25:4646',
        syncUrl: 'http://192.168.1.25:4646/sync?token=abc',
        allUrls: ['http://192.168.1.25:4646'],
        qrSvgDataUrl: null,
        pin: '4829',
        token: 'abc',
        manifestFetchedCount: 0,
        transferredTrackIds: [],
        bytesSent: 0,
        currentTransferTrackTitle: null,
        lastClientActivityAt: null,
        completion: null
      })),
      stop: vi.fn(async () => ({} as PlaylistSyncSessionState))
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
        id: 'dl-1',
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
      pickFolder: vi.fn(async () => null),
      getDefaultFolder: vi.fn(async () => '/Music/PulseDeck Downloads')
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
      onDownloadJobs: vi.fn(noopUnsub)
    }
  }
}

const activeMounts: Array<{ root: Root; container: HTMLDivElement }> = []

async function mount(element: ReactElement) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(element)
  })
  activeMounts.push({ root, container })
  return { root, container }
}

function setReactInputValue(input: HTMLInputElement, value: string) {
  const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  valueSetter?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
}

function resetStores() {
  useLibraryStore.setState({
    activeView: 'folders',
    workspaceMode: 'crate',
    lastListenView: 'tracks',
    djPanelTab: 'queue',
    listenDrawerOpen: true,
    listenDrawerTab: 'now-playing',
    inspectedTrackId: null,
    commandPaletteOpen: false,
    activeSettingsTab: 'appearance',
    visibleTableColumns: { ...DEFAULT_TRACK_TABLE_COLUMNS },
    activeSmartView: 'all',
    selectedPlaylistId: null,
    selectedAlbum: null,
    selectedArtist: null,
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
    folders: [],
    tracks: [],
    allTracks: [],
    crateTracks: [],
    facets: {
      genres: [],
      keys: [],
      minBpm: null,
      maxBpm: null,
      totalTracks: 0,
      analyzedTracks: 0,
      likedTracks: 0
    },
    playlists: [],
    scanProgress: {},
    isLoadingTracks: false,
    isInitialized: true,
    errorMessage: null,
    editingTrack: null
  })

  usePlayerStore.setState({
    activeTrack: null,
    isPlaying: false,
    analysisProgress: {
      running: false,
      completed: 0,
      total: 0,
      failed: 0,
      currentTrackId: null,
      currentTitle: null
    },
    volume: 0.8,
    muted: false,
    shuffle: false,
    repeatMode: 'off',
    nowPlayingOpen: false,
    nowPlayingTab: 'visualizer',
    autoDjConfig: { ...DEFAULT_AUTO_DJ_CONFIG },
    audioSettings: { ...DEFAULT_AUDIO_SETTINGS },
    appearanceSettings: { ...DEFAULT_APPEARANCE_SETTINGS },
    librarySettings: { ...DEFAULT_LIBRARY_SETTINGS },
    sidebarCollapsed: false,
    autoCheckUpdates: true,
    updateState: null,
    availableAudioOutputs: [],
    isSinkIdSupported: true,
    toasts: []
  })

  usePartyStore.setState({
    session: makePartySession(),
    setupModalOpen: false,
    enlargedQrOpen: false,
    recapModalOpen: false,
    activeRecap: null,
    errorMessage: null
  })
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  Object.defineProperty(window, 'api', {
    configurable: true,
    writable: true,
    value: createMockIpcApi()
  })
  window.ResizeObserver = class MockResizeObserver {
    private cb: ResizeObserverCallback
    constructor(cb: ResizeObserverCallback) {
      this.cb = cb
    }
    observe(target: Element) {
      this.cb(
        [
          {
            target,
            contentRect: {
              width: 1280,
              height: 800,
              top: 0,
              left: 0,
              bottom: 800,
              right: 1280,
              x: 0,
              y: 0,
              toJSON: () => ({})
            } as DOMRectReadOnly,
            borderBoxSize: [{ inlineSize: 1280, blockSize: 800 }],
            contentBoxSize: [{ inlineSize: 1280, blockSize: 800 }],
            devicePixelContentBoxSize: []
          }
        ],
        this as unknown as ResizeObserver
      )
    }
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1280)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(800)
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(1280)
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(800)
  resetStores()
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
  resetStores()
  vi.restoreAllMocks()
})

describe('PulseDeck 2.0 Phase 3 — Milestone M1: Crate Workspace (2.0-P3-01)', () => {
  it('crateSetlist helpers compute transition badges, filter by Camelot/BPM/search, and summarize crates', () => {
    const t1 = makeTrack(1, { title: 'Subzero', artist: 'Ben Klock', bpm: 124, camelotKey: '8A', duration: 342 })
    const t2 = makeTrack(2, { title: 'Glue', artist: 'Bicep', bpm: 125, camelotKey: '9A', duration: 269 })
    const t3 = makeTrack(3, { title: 'Clash Track', artist: 'Other', bpm: 148, camelotKey: '2B', duration: 200 })
    const t4 = makeTrack(4, { title: 'Unknown', artist: 'Mystery', bpm: null, camelotKey: null, musicalKey: null, duration: 180 })

    const highMatch = computeSetlistTransitionBadge(t1, t2)
    expect(highMatch.compatible).toBe(true)
    expect(highMatch.tier).toBe('high')
    expect(highMatch.bpmDelta).toBe(1)
    expect(highMatch.label).toContain('8A→9A')
    expect(highMatch.scorePct).toBeGreaterThanOrEqual(90)

    const clashMatch = computeSetlistTransitionBadge(t1, t3)
    expect(clashMatch.compatible).toBe(false)
    expect(clashMatch.tier).toBe('clash')
    expect(clashMatch.label).toContain('8A→2B')

    const unknownMatch = computeSetlistTransitionBadge(t4, t4)
    expect(unknownMatch.tier).toBe('unknown')
    expect(unknownMatch.bpmDelta).toBeNull()

    // Exact vs Compatible key filtering
    const all = [t1, t2, t3, t4]
    expect(
      filterCrateTracks(all, {
        camelotKey: '8A',
        includeCompatibleKeys: false,
        bpmMin: null,
        bpmMax: null
      }).map((t) => t.id)
    ).toEqual([1])

    expect(
      filterCrateTracks(all, {
        camelotKey: '8A',
        includeCompatibleKeys: true,
        bpmMin: null,
        bpmMax: null
      }).map((t) => t.id)
    ).toEqual([1, 2])

    // BPM filtering excludes null BPM and out-of-range tracks
    expect(
      filterCrateTracks(all, {
        camelotKey: null,
        includeCompatibleKeys: true,
        bpmMin: 124,
        bpmMax: 126
      }).map((t) => t.id)
    ).toEqual([1, 2])

    // Search token filtering
    expect(
      filterCrateTracks(all, {
        camelotKey: null,
        includeCompatibleKeys: true,
        bpmMin: null,
        bpmMax: null,
        search: 'bicep 9a'
      }).map((t) => t.id)
    ).toEqual([2])

    const summary = computeCrateSummary([t1, t2, t4])
    expect(summary).toEqual({
      trackCount: 3,
      totalDurationSec: 791,
      minBpm: 124,
      maxBpm: 125
    })
  })

  it('CamelotWheel renders 24 sectors, highlights compatible neighbors, and toggles via click, hub, and keyboard', async () => {
    const onSelectKey = vi.fn()
    const { container, root } = await mount(
      React.createElement(CamelotWheel, {
        selectedKey: '8A',
        onSelectKey,
        keyCounts: { '8A': 14, '9A': 8 }
      })
    )

    const sectors = container.querySelectorAll('[data-camelot-key]')
    expect(sectors.length).toBe(24)

    const seg8A = container.querySelector('[data-camelot-key="8A"]') as SVGGElement
    const seg9A = container.querySelector('[data-camelot-key="9A"]') as SVGGElement
    const seg8B = container.querySelector('[data-camelot-key="8B"]') as SVGGElement
    const seg2B = container.querySelector('[data-camelot-key="2B"]') as SVGGElement

    expect(seg8A.getAttribute('role')).toBe('button')
    expect(seg8A.getAttribute('tabindex')).toBe('0')
    expect(seg8A.getAttribute('aria-pressed')).toBe('true')
    expect(seg8A.getAttribute('aria-label')).toContain('8A')
    expect(seg8A.getAttribute('aria-label')).toContain('14 tracks')
    expect(seg9A.getAttribute('data-compatible')).toBe('true')
    expect(seg8B.getAttribute('data-compatible')).toBe('true')
    expect(seg2B.getAttribute('data-compatible')).toBe('false')

    // Center hub displays selected key & musical name; clicking hub clears
    const hub = container.querySelector('[data-camelot-hub="true"]') as SVGGElement
    expect(hub.textContent).toContain('8A')
    expect(hub.textContent).toContain('Am')

    await act(async () => {
      hub.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(onSelectKey).toHaveBeenCalledWith(null)

    // Clicking selected key toggles off; keyboard Enter/Space selects another key
    await act(async () => {
      seg8A.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(onSelectKey).toHaveBeenCalledWith(null)

    await act(async () => {
      seg9A.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
      seg8B.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }))
    })
    expect(onSelectKey).toHaveBeenCalledWith('9A')
    expect(onSelectKey).toHaveBeenCalledWith('8B')

    // When selectedKey is null, hub shows ALL
    await act(async () => {
      root.render(
        React.createElement(CamelotWheel, {
          selectedKey: null,
          onSelectKey
        })
      )
    })
    expect(container.querySelector('[data-camelot-hub="true"]')?.textContent).toContain('ALL')
  })

  it('CrateView filters with CamelotWheel & BPM range, creates crates, sequences via @dnd-kit, adds from library, and launches in DJ Booth', async () => {
    const t1 = makeTrack(1, { title: 'Subzero', artist: 'Ben Klock', bpm: 124, camelotKey: '8A', duration: 342 })
    const t2 = makeTrack(2, { title: 'Glue', artist: 'Bicep', bpm: 125, camelotKey: '9A', duration: 269 })
    const t3 = makeTrack(3, { title: 'Outlier', artist: 'Other', bpm: 136, camelotKey: '2B', duration: 210 })
    const playlist: PlaylistRecord = {
      id: 7,
      name: 'Late Night Deep',
      description: null,
      trackCount: 2,
      createdAt: 0,
      updatedAt: 0
    }
    const folders: FolderRecord[] = [
      { id: 1, path: '/Music/FLAC', name: 'Music FLAC', isActive: true, lastScannedAt: Date.now(), createdAt: 0, trackCount: 3 }
    ]

    const loadCrateTracks = vi.fn(async () => {})
    const createPlaylist = vi.fn(async (name: string) => ({
      id: 99,
      name,
      description: null,
      trackCount: 0,
      createdAt: 0,
      updatedAt: 0
    }))
    const addTrackToPlaylist = vi.fn(async () => {})
    const launchSetlistInDjBooth = vi.fn(async () => {})
    const pauseAnalysis = vi.fn()
    const rescanFolder = vi.fn(async () => {})
    const addFolder = vi.fn(async () => null)

    useLibraryStore.setState({
      playlists: [playlist],
      selectedPlaylistId: 7,
      crateTracks: [t1, t2],
      allTracks: [t1, t2, t3],
      folders,
      facets: {
        genres: ['Melodic Techno'],
        keys: ['8A', '9A', '2B'],
        minBpm: 124,
        maxBpm: 136,
        totalTracks: 3,
        analyzedTracks: 2,
        likedTracks: 0
      },
      loadCrateTracks,
      createPlaylist,
      addTrackToPlaylist,
      rescanFolder,
      addFolder
    })
    usePlayerStore.setState({
      launchSetlistInDjBooth,
      pauseAnalysis,
      analysisProgress: {
        running: true,
        completed: 2,
        total: 3,
        failed: 0,
        currentTrackId: 3,
        currentTitle: 'Outlier'
      }
    })

    const { container } = await mount(React.createElement(CrateView))

    expect(loadCrateTracks).toHaveBeenCalledWith(7)

    // Center header summary & sequencer rows + transition match badge
    expect(container.textContent).toContain('Late Night Deep')
    expect(container.textContent).toContain('2 tracks')
    expect(container.textContent).toContain('124–125 BPM')

    const dragHandles = container.querySelectorAll('button[aria-label^="Drag to reorder "]')
    expect(dragHandles.length).toBe(2)

    const transitionBadges = container.querySelectorAll('[data-transition-badge="true"]')
    expect(transitionBadges.length).toBe(1)
    expect(transitionBadges[0].textContent).toContain('8A→9A')

    // Watched Folders & DSP Status in Left Rail
    expect(container.textContent).toContain('Music FLAC')
    expect(container.textContent).toContain('2 / 3')
    expect(container.textContent).toContain('Analyzing: Outlier')

    const pauseBtn = container.querySelector('button[aria-label="Pause DSP analysis"]') as HTMLButtonElement
    await act(async () => {
      pauseBtn.click()
    })
    expect(pauseAnalysis).toHaveBeenCalledTimes(1)

    // Filter by BPM min = 125 -> narrows crate to Glue only
    const minBpmInput = container.querySelector('input[aria-label="Crate minimum BPM"]') as HTMLInputElement
    await act(async () => {
      setReactInputValue(minBpmInput, '125')
    })
    expect(container.querySelectorAll('[data-crate-row="true"]').length).toBe(1)
    expect(container.textContent).toContain('Glue')

    // Reset BPM filter
    const resetBpmBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Reset'
    ) as HTMLButtonElement
    await act(async () => {
      resetBpmBtn.click()
    })
    expect(container.querySelectorAll('[data-crate-row="true"]').length).toBe(2)

    // Select 8A on Camelot Wheel with Compatible off -> shows only Subzero (1 row)
    const compatBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Compatible')
    ) as HTMLButtonElement
    expect(compatBtn.getAttribute('aria-pressed')).toBe('true')
    await act(async () => {
      compatBtn.click()
    })
    expect(compatBtn.getAttribute('aria-pressed')).toBe('false')

    const seg8A = container.querySelector('[data-camelot-key="8A"]') as SVGGElement
    await act(async () => {
      seg8A.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(container.querySelectorAll('[data-crate-row="true"]').length).toBe(1)

    // Clear key
    const clearKeyBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Clear Key'
    ) as HTMLButtonElement
    await act(async () => {
      clearKeyBtn.click()
    })
    expect(container.querySelectorAll('[data-crate-row="true"]').length).toBe(2)

    // Open Add Tracks from Library pool and add track 3 to crate
    const addPoolBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Add Tracks from Library')
    ) as HTMLButtonElement
    await act(async () => {
      addPoolBtn.click()
    })
    const addTrack3Btn = container.querySelector(
      'button[aria-label="Add Outlier to Late Night Deep"]'
    ) as HTMLButtonElement
    expect(addTrack3Btn).not.toBeNull()
    await act(async () => {
      addTrack3Btn.click()
    })
    expect(addTrackToPlaylist).toHaveBeenCalledWith(7, 3)

    // Send to Mobile opens PlaylistSyncModal
    const syncBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Send to Mobile')
    ) as HTMLButtonElement
    await act(async () => {
      syncBtn.click()
    })
    expect(window.api.sync.startPlaylist).toHaveBeenCalledWith({
      type: 'playlist',
      playlistId: 7
    })
    const closeSyncBtn = document.body.querySelector(
      'button[aria-label="Close Wi-Fi sync modal"]'
    ) as HTMLButtonElement
    await act(async () => {
      closeSyncBtn.click()
    })

    // Launch in DJ Booth calls launchSetlistInDjBooth with active tracks & playlistId
    const launchBtn = container.querySelector(
      'button[aria-label="Launch in DJ Booth"]'
    ) as HTMLButtonElement
    await act(async () => {
      launchBtn.click()
    })
    expect(launchSetlistInDjBooth).toHaveBeenCalledWith([t1, t2], { playlistId: 7 })

    // Create new crate inline
    const newCrateBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('New Crate')
    ) as HTMLButtonElement
    await act(async () => {
      newCrateBtn.click()
    })
    const crateInput = container.querySelector('input[aria-label="New crate name"]') as HTMLInputElement
    await act(async () => {
      setReactInputValue(crateInput, 'Peak Hour 128+')
      crateInput.form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    expect(createPlaylist).toHaveBeenCalledWith('Peak Hour 128+')
  })

  it('TrackInspectorPanel displays technical readout, validates & saves inline edits, and handles Full Editor (I) + keyboard shortcut', async () => {
    const t1 = makeTrack(1, {
      title: 'Subzero',
      artist: 'Ben Klock',
      bpm: 124,
      bpmSource: 'analyzed',
      camelotKey: '8A',
      musicalKey: 'Am'
    })
    const t2 = makeTrack(2, {
      title: 'Glue',
      artist: 'Bicep',
      bpm: 125,
      bpmSource: 'analyzed',
      camelotKey: '9A',
      musicalKey: 'Em'
    })

    const updateTrackMetadata = vi.fn(async (trackId: number, patch) => ({
      ...t2,
      id: trackId,
      ...patch
    }))
    const openTrackInfo = vi.fn()
    const pickTrackArtwork = vi.fn(async () => t2)
    const revealTrackInFolder = vi.fn(async () => {})

    useLibraryStore.setState({
      playlists: [
        { id: 7, name: 'Crate', description: null, trackCount: 2, createdAt: 0, updatedAt: 0 }
      ],
      selectedPlaylistId: 7,
      crateTracks: [t1, t2],
      allTracks: [t1, t2],
      inspectedTrackId: 2,
      updateTrackMetadata,
      openTrackInfo,
      pickTrackArtwork,
      revealTrackInFolder
    })

    const { container } = await mount(React.createElement(CrateView))

    // Wait for async inspectFile + lyrics.getForTrack to settle
    await act(async () => {
      await Promise.resolve()
    })

    // Technical Readout
    expect(container.textContent).toContain('FLAC 24-bit / 48 kHz')
    expect(container.textContent).toContain('1,642 kbps')
    expect(container.textContent).toContain('ReplayGain -6.4 dB')
    expect(container.textContent).toContain('2 set')
    expect(container.textContent).toContain('Synced')
    expect(container.textContent).toContain('DSP')

    // Edit Title, BPM, and Key -> live KeyBadge updates & Save Changes submits patch
    const titleInput = container.querySelector('input[aria-label="Track title"]') as HTMLInputElement
    const bpmInput = container.querySelector('input[aria-label="Track BPM"]') as HTMLInputElement
    const keyInput = container.querySelector('input[aria-label="Track key"]') as HTMLInputElement

    await act(async () => {
      setReactInputValue(titleInput, 'Glue (Live Edit)')
      setReactInputValue(bpmInput, '126')
      setReactInputValue(keyInput, 'Dm')
    })

    // Live KeyBadge reflects 7A Dm
    expect(container.textContent).toContain('7A')
    expect(container.textContent).toContain('Dm')

    const saveBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Save Changes')
    ) as HTMLButtonElement
    expect(saveBtn.disabled).toBe(false)
    await act(async () => {
      saveBtn.click()
    })
    expect(updateTrackMetadata).toHaveBeenCalledWith(2, {
      title: 'Glue (Live Edit)',
      bpm: 126,
      musicalKey: 'Dm',
      camelotKey: '7A'
    })

    // Change Cover & Reveal File
    const coverBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Change Cover')
    ) as HTMLButtonElement
    const revealBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Reveal File')
    ) as HTMLButtonElement
    await act(async () => {
      coverBtn.click()
      revealBtn.click()
    })
    expect(pickTrackArtwork).toHaveBeenCalledWith(2)
    expect(revealTrackInFolder).toHaveBeenCalledWith(2)

    // Full Editor (I) button
    const fullEditorBtn = container.querySelector(
      'button[aria-label="Full Editor (I)"]'
    ) as HTMLButtonElement
    await act(async () => {
      fullEditorBtn.click()
    })
    expect(openTrackInfo).toHaveBeenCalledTimes(1)

    // Keyboard 'I' ignored inside input, triggers outside input
    await act(async () => {
      titleInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'i', bubbles: true, cancelable: true }))
    })
    expect(openTrackInfo).toHaveBeenCalledTimes(1)

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'i', bubbles: true, cancelable: true }))
    })
    expect(openTrackInfo).toHaveBeenCalledTimes(2)
  })

  it('TrackInspectorPanel renders empty state cleanly when no track is selected', async () => {
    const { container } = await mount(
      React.createElement(TrackInspectorPanel, { track: null })
    )
    expect(container.textContent).toContain('Select a Track to Inspect')
  })

  it('CrateView virtualizes large Library Pool (400 tracks) and Crate Sequencer (200 tracks) lists', async () => {
    const manyTracks = Array.from({ length: 400 }, (_, i) =>
      makeTrack(i + 1, {
        title: `Pool Track ${i + 1}`,
        artist: `Artist ${i + 1}`,
        bpm: 120 + (i % 16),
        camelotKey: '8A'
      })
    )
    const bigPlaylist: PlaylistRecord = {
      id: 42,
      name: 'Mega Setlist',
      description: null,
      trackCount: 200,
      createdAt: 0,
      updatedAt: 0
    }

    useLibraryStore.setState({
      playlists: [bigPlaylist],
      selectedPlaylistId: null,
      crateTracks: [],
      allTracks: manyTracks,
      facets: {
        genres: ['House'],
        keys: ['8A'],
        minBpm: 120,
        maxBpm: 135,
        totalTracks: 400,
        analyzedTracks: 400,
        likedTracks: 0
      },
      loadCrateTracks: vi.fn(async () => {})
    })

    const { container } = await mount(React.createElement(CrateView))
    const renderedPoolRows = container.querySelectorAll('[data-pool-row="true"]')
    expect(renderedPoolRows.length).toBeGreaterThan(0)
    expect(renderedPoolRows.length).toBeLessThan(40)

    await act(async () => {
      useLibraryStore.setState({
        selectedPlaylistId: 42,
        crateTracks: manyTracks.slice(0, 200)
      })
    })
    const renderedCrateRows = container.querySelectorAll('[data-crate-row="true"]')
    expect(renderedCrateRows.length).toBeGreaterThan(0)
    expect(renderedCrateRows.length).toBeLessThan(40)
  })

  it('2.0-P3 M1 Static Guard: all Milestone M1 files satisfy Layered Studio Slate & WCAG contrast rules', () => {
    const m1Files = [
      'src/renderer/src/utils/crateSetlist.ts',
      'src/renderer/src/components/crate/CamelotWheel.tsx',
      'src/renderer/src/components/crate/TrackInspectorPanel.tsx',
      'src/renderer/src/components/crate/CrateView.tsx',
      'src/renderer/src/components/library/FolderManager.tsx'
    ]

    const bannedHexPattern =
      /#(?:0B0D13|0F1219|0e1220|0d101d|0E1017|0C0E14|11131C|12151E|080b14|0F121A|141824|11131B|090d16|090A0F|06070c)\b/i

    for (const relPath of m1Files) {
      const src = readRepoFile(relPath)
      expect(src, `${relPath} contains banned surface hex`).not.toMatch(bannedHexPattern)
      expect(src, `${relPath} contains glass-panel`).not.toMatch(/\bglass-panel\b/)
      expect(src, `${relPath} contains glass-elevated`).not.toMatch(/\bglass-elevated\b/)
      expect(src, `${relPath} contains text-[9px]`).not.toMatch(/text-\[9px\]/)
      expect(src, `${relPath} contains text-slate-500`).not.toMatch(
        /(?:^|[\s"'`:])text-slate-500(?:$|[\s"'`])/
      )
      expect(src, `${relPath} contains text-slate-600`).not.toMatch(
        /(?:^|[\s"'`:])text-slate-600(?:$|[\s"'`])/
      )
    }

    expect(readRepoFile('src/renderer/src/components/crate/CrateView.tsx')).toContain(
      'tabular-nums'
    )
    expect(readRepoFile('src/renderer/src/components/crate/TrackInspectorPanel.tsx')).toContain(
      'tabular-nums'
    )
  })
})
