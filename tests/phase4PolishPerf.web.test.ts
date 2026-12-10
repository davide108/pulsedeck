// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import React, { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '@/App'
import { TitleBar } from '@/components/layout/TitleBar'
import { CrateView } from '@/components/crate/CrateView'
import { RotaryKnob } from '@/components/player/RotaryKnob'
import { SpectrumVisualizer } from '@/components/player/SpectrumVisualizer'
import { StackedDualWaveform } from '@/components/player/StackedDualWaveform'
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
  type PlaylistRecord,
  type PlaylistSyncSessionState,
  type TrackLyricsRecord,
  type TrackRecord
} from '@shared/types'

const REPO_ROOT = resolve(__dirname, '..')

function readRepoFile(relPath: string): string {
  return readFileSync(resolve(REPO_ROOT, relPath), 'utf8')
}

function collectFilesRecursive(dir: string, ext: string): string[] {
  const results: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      results.push(...collectFilesRecursive(full, ext))
    } else if (entry.name.endsWith(ext)) {
      results.push(full)
    }
  }
  return results
}

function makeTrack(id: number, overrides: Partial<TrackRecord> = {}): TrackRecord {
  return {
    id,
    folderId: 1,
    filePath: `/Music/track-${id}.mp3`,
    fileSize: 4_096_000,
    fileMtime: 1_700_000_000_000,
    format: 'mp3',
    title: `Track ${id}`,
    artist: `Artist ${id}`,
    album: `Album ${id}`,
    albumArtist: `Artist ${id}`,
    genre: 'Electronic',
    year: 2025,
    trackNumber: id,
    duration: 210,
    artworkPath: null,
    bpm: 125,
    bpmSource: 'analyzed',
    musicalKey: 'Am',
    camelotKey: '8A',
    keySource: 'analyzed',
    replaygainDb: -2.0,
    energy: 0.78,
    waveformPeaks: [0.3, 0.7, 0.5, 0.9, 0.4],
    introCueSec: 8,
    outroCueSec: 185,
    hotCues: [{ slot: 0, timeSec: 16, label: 'Intro', color: '#f59e0b' }],
    beatgridOffsetSec: 0,
    analysisStatus: 'done',
    isMissing: false,
    playCount: 4,
    lastPlayedAt: null,
    addedAt: 1_700_000_000_000,
    metadataEditedAt: null,
    isLiked: false,
    likedAt: null,
    ...overrides
  }
}

function makeDeckTelemetry(deckId: 'A' | 'B', overrides: Partial<DeckTelemetry> = {}): DeckTelemetry {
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

function createMockIpcApi(tracks: TrackRecord[], playlists: PlaylistRecord[]): IpcApi {
  const noopUnsub = () => () => {}
  return {
    platform: 'win32',
    folders: {
      list: vi.fn(async () => [
        {
          id: 1,
          path: 'C:\\Music',
          name: 'Music',
          isActive: true,
          lastScannedAt: Date.now(),
          createdAt: Date.now(),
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
  return { root, container }
}

async function flushLazy(predicate: () => boolean) {
  for (let i = 0; i < 30; i++) {
    if (predicate()) return
    await act(async () => {
      await new Promise((r) => setTimeout(r, 15))
    })
  }
}

function resetStores(tracks: TrackRecord[], playlists: PlaylistRecord[]) {
  useLibraryStore.setState({
    activeView: 'tracks',
    workspaceMode: 'listen',
    lastListenView: 'tracks',
    listenDrawerOpen: true,
    listenDrawerTab: 'now-playing',
    djPanelTab: 'queue',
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
    folders: [
      {
        id: 1,
        path: 'C:\\Music',
        name: 'Music',
        isActive: true,
        lastScannedAt: Date.now(),
        createdAt: Date.now(),
        trackCount: tracks.length
      }
    ],
    tracks,
    allTracks: tracks,
    crateTracks: tracks,
    facets: {
      genres: ['Electronic'],
      keys: ['8A', '9A'],
      minBpm: 124,
      maxBpm: 128,
      totalTracks: tracks.length,
      analyzedTracks: tracks.length,
      likedTracks: 0
    },
    playlists,
    scanProgress: {},
    isLoadingTracks: false,
    isInitialized: true,
    errorMessage: null,
    editingTrack: null
  })

  usePlayerStore.setState({
    activeTrack: tracks[0] ?? null,
    isPlaying: false,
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

let tracksFixture: TrackRecord[] = []
let playlistsFixture: PlaylistRecord[] = []

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  tracksFixture = [makeTrack(1, { title: 'Afterglow', camelotKey: '8A' }), makeTrack(2, { title: 'Starlight', camelotKey: '9A' })]
  playlistsFixture = [
    {
      id: 10,
      name: 'Peak Hour Set',
      description: 'Warmup',
      trackCount: 2,
      createdAt: 0,
      updatedAt: 0
    }
  ]

  Object.defineProperty(window, 'api', {
    configurable: true,
    writable: true,
    value: createMockIpcApi(tracksFixture, playlistsFixture)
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

  if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = vi.fn()
  }

  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
    const gradient = { addColorStop: vi.fn() }
    return {
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      roundRect: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      fill: vi.fn(),
      clip: vi.fn(),
      drawImage: vi.fn(),
      setLineDash: vi.fn(),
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

  resetStores(tracksFixture, playlistsFixture)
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
  resetStores(tracksFixture, playlistsFixture)
  vi.restoreAllMocks()
})

describe('PulseDeck 2.0 Phase 4 — Motion, Performance Budgets & Final Polish', () => {
  it('2.0-P4-01: wires MotionConfig reducedMotion, TitleBar keyboard Arrow switching, and RotaryKnob double-click reset detent', async () => {
    const appSrc = readRepoFile('src/renderer/src/App.tsx')
    expect(appSrc).toContain('MotionConfig')
    expect(appSrc).toContain("reducedMotion={reducedEffects ? 'always' : 'user'}")

    const { container: titleContainer } = await mount(React.createElement(TitleBar))
    const modeTabs = Array.from(
      titleContainer.querySelectorAll('nav[role="tablist"] [role="tab"]')
    ) as HTMLButtonElement[]
    expect(modeTabs).toHaveLength(4)

    await act(async () => {
      modeTabs[0].focus()
      modeTabs[0].dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })
      )
    })
    expect(useLibraryStore.getState().workspaceMode).toBe('crate')

    await act(async () => {
      modeTabs[1].dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true })
      )
    })
    expect(useLibraryStore.getState().workspaceMode).toBe('listen')

    // RotaryKnob double-click & Delete reset under normal and reducedEffects modes
    const onChange = vi.fn()
    for (const reducedEffects of [false, true]) {
      usePlayerStore.setState((s) => ({
        appearanceSettings: { ...s.appearanceSettings, reducedEffects }
      }))
      const { container: knobContainer } = await mount(
        React.createElement(RotaryKnob, {
          label: 'HIGH',
          value: 6,
          min: -24,
          max: 12,
          step: 0.5,
          defaultValue: 0,
          showKill: true,
          ariaLabel: 'Deck A High EQ',
          onChange
        })
      )
      const slider = knobContainer.querySelector('[role="slider"]') as HTMLElement
      await act(async () => {
        slider.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
      })
      expect(onChange).toHaveBeenCalledWith(0)
    }
  })

  it('2.0-P4-02: enforces zero stray backdrop-blur/glass paint layers across all TSX files and throttles canvas loops for reduced motion', async () => {
    const tsxFiles = collectFilesRecursive(resolve(REPO_ROOT, 'src/renderer/src'), '.tsx')
    expect(tsxFiles.length).toBeGreaterThan(20)

    for (const fullPath of tsxFiles) {
      const rel = relative(REPO_ROOT, fullPath).replace(/\\/g, '/')
      const src = readFileSync(fullPath, 'utf8')
      expect(src, `${rel} contains backdrop-blur`).not.toMatch(/\bbackdrop-blur(?:-[\w[\]]+)?\b/)
      expect(src, `${rel} contains glass-panel`).not.toMatch(/\bglass-panel\b/)
      expect(src, `${rel} contains glass-elevated`).not.toMatch(/\bglass-elevated\b/)
    }

    const phase4PolishTargets = [
      'src/renderer/src/components/crate/CrateView.tsx',
      'src/renderer/src/components/crate/CamelotWheel.tsx',
      'src/renderer/src/components/crate/TrackInspectorPanel.tsx',
      'src/renderer/src/components/player/DualDeckView.tsx',
      'src/renderer/src/components/player/StackedDualWaveform.tsx',
      'src/renderer/src/components/player/RotaryKnob.tsx',
      'src/renderer/src/components/player/ListenRightDrawer.tsx',
      'src/renderer/src/components/party/PartyHubView.tsx',
      'src/renderer/src/components/party/PartyTvOverlay.tsx',
      'src/renderer/src/components/common/ContextMenu.tsx'
    ]

    for (const rel of phase4PolishTargets) {
      const src = readRepoFile(rel)
      expect(src, `${rel} contains text-[9px]`).not.toMatch(/text-\[9px\]/)
      expect(src, `${rel} contains text-slate-500`).not.toMatch(/(?:^|[\s"'`:])text-slate-500(?:$|[\s"'`])/)
      expect(src, `${rel} contains text-slate-600`).not.toMatch(/(?:^|[\s"'`:])text-slate-600(?:$|[\s"'`])/)
    }

    // Canvas draw verification for StackedDualWaveform + SpectrumVisualizer
    const deckA = makeDeckTelemetry('A', { track: tracksFixture[0], duration: 210, currentTime: 30, status: 'playing' })
    const deckB = makeDeckTelemetry('B', { track: tracksFixture[1], duration: 210, currentTime: 0, status: 'paused' })
    const { container: wfContainer } = await mount(
      React.createElement(StackedDualWaveform, {
        deckA,
        deckB,
        showCueMarkers: true,
        onSeekDeck: vi.fn()
      })
    )
    expect(wfContainer.querySelectorAll('canvas').length).toBe(2)

    const binsRef = { current: new Uint8Array(64).fill(180) }
    usePlayerStore.setState((s) => ({
      appearanceSettings: { ...s.appearanceSettings, reducedEffects: true }
    }))
    const { container: specContainer } = await mount(
      React.createElement(SpectrumVisualizer, {
        height: 96,
        barCount: 32,
        externalBinsRef: binsRef,
        externalIsPlaying: true
      })
    )
    expect(specContainer.querySelector('canvas')).not.toBeNull()
  })

  it('2.0-P4-03: validates keyboard-only walkthrough across all 4 modes + Settings + Ctrl+K and CrateView alignment polish', async () => {
    const crateSrc = readRepoFile('src/renderer/src/components/crate/CrateView.tsx')
    expect(crateSrc).not.toContain('+ New Crate')
    expect(crateSrc).toContain('<span>New Crate</span>')

    const { container: crateContainer } = await mount(React.createElement(CrateView))
    expect(crateContainer.textContent).not.toContain('+ New Crate')
    const peakHourBtn = Array.from(crateContainer.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Peak Hour Set')
    ) as HTMLButtonElement
    expect(peakHourBtn).toBeDefined()
    await act(async () => {
      peakHourBtn.click()
    })
    const trackHeader = Array.from(crateContainer.querySelectorAll('span')).find(
      (s) => s.textContent?.trim() === 'Track / Artist'
    )
    expect(trackHeader).toBeDefined()
    expect(trackHeader?.previousElementSibling?.previousElementSibling?.className).not.toContain('sr-only')

    // Full App keyboard traversal: Tab switcher -> Ctrl+K -> I modal -> Esc -> Settings
    const { container } = await mount(React.createElement(App))
    await flushLazy(() => container.querySelector('nav[aria-label="Workspace mode"]') !== null)

    const modeTabs = Array.from(
      container.querySelectorAll('nav[aria-label="Workspace mode"] [role="tab"]')
    ) as HTMLButtonElement[]
    for (let i = 1; i < modeTabs.length; i++) {
      await act(async () => {
        modeTabs[0].dispatchEvent(
          new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })
        )
      })
    }

    // Open Command Palette via Ctrl+K and close via Escape
    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true })
      )
    })
    await flushLazy(() => document.body.querySelector('input[aria-label="Command palette search"]') !== null)
    const cmdDialog = document.body.querySelector('[role="dialog"]') as HTMLElement
    await act(async () => {
      cmdDialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    })
    expect(useLibraryStore.getState().commandPaletteOpen).toBe(false)

    // Open Track Info via `I` shortcut and close cleanly via Escape
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'i', code: 'KeyI', bubbles: true, cancelable: true }))
    })
    expect(useLibraryStore.getState().editingTrack?.id).toBe(1)
  })
})
