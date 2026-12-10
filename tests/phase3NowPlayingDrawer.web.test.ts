// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import React, { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ListenRightDrawer } from '@/components/player/ListenRightDrawer'
import { LyricsPanel } from '@/components/player/LyricsPanel'
import { NowPlayingOverlay } from '@/components/player/NowPlayingOverlay'
import { PlayerBar } from '@/components/player/PlayerBar'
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
  type PartySessionState,
  type PartyToolStatus,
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
    bpm: 124,
    bpmSource: 'analyzed',
    musicalKey: 'Am',
    camelotKey: '8A',
    keySource: 'analyzed',
    replaygainDb: -3.2,
    energy: 0.78,
    waveformPeaks: [0.2, 0.5, 0.85, 0.4, 0.7],
    introCueSec: 8,
    outroCueSec: 185,
    hotCues: [],
    beatgridOffsetSec: null,
    analysisStatus: 'done',
    isMissing: false,
    playCount: 5,
    lastPlayedAt: null,
    addedAt: 1_700_000_000_000,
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
    checkedAt: Date.now(),
    platform: 'win32',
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
  return {
    container,
    rerender: async (next: ReactElement) => {
      await act(async () => {
        root.render(next)
      })
    }
  }
}

function resetStores() {
  usePlayerStore.setState({
    activeTrack: null,
    isPlaying: false,
    volume: 0.85,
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

  useLibraryStore.setState({
    activeView: 'tracks',
    workspaceMode: 'listen',
    lastListenView: 'tracks',
    djPanelTab: 'queue',
    listenDrawerOpen: true,
    listenDrawerTab: 'now-playing',
    inspectedTrackId: null,
    selectedPlaylistId: null,
    selectedAlbum: null,
    selectedArtist: null,
    folders: [],
    tracks: [],
    allTracks: [],
    crateTracks: [],
    visibleTableColumns: { ...DEFAULT_TRACK_TABLE_COLUMNS },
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
    isInitialized: true,
    editingTrack: null,
    errorMessage: null
  })

  usePartyStore.setState({
    session: makePartySession(),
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
  Object.defineProperty(window, 'api', {
    configurable: true,
    writable: true,
    value: createMockIpcApi()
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
                width: 360,
                height: 140,
                top: 0,
                left: 0,
                bottom: 140,
                right: 360,
                x: 0,
                y: 0,
                toJSON: () => ({})
              } as DOMRectReadOnly,
              borderBoxSize: [],
              contentBoxSize: [],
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

  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
    const gradient = { addColorStop: vi.fn() }
    return {
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      beginPath: vi.fn(),
      roundRect: vi.fn(),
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
  resetStores()
  vi.restoreAllMocks()
})

describe('PulseDeck 2.0 Phase 3 — Listen Right Drawer & Non-Jumping NowPlayingOverlay', () => {
  it('2.0-P3-03a: NowPlayingOverlay stays anchored at bottom-[88px] across both Now Playing and Lyrics tabs with zero redundant transport card', async () => {
    const track = makeTrack(101, { title: 'Midnight Horizon', artist: 'Kiasmos', bpm: 122, camelotKey: '8A' })
    usePlayerStore.setState({
      activeTrack: track,
      nowPlayingOpen: true,
      nowPlayingTab: 'visualizer',
      telemetry: {
        ...usePlayerStore.getState().telemetry,
        activeDeckId: 'A',
        decks: {
          A: makeDeckTelemetry('A', { track, duration: 210, currentTime: 45 }),
          B: makeDeckTelemetry('B')
        }
      }
    })

    const { container } = await mount(
      React.createElement(
        React.Fragment,
        null,
        React.createElement(PlayerBar),
        React.createElement(NowPlayingOverlay)
      )
    )

    const overlay = container.querySelector('[data-now-playing-overlay="true"]') as HTMLElement
    const footer = container.querySelector('footer') as HTMLElement
    expect(overlay).not.toBeNull()
    expect(footer).not.toBeNull()

    // Now Playing (visualizer) tab keeps bottom-[88px] & z-40 above PlayerBar (h-[88px] z-30)
    expect(overlay.className).toContain('bottom-[88px]')
    expect(overlay.className).toContain('z-40')
    expect(overlay.className).not.toContain('bottom-0')
    expect(footer.className).toContain('h-[88px]')
    expect(footer.className).toContain('z-30')

    // Redundant transport/scrubber inside NowPlayingOverlay is removed
    expect(overlay.querySelector('button[aria-label="Play"]')).toBeNull()
    expect(overlay.querySelector('button[aria-label="Pause"]')).toBeNull()
    expect(overlay.querySelector('button[aria-label="Next track"]')).toBeNull()
    expect(overlay.querySelector('button[aria-label="Previous track"]')).toBeNull()
    expect(overlay.querySelector('button[aria-label="Toggle shuffle"]')).toBeNull()
    expect(overlay.querySelector('input[aria-label="Master volume"]')).toBeNull()

    // Authoritative transport + Master volume remain accessible in PlayerBar
    expect(footer.querySelector('button[aria-label="Play"]')).not.toBeNull()
    expect(footer.querySelector('input[aria-label="Master volume"]')).not.toBeNull()

    // WAI-ARIA tablist / tab / tabpanel
    const stageTablist = overlay.querySelector(
      '[role="tablist"][aria-label="Now Playing stage view"]'
    ) as HTMLElement
    expect(stageTablist).not.toBeNull()
    const tabs = Array.from(stageTablist.querySelectorAll('[role="tab"]'))
    expect(tabs).toHaveLength(2)
    expect(tabs[0].getAttribute('aria-selected')).toBe('true')
    expect(tabs[1].getAttribute('aria-selected')).toBe('false')
    const panel = overlay.querySelector('#now-playing-stage-panel[role="tabpanel"]') as HTMLElement
    expect(panel).not.toBeNull()
    expect(panel.getAttribute('aria-labelledby')).toBe(tabs[0].id)

    // Switch to Lyrics tab: overlay geometry MUST NOT jump
    await act(async () => {
      ;(tabs[1] as HTMLButtonElement).click()
    })
    expect(usePlayerStore.getState().nowPlayingTab).toBe('lyrics')
    expect(overlay.className).toContain('bottom-[88px]')
    expect(overlay.className).not.toContain('bottom-0')
    expect(tabs[0].getAttribute('aria-selected')).toBe('false')
    expect(tabs[1].getAttribute('aria-selected')).toBe('true')
    expect(panel.getAttribute('aria-labelledby')).toBe(tabs[1].id)
    expect(footer.querySelector('input[aria-label="Master volume"]')).not.toBeNull()
  })

  it('2.0-P3-03b: PlayerBar toggles Lyrics, Expand Now Playing, and Listen Right Drawer cleanly with zero nested buttons', async () => {
    const track = makeTrack(102, { title: 'Glue', artist: 'Bicep' })
    usePlayerStore.setState({
      activeTrack: track,
      nowPlayingOpen: false,
      nowPlayingTab: 'visualizer'
    })
    useLibraryStore.setState({
      workspaceMode: 'listen',
      listenDrawerOpen: true
    })

    const { container } = await mount(React.createElement(PlayerBar))

    // Zero nested interactive controls (2.0-P1-06b invariant)
    const interactiveEls = container.querySelectorAll(
      'button, [role="button"], a[href], input, select, textarea'
    )
    for (const el of interactiveEls) {
      expect(el.querySelector('button, [role="button"], a[href], input, select, textarea')).toBeNull()
    }

    const drawerBtn = container.querySelector(
      'button[aria-label="Toggle Listen right drawer"]'
    ) as HTMLButtonElement
    const lyricsBtn = container.querySelector(
      'button[aria-label="Open Lyrics"]'
    ) as HTMLButtonElement
    const expandBtn = container.querySelector(
      'button[aria-label="Expand Now Playing view"]'
    ) as HTMLButtonElement

    expect(drawerBtn).not.toBeNull()
    expect(drawerBtn.getAttribute('aria-pressed')).toBe('true')
    expect(lyricsBtn).not.toBeNull()
    expect(expandBtn).not.toBeNull()

    // Toggle Listen right drawer off & on
    await act(async () => {
      drawerBtn.click()
    })
    expect(useLibraryStore.getState().listenDrawerOpen).toBe(false)
    expect(drawerBtn.getAttribute('aria-pressed')).toBe('false')

    await act(async () => {
      drawerBtn.click()
    })
    expect(useLibraryStore.getState().listenDrawerOpen).toBe(true)

    // Toggle Lyrics open -> switch to visualizer -> toggle visualizer closed
    await act(async () => {
      lyricsBtn.click()
    })
    expect(usePlayerStore.getState().nowPlayingOpen).toBe(true)
    expect(usePlayerStore.getState().nowPlayingTab).toBe('lyrics')
    expect(lyricsBtn.getAttribute('aria-pressed')).toBe('true')

    await act(async () => {
      lyricsBtn.click()
    })
    expect(usePlayerStore.getState().nowPlayingOpen).toBe(false)

    await act(async () => {
      expandBtn.click()
    })
    expect(usePlayerStore.getState().nowPlayingOpen).toBe(true)
    expect(usePlayerStore.getState().nowPlayingTab).toBe('visualizer')
    expect(expandBtn.getAttribute('aria-pressed')).toBe('true')

    await act(async () => {
      expandBtn.click()
    })
    expect(usePlayerStore.getState().nowPlayingOpen).toBe(false)

    // Drawer button only appears in Listen mode
    await act(async () => {
      useLibraryStore.setState({ workspaceMode: 'dj' })
    })
    expect(
      container.querySelector('button[aria-label="Toggle Listen right drawer"]')
    ).toBeNull()
  })

  it('2.0-P3-03c: ListenRightDrawer switches Now Playing | Queue with embedded lyrics under spectrum, hides Mix Next unless Auto-Mix is enabled, and collapses', async () => {
    const track = makeTrack(103, {
      title: 'Apricots',
      artist: 'Bicep',
      album: 'Isles',
      bpm: 126,
      camelotKey: '7A',
      energy: 0.84
    })
    const queueTrack = makeTrack(104, { title: 'Opal', artist: 'Bicep', bpm: 125, camelotKey: '8A' })

    usePlayerStore.setState({
      activeTrack: track,
      autoDjConfig: { ...usePlayerStore.getState().autoDjConfig, enabled: false },
      autoDjQueue: [
        {
          track: queueTrack,
          locked: false,
          score: 0.94,
          bpmScore: 0.96,
          harmonicScore: 1,
          flowScore: 0.88,
          matchReason: 'Adjacent Key',
          tempoRelation: 'close',
          harmonicRelation: '+1A'
        }
      ],
      telemetry: {
        ...usePlayerStore.getState().telemetry,
        activeDeckId: 'B',
        decks: {
          A: makeDeckTelemetry('A'),
          B: makeDeckTelemetry('B', { track, duration: 210, currentTime: 30 })
        }
      }
    })
    useLibraryStore.setState({
      listenDrawerOpen: true,
      listenDrawerTab: 'now-playing',
      allTracks: [track, queueTrack]
    })

    const { container } = await mount(React.createElement(ListenRightDrawer))

    const drawerTablist = container.querySelector(
      '[role="tablist"][aria-label="Right drawer sections"]'
    ) as HTMLElement
    expect(drawerTablist).not.toBeNull()
    const tabs = Array.from(drawerTablist.querySelectorAll('[role="tab"]'))
    expect(tabs).toHaveLength(2)
    expect(tabs[0].textContent?.trim()).toBe('Now Playing')
    expect(tabs[1].textContent?.trim()).toContain('Queue')
    expect(tabs[0].getAttribute('aria-selected')).toBe('true')
    expect(tabs[0].className).toContain('border-accent')

    const panel = container.querySelector('#listen-drawer-panel[role="tabpanel"]') as HTMLElement
    expect(panel).not.toBeNull()
    expect(panel.getAttribute('aria-labelledby')).toBe(tabs[0].id)
    expect(panel.textContent).toContain('Deck B')
    expect(panel.textContent).toContain('Apricots')
    expect(panel.textContent).toContain('126 BPM')
    expect(panel.textContent).toContain('7A')
    // Lyrics are embedded inside the Now Playing tab without SpectrumVisualizer canvas
    expect(panel.querySelector('canvas')).toBeNull()
    expect(panel.textContent).toContain('Lyrics')
    expect(panel.textContent).toContain('Search Lyrics')

    // "Expand Stage" opens NowPlayingOverlay on visualizer tab
    const expandStageBtn = Array.from(panel.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Expand Stage')
    ) as HTMLButtonElement
    expect(expandStageBtn).toBeDefined()
    await act(async () => {
      expandStageBtn.click()
    })
    expect(usePlayerStore.getState().nowPlayingOpen).toBe(true)
    expect(usePlayerStore.getState().nowPlayingTab).toBe('visualizer')

    // Switch to Queue tab -> renders AutoDjQueuePanel without Deck A/B buttons; Mix Next hidden when Auto-Mix is off
    await act(async () => {
      ;(tabs[1] as HTMLButtonElement).click()
    })
    expect(useLibraryStore.getState().listenDrawerTab).toBe('queue')
    expect(tabs[1].getAttribute('aria-selected')).toBe('true')
    expect(panel.getAttribute('aria-labelledby')).toBe(tabs[1].id)
    expect(panel.textContent).toContain('Opal')
    expect(panel.querySelector('button[title="Load onto Deck A"]')).toBeNull()
    expect(
      Array.from(panel.querySelectorAll('button')).some((b) => b.textContent?.includes('Mix Next'))
    ).toBe(false)

    // Enable Auto-Mix -> Mix Next appears in Queue header controls
    await act(async () => {
      usePlayerStore.setState({
        autoDjConfig: { ...usePlayerStore.getState().autoDjConfig, enabled: true }
      })
    })
    expect(
      Array.from(panel.querySelectorAll('button')).some((b) => b.textContent?.includes('Mix Next'))
    ).toBe(true)

    // Collapse drawer button calls setListenDrawerOpen(false)
    const closeBtn = container.querySelector(
      'button[aria-label="Close right drawer"]'
    ) as HTMLButtonElement
    expect(closeBtn).not.toBeNull()
    await act(async () => {
      closeBtn.click()
    })
    expect(useLibraryStore.getState().listenDrawerOpen).toBe(false)
  })

  it('2.0-P3-03d: LyricsPanel compact mode keeps offset controls, seek-on-click, and reduced-motion scrollIntoView behavior', async () => {
    const scrollSpy = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(() => {})
    const seek = vi.fn()
    const track = makeTrack(105, { title: 'Compact Lyric Track' })
    const lyricsRecord: TrackLyricsRecord = {
      trackId: 105,
      syncedLyrics: '[00:05.00] First line\n[00:15.00] Second line',
      plainLyrics: 'First line\nSecond line',
      source: 'lrclib',
      providerTrackName: null,
      providerArtistName: null,
      isInstrumental: false,
      offsetMs: 0,
      updatedAt: Date.now()
    }
    vi.mocked(window.api.lyrics.getForTrack).mockResolvedValue(lyricsRecord)

    usePlayerStore.setState({
      activeTrack: track,
      seek,
      appearanceSettings: { ...DEFAULT_APPEARANCE_SETTINGS, reducedEffects: true },
      telemetry: {
        ...usePlayerStore.getState().telemetry,
        activeDeckId: 'A',
        decks: {
          A: makeDeckTelemetry('A', { track, duration: 210, currentTime: 6 }),
          B: makeDeckTelemetry('B')
        }
      }
    })

    const { container } = await mount(React.createElement(LyricsPanel, { compact: true }))
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(scrollSpy).toHaveBeenCalledWith({ behavior: 'auto', block: 'center' })
    expect(container.textContent).toContain('-0.5s')
    expect(container.textContent).toContain('+0.0s')
    expect(container.textContent).toContain('+0.5s')

    const secondLineBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Second line')
    ) as HTMLButtonElement
    expect(secondLineBtn).toBeDefined()
    await act(async () => {
      secondLineBtn.click()
    })
    expect(seek).toHaveBeenCalledWith(15)
  })

  it('2.0-P3-03 Static Guard: M3 files satisfy Layered Studio Slate tokens and WCAG contrast rules', () => {
    const m3Files = [
      'src/renderer/src/components/player/NowPlayingOverlay.tsx',
      'src/renderer/src/components/player/ListenRightDrawer.tsx',
      'src/renderer/src/components/player/LyricsPanel.tsx',
      'src/renderer/src/components/player/PlayerBar.tsx'
    ]

    const bannedHexPattern =
      /#(?:0B0D13|0F1219|0e1220|0d101d|0E1017|0C0E14|11131C|12151E|080b14|0F121A|141824|11131B|090d16|090A0F|06070c)\b/i

    for (const relPath of m3Files) {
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
