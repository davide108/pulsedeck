// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import React, { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '@/App'
import { useLibraryStore } from '@/store/useLibraryStore'
import { usePartyStore } from '@/store/usePartyStore'
import { usePlayerStore } from '@/store/usePlayerStore'
import type { IpcApi } from '@shared/ipc'
import {
  DEFAULT_APPEARANCE_SETTINGS,
  DEFAULT_APP_SETTINGS,
  DEFAULT_AUDIO_SETTINGS,
  DEFAULT_AUTO_DJ_CONFIG,
  DEFAULT_LIBRARY_SETTINGS,
  DEFAULT_PARTY_SETTINGS,
  DEFAULT_TRACK_TABLE_COLUMNS,
  type DeckTelemetry,
  type PartyGuestRequest,
  type PartySessionState,
  type PartyToolStatus,
  type PlaylistRecord,
  type PlaylistSyncSessionState,
  type TrackLyricsRecord,
  type TrackRecord
} from '@shared/types'

const REPO_ROOT = resolve(__dirname, '..')

function readRepoFile(relPath: string): string {
  return readFileSync(resolve(REPO_ROOT, relPath), 'utf8')
}

function makeTrack(id: number, overrides: Partial<TrackRecord> = {}): TrackRecord {
  return {
    id,
    folderId: 1,
    filePath: `/Music/track-${id}.mp3`,
    fileSize: 4_096_000,
    fileMtime: 1_700_000_000_000,
    format: 'flac',
    title: `Track ${id}`,
    artist: `Artist ${id}`,
    album: `Album ${id}`,
    albumArtist: `Artist ${id}`,
    genre: 'Electronic',
    year: 2025,
    trackNumber: id,
    duration: 210,
    artworkPath: null,
    bpm: 124 + id,
    bpmSource: 'analyzed',
    musicalKey: 'Am',
    camelotKey: '8A',
    keySource: 'analyzed',
    replaygainDb: -2.4,
    energy: 0.75,
    waveformPeaks: [0.2, 0.5, 0.85, 0.4, 0.7],
    introCueSec: 8,
    outroCueSec: 185,
    hotCues: [],
    beatgridOffsetSec: null,
    analysisStatus: 'done',
    isMissing: false,
    playCount: 4,
    lastPlayedAt: null,
    addedAt: 1_700_000_000_000 + id * 1000,
    metadataEditedAt: null,
    isLiked: false,
    likedAt: null,
    ...overrides
  }
}

function makeDeckTelemetry(
  deckId: 'A' | 'B',
  overrides: Partial<DeckTelemetry> = {}
): DeckTelemetry {
  return {
    deckId,
    track: null,
    status: 'idle',
    currentTime: 0,
    duration: 0,
    playbackRate: 1,
    crossfadeGain: deckId === 'A' ? 1 : 0,
    normalizationGain: 1,
    channelGain: 1,
    eq: { low: 0, mid: 0, high: 0 },
    eqKill: { low: false, mid: false, high: false },
    filterValue: 0,
    cuePointSec: 0,
    loopEnabled: false,
    loopBeats: 8,
    loopStartSec: null,
    loopEndSec: null,
    pflEnabled: false,
    ...overrides
  }
}

function makePartyTools(): PartyToolStatus {
  return {
    checkedAt: 1_700_000_000_000,
    platform: 'win32',
    spotdl: { available: true, resolvedPath: '/bin/spotdl', version: '4.2.5' },
    ytDlp: { available: true, resolvedPath: '/bin/yt-dlp', version: '2025.1.1' },
    ffmpeg: { available: true, resolvedPath: '/bin/ffmpeg', version: '7.1' }
  }
}

function makePartySession(overrides: Partial<PartySessionState> = {}): PartySessionState {
  return {
    active: false,
    port: DEFAULT_PARTY_SETTINGS.port,
    pin: '4829',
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

function makePartyRequest(
  id: string,
  status: PartyGuestRequest['status'],
  overrides: Partial<PartyGuestRequest> = {}
): PartyGuestRequest {
  return {
    id,
    guestId: 'guest-1',
    guestName: 'Maya',
    source: 'local',
    status,
    statusNote: null,
    errorMessage: null,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    trackId: 1,
    title: 'Afterglow',
    artist: 'Artist 1',
    album: 'Album 1',
    durationSec: 210,
    artworkUrl: null,
    externalUrl: null,
    voteGuestIds: ['guest-1', 'guest-2'],
    voteCount: 2,
    enqueuedInRenderer: false,
    ...overrides
  }
}

function createMockIpcApi(tracks: TrackRecord[], playlists: PlaylistRecord[]): IpcApi {
  const noopUnsub = () => () => {}
  return {
    platform: 'win32',
    folders: {
      list: vi.fn(async () => [
        {
          id: 1,
          path: '/Music',
          name: 'Music',
          isActive: true,
          lastScannedAt: 1_700_000_000_000,
          createdAt: 1_700_000_000_000,
          trackCount: tracks.length
        }
      ]),
      add: vi.fn(async () => null),
      remove: vi.fn(async () => {}),
      toggleActive: vi.fn(async () => null),
      rescan: vi.fn(async () => {})
    },
    tracks: {
      query: vi.fn(async () => tracks),
      getById: vi.fn(async (id) => tracks.find((t) => t.id === id) ?? null),
      getFacets: vi.fn(async () => ({
        genres: ['Electronic'],
        keys: ['8A', '9A'],
        minBpm: 124,
        maxBpm: 128,
        totalTracks: tracks.length,
        analyzedTracks: tracks.length,
        likedTracks: tracks.filter((t) => t.isLiked).length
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
      save: vi.fn(async () => null as unknown as TrackLyricsRecord),
      importFile: vi.fn(async () => null),
      updateOffset: vi.fn(async () => null),
      delete: vi.fn(async () => {})
    },
    playlists: {
      list: vi.fn(async () => playlists),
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
      getState: vi.fn(async () => usePartyStore.getState().session ?? makePartySession()),
      start: vi.fn(async () => makePartySession({ active: true })),
      stop: vi.fn(async () => makePartySession({ active: false })),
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
  activeMounts.push({ root, container })
  await act(async () => {
    root.render(element)
  })
  return { root, container }
}

async function flushLazy(
  predicate: () => boolean,
  timeoutMs = 2000
): Promise<void> {
  const start = Date.now()
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('Timed out waiting for lazy component render')
    }
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10))
    })
  }
}

function resetStores() {
  useLibraryStore.setState({
    activeView: 'tracks',
    workspaceMode: 'listen',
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
    volume: 0.8,
    muted: false,
    shuffle: false,
    repeatMode: 'off',
    isMiniPlayer: false,
    isMaximized: false,
    nowPlayingOpen: false,
    nowPlayingTab: 'visualizer',
    sidebarCollapsed: false,
    autoCheckUpdates: true,
    autoDjConfig: { ...DEFAULT_AUTO_DJ_CONFIG },
    autoDjQueue: [],
    audioSettings: { ...DEFAULT_AUDIO_SETTINGS },
    availableAudioOutputs: [],
    isSinkIdSupported: true,
    pflNotice: null,
    appearanceSettings: { ...DEFAULT_APPEARANCE_SETTINGS },
    librarySettings: { ...DEFAULT_LIBRARY_SETTINGS },
    telemetry: {
      activeDeckId: 'A',
      crossfader: 0,
      decks: {
        A: makeDeckTelemetry('A'),
        B: makeDeckTelemetry('B')
      },
      transition: {
        active: false,
        style: 'equal-power',
        progress: 0,
        durationSec: 0,
        fromDeck: 'A',
        toDeck: 'B',
        bpmDeltaPct: null,
        tempoMatched: false,
        keyCompatibilityLabel: null
      }
    },
    toasts: []
  })

  usePartyStore.setState({
    session: makePartySession(),
    sessionStartedAt: null,
    isStarting: false,
    setupModalOpen: false,
    pendingStartAfterSetup: false,
    enlargedQrOpen: false,
    tvModeOpen: false,
    recapModalOpen: false,
    activeRecap: null,
    errorMessage: null
  })
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

  const tracks = [
    makeTrack(1, { title: 'Afterglow', artist: 'Artist 1', camelotKey: '8A', bpm: 124 }),
    makeTrack(2, { title: 'Starlight', artist: 'Artist 2', camelotKey: '9A', bpm: 126 })
  ]
  const playlists: PlaylistRecord[] = [
    {
      id: 10,
      name: 'Peak Hour Set',
      description: 'Club opener',
      trackCount: 2,
      createdAt: 0,
      updatedAt: 0
    }
  ]

  Object.defineProperty(window, 'api', {
    configurable: true,
    writable: true,
    value: createMockIpcApi(tracks, playlists)
  })

  if (typeof window.ResizeObserver !== 'function') {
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
  }

  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: vi.fn((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn()
    }))
  })

  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      enumerateDevices: vi.fn(async () => []),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn()
    }
  })

  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: {
      writeText: vi.fn(async () => {})
    }
  })

  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
    const gradient = { addColorStop: vi.fn() }
    return {
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      fill: vi.fn(),
      arc: vi.fn(),
      rect: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      scale: vi.fn(),
      setTransform: vi.fn(),
      createLinearGradient: vi.fn(() => gradient),
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      globalAlpha: 1
    } as unknown as CanvasRenderingContext2D
  })

  if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = vi.fn()
  }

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
  window.localStorage?.clear()
  resetStores()
  vi.restoreAllMocks()
})

describe('PulseDeck 2.0 Phase 3 — Shell Integration & Static Design System Contract', () => {
  it('switches across Listen -> Crate -> DJ Booth -> Party Hub -> Settings with adaptive chrome and root modals', async () => {
    const activeSession = makePartySession({
      active: true,
      primaryUrl: 'http://192.168.1.42:4545',
      qrSvgDataUrl: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg"></svg>',
      connectedGuests: 4,
      requests: [makePartyRequest('req-1', 'playing')],
      votesByTrackId: { 1: 5 },
      requesterByTrackId: { 1: 'Maya' }
    })

    usePartyStore.setState({
      session: activeSession,
      sessionStartedAt: Date.now() - 120_000
    })
    usePlayerStore.setState({
      activeTrack: makeTrack(1, { title: 'Afterglow', artist: 'Artist 1' })
    })

    const { container } = await mount(React.createElement(App))

    // 1. Listen mode: Sidebar + TrackTable + ListenRightDrawer + persistent PlayerBar
    await flushLazy(
      () =>
        container.querySelector('aside[aria-label="Listen right drawer"]') !== null &&
        container.querySelector('[data-track-table]') !== null
    )

    expect(container.querySelector('button[title="Manage Folders"]')).not.toBeNull()
    expect(container.querySelector('[data-track-table]')).not.toBeNull()
    const sidebarAside = Array.from(container.querySelectorAll('aside')).find(
      (el) => el.getAttribute('aria-label') !== 'Listen right drawer'
    ) as HTMLElement
    expect(sidebarAside).toBeDefined()
    expect(
      Array.from(sidebarAside.querySelectorAll('button')).some((b) =>
        b.textContent?.includes('DJ Booth')
      )
    ).toBe(false)

    const drawer = container.querySelector('aside[aria-label="Listen right drawer"]') as HTMLElement
    expect(drawer).not.toBeNull()
    const drawerTabs = Array.from(drawer.querySelectorAll('[role="tab"]'))
    expect(drawerTabs.map((t) => t.firstElementChild?.textContent?.trim())).toEqual([
      'Now Playing',
      'Queue'
    ])
    expect(drawer.textContent).toContain('Lyrics')
    expect(container.querySelector('footer')).not.toBeNull()

    // Toggle Listen right drawer closed and open again via PlayerBar
    const toggleDrawerBtn = container.querySelector(
      'button[aria-label="Toggle Listen right drawer"]'
    ) as HTMLButtonElement
    expect(toggleDrawerBtn).not.toBeNull()
    await act(async () => {
      toggleDrawerBtn.click()
    })
    expect(container.querySelector('aside[aria-label="Listen right drawer"]')).toBeNull()
    await act(async () => {
      toggleDrawerBtn.click()
    })
    await flushLazy(() => container.querySelector('aside[aria-label="Listen right drawer"]') !== null)

    const modeTabs = Array.from(
      container.querySelectorAll('header nav[role="tablist"] [role="tab"]')
    ) as HTMLButtonElement[]
    expect(modeTabs).toHaveLength(4)

    // 2. Crate mode: Sidebar & ListenRightDrawer hidden, CrateView rendered
    await act(async () => {
      modeTabs[1].click()
    })
    await flushLazy(
      () => container.querySelector('aside[aria-label="Crate tools and filters"]') !== null
    )

    expect(useLibraryStore.getState().workspaceMode).toBe('crate')
    expect(useLibraryStore.getState().activeView).toBe('folders')
    expect(container.querySelector('button[title="Manage Folders"]')).toBeNull()
    expect(container.querySelector('aside[aria-label="Listen right drawer"]')).toBeNull()
    expect(container.querySelector('button[aria-label="Launch in DJ Booth"]')).not.toBeNull()
    expect(container.querySelector('footer')).not.toBeNull()

    // 3. DJ Booth mode: Sidebar hidden, DualDeckView + AutoDjQueuePanel rendered
    await act(async () => {
      modeTabs[2].click()
    })
    await flushLazy(
      () => container.querySelector('[role="slider"][aria-label="Deck A waveform position"]') !== null
    )

    expect(useLibraryStore.getState().workspaceMode).toBe('dj')
    expect(useLibraryStore.getState().activeView).toBe('autodj')
    expect(container.querySelector('button[title="Manage Folders"]')).toBeNull()
    expect(container.querySelector('aside[aria-label="Listen right drawer"]')).toBeNull()
    expect(
      container.querySelector('[role="slider"][aria-label="Deck B waveform position"]')
    ).not.toBeNull()
    expect(container.querySelector('#dj-tab-queue')).not.toBeNull()

    // Clicking Party tab inside DJ Booth stays in DJ Booth (does not kick out to Party Hub)
    await act(async () => {
      ;(container.querySelector('#dj-tab-party') as HTMLButtonElement).click()
    })
    expect(useLibraryStore.getState().workspaceMode).toBe('dj')
    expect(container.querySelector('[data-testid="party-hub-view"]')).toBeNull()

    // 4. Party Hub mode: Sidebar hidden, PartyHubView rendered, single EnlargedQrModal root mount, PartyRecapModal copy & download
    await act(async () => {
      modeTabs[3].click()
    })
    await flushLazy(() => container.querySelector('[data-testid="party-hub-view"]') !== null)

    expect(useLibraryStore.getState().workspaceMode).toBe('party')
    expect(useLibraryStore.getState().activeView).toBe('autodj')
    expect(container.querySelector('button[title="Manage Folders"]')).toBeNull()
    expect(container.querySelector('aside[aria-label="Listen right drawer"]')).toBeNull()
    expect(container.querySelector('footer')).not.toBeNull()

    // Open single root EnlargedQrModal
    const enlargeQrBtn = container.querySelector(
      'button[aria-label="Enlarge Party Mode QR code"]'
    ) as HTMLButtonElement
    expect(enlargeQrBtn).not.toBeNull()
    await act(async () => {
      enlargeQrBtn.click()
    })
    await flushLazy(() => document.body.querySelectorAll('[role="dialog"]').length === 1)
    expect(document.body.querySelectorAll('[role="dialog"]')).toHaveLength(1)

    // Close QR dialog before opening PartyRecapModal
    await act(async () => {
      usePartyStore.getState().setEnlargedQrOpen(false)
    })
    expect(document.body.querySelectorAll('[role="dialog"]')).toHaveLength(0)

    // Open Export Party Recap modal and verify both Copy Recap Summary & Download Recap
    const createObjectUrlSpy = vi.fn((_obj: Blob | MediaSource) => 'blob:pulsedeck-recap')
    const revokeObjectUrlSpy = vi.fn((_url: string) => {})
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: createObjectUrlSpy
    })
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: revokeObjectUrlSpy
    })
    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {})

    const exportBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Export Party Recap')
    ) as HTMLButtonElement
    expect(exportBtn).not.toBeNull()
    await act(async () => {
      exportBtn.click()
    })
    await flushLazy(() => document.body.textContent?.includes('Party Wrap-Up') ?? false)

    const copyRecapBtn = Array.from(document.body.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Copy Recap Summary')
    ) as HTMLButtonElement
    expect(copyRecapBtn).not.toBeNull()
    await act(async () => {
      copyRecapBtn.click()
    })
    expect(navigator.clipboard.writeText).toHaveBeenCalledTimes(1)

    const downloadRecapBtn = Array.from(document.body.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Download Recap')
    ) as HTMLButtonElement
    expect(downloadRecapBtn).not.toBeNull()
    await act(async () => {
      downloadRecapBtn.click()
    })
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1)
    const blobArg = createObjectUrlSpy.mock.calls[0]?.[0] as Blob
    expect(blobArg).toBeInstanceOf(Blob)
    expect(await blobArg.text()).toContain('# PulseDeck Party Recap')
    expect(anchorClickSpy).toHaveBeenCalledTimes(1)

    // Close recap modal
    await act(async () => {
      usePartyStore.getState().dismissRecap()
    })

    // 5. Settings mode: Sidebar & ListenRightDrawer hidden, SettingsView rendered, PlayerBar preserved
    const settingsBtn = container.querySelector(
      'button[aria-label="Open Settings"]'
    ) as HTMLButtonElement
    await act(async () => {
      settingsBtn.click()
    })
    await flushLazy(() => container.querySelector('input[aria-label="Filter settings"]') !== null)

    expect(useLibraryStore.getState().activeView).toBe('settings')
    expect(container.querySelector('button[title="Manage Folders"]')).toBeNull()
    expect(container.querySelector('aside[aria-label="Listen right drawer"]')).toBeNull()
    expect(container.querySelector('footer')).not.toBeNull()
  })

  it('2.0-P3 Static Design System Contract: all 19 Phase 3 UI files forbid banned hexes, glass blur, text-[9px], and slate-500/600', () => {
    const phase3UiFiles = [
      'src/renderer/src/App.tsx',
      'src/renderer/src/components/party/PartyRecapModal.tsx',
      'src/renderer/src/components/party/PartyHubView.tsx',
      'src/renderer/src/components/party/PartyModePanel.tsx',
      'src/renderer/src/components/party/PartyTvOverlay.tsx',
      'src/renderer/src/components/crate/CamelotWheel.tsx',
      'src/renderer/src/components/crate/TrackInspectorPanel.tsx',
      'src/renderer/src/components/crate/CrateView.tsx',
      'src/renderer/src/components/library/FolderManager.tsx',
      'src/renderer/src/components/player/StackedDualWaveform.tsx',
      'src/renderer/src/components/player/RotaryKnob.tsx',
      'src/renderer/src/components/player/DualDeckView.tsx',
      'src/renderer/src/components/player/AutoDjQueuePanel.tsx',
      'src/renderer/src/components/player/ListenRightDrawer.tsx',
      'src/renderer/src/components/player/NowPlayingOverlay.tsx',
      'src/renderer/src/components/player/LyricsPanel.tsx',
      'src/renderer/src/components/player/PlayerBar.tsx',
      'src/renderer/src/components/common/KeyBadge.tsx',
      'src/renderer/src/components/common/EnergyMeter.tsx'
    ]

    const bannedHexPattern =
      /#(?:0B0D13|0F1219|0e1220|0d101d|0E1017|0C0E14|11131C|12151E|080b14|0F121A|141824|11131B|090d16|090A0F|06070c)\b/i

    for (const relPath of phase3UiFiles) {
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
  })
})
