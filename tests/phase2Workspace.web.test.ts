// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import React, { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CommandPalette } from '@/components/common/CommandPalette'
import { Sidebar } from '@/components/layout/Sidebar'
import { TitleBar } from '@/components/layout/TitleBar'
import { AlbumGrid } from '@/components/library/AlbumGrid'
import { ArtistView } from '@/components/library/ArtistView'
import { FilterBar } from '@/components/library/FilterBar'
import { PlaylistView } from '@/components/library/PlaylistView'
import { TrackTable } from '@/components/library/TrackTable'
import { SettingsView } from '@/components/settings/SettingsView'
import { useDynamicTheme } from '@/hooks/useDynamicTheme'
import { useMediaKeys } from '@/hooks/useMediaKeys'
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
    format: 'mp3',
    title: `Track ${id}`,
    artist: `Artist ${id}`,
    album: `Album ${id}`,
    albumArtist: `Artist ${id}`,
    genre: 'Electronic',
    year: 2020 + id,
    trackNumber: id,
    duration: 200 + id * 10,
    artworkPath: null,
    bpm: 120 + id * 2,
    bpmSource: 'analyzed',
    musicalKey: 'Am',
    camelotKey: '8A',
    keySource: 'analyzed',
    replaygainDb: -2.0,
    energy: 0.7,
    waveformPeaks: [0.3, 0.6, 0.8],
    introCueSec: 8,
    outroCueSec: 175,
    hotCues: [],
    beatgridOffsetSec: null,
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
        genres: ['Electronic', 'House'],
        keys: ['8A', '9A'],
        minBpm: 120,
        maxBpm: 130,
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
    activeView: 'tracks',
    workspaceMode: 'listen',
    lastListenView: 'tracks',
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
    folders: [],
    tracks: [],
    allTracks: [],
    facets: {
      genres: [],
      keys: [],
      minBpm: null,
      maxBpm: null,
      totalTracks: 10,
      analyzedTracks: 8,
      likedTracks: 2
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
                width: 1024,
                height: 800,
                top: 0,
                left: 0,
                bottom: 800,
                right: 1024,
                x: 0,
                y: 0,
                toJSON: () => ({})
              } as DOMRectReadOnly,
              borderBoxSize: [{ inlineSize: 1024, blockSize: 800 }],
              contentBoxSize: [{ inlineSize: 1024, blockSize: 800 }],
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
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1024)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(800)
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({
    width: 1024,
    height: 800,
    top: 0,
    left: 0,
    bottom: 800,
    right: 1024,
    x: 0,
    y: 0,
    toJSON: () => ({})
  }))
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

describe('PulseDeck 2.0 Phase 2 — Adaptive Shell, Command Palette, Library & Tabbed Settings', () => {
  it('2.0-P2-01: TitleBar renders 4-mode switcher, clickable DSP pill, Ctrl+K trigger, and Sidebar removes duplicate Settings button', async () => {
    const { container: titleContainer } = await mount(React.createElement(TitleBar))
    const { container: sidebarContainer } = await mount(React.createElement(Sidebar))

    const modeTabs = Array.from(titleContainer.querySelectorAll('[role="tablist"] [role="tab"]'))
    expect(modeTabs.map((t) => t.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      'Listen',
      'Crate',
      'DJ Booth',
      'Party Hub'
    ])

    // Switch through Crate -> DJ Booth -> Party Hub
    await act(async () => {
      ;(modeTabs[1] as HTMLButtonElement).click()
    })
    expect(useLibraryStore.getState().workspaceMode).toBe('crate')
    expect(useLibraryStore.getState().activeView).toBe('folders')

    await act(async () => {
      ;(modeTabs[3] as HTMLButtonElement).click()
    })
    expect(useLibraryStore.getState().workspaceMode).toBe('party')
    expect(useLibraryStore.getState().activeView).toBe('autodj')
    expect(useLibraryStore.getState().djPanelTab).toBe('party')

    // Clickable DSP pill jumps to Settings > Library & DSP tab
    const dspBtn = titleContainer.querySelector(
      'button[aria-label="DSP analysis status"]'
    ) as HTMLButtonElement
    expect(dspBtn).not.toBeNull()
    await act(async () => {
      dspBtn.click()
    })
    expect(useLibraryStore.getState().activeView).toBe('settings')
    expect(useLibraryStore.getState().activeSettingsTab).toBe('library')

    // Command palette trigger pill toggles CommandPalette
    const cmdBtn = titleContainer.querySelector(
      'button[aria-label="Open Command Palette"]'
    ) as HTMLButtonElement
    expect(cmdBtn).not.toBeNull()
    await act(async () => {
      cmdBtn.click()
    })
    expect(useLibraryStore.getState().commandPaletteOpen).toBe(true)

    // Sidebar has no duplicate Settings button and no DJ Engine / DJ Booth link
    const sidebarButtons = Array.from(sidebarContainer.querySelectorAll('button'))
    expect(sidebarButtons.some((b) => b.textContent?.trim() === 'Settings')).toBe(false)
    expect(sidebarButtons.some((b) => b.textContent?.includes('DJ Booth'))).toBe(false)
    expect(sidebarContainer.textContent).not.toContain('DJ Engine')

    // Clicking "Manage Folders" in Sidebar opens Settings > Library & DSP Analyzer (not Crate)
    useLibraryStore.setState({ workspaceMode: 'listen', activeView: 'tracks', activeSettingsTab: 'appearance' })
    const manageFoldersBtn = sidebarContainer.querySelector(
      'button[title="Manage Folders"]'
    ) as HTMLButtonElement
    expect(manageFoldersBtn).not.toBeNull()
    await act(async () => {
      manageFoldersBtn.click()
    })
    expect(useLibraryStore.getState().activeView).toBe('settings')
    expect(useLibraryStore.getState().activeSettingsTab).toBe('library')
    expect(useLibraryStore.getState().workspaceMode).toBe('listen')
  })

  it('2.0-P2-02: CommandPalette toggles via Ctrl+K, searches tracks/DJ actions/settings, executes actions, and closes on Escape', async () => {
    const t1 = makeTrack(1, { title: 'Glue', artist: 'Bicep', album: 'Isles', bpm: 125, camelotKey: '9A' })
    const t2 = makeTrack(2, { title: 'Midnight Horizon', artist: 'Kiasmos', album: 'Blurred', bpm: 122, camelotKey: '8A' })
    const playlist: PlaylistRecord = { id: 10, name: 'Warmup Set', description: null, trackCount: 1, createdAt: 0, updatedAt: 0 }

    const playTrack = vi.fn(async () => {})
    const loadTrackToDeck = vi.fn(async () => {})
    const toggleAutoDj = vi.fn()
    useLibraryStore.setState({ allTracks: [t1, t2], tracks: [t1, t2], playlists: [playlist] })
    usePlayerStore.setState({ playTrack, loadTrackToDeck, toggleAutoDj, nowPlayingOpen: true })

    function MediaKeysHarness() {
      useMediaKeys()
      return React.createElement(CommandPalette)
    }

    await mount(React.createElement(MediaKeysHarness))

    // Ctrl+K opens Command Palette
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true }))
    })
    expect(useLibraryStore.getState().commandPaletteOpen).toBe(true)

    const input = document.body.querySelector('input[aria-label="Command palette search"]') as HTMLInputElement
    expect(input).not.toBeNull()

    // Searching "bicep" surfaces track + quick Deck A/B buttons + Artist match
    await act(async () => {
      setReactInputValue(input, 'bicep')
    })
    expect(document.body.textContent).toContain('Glue')
    expect(document.body.textContent).toContain('Bicep')

    const loadDeckABtn = document.body.querySelector(
      'button[aria-label="Load Glue to Deck A"]'
    ) as HTMLButtonElement
    expect(loadDeckABtn).not.toBeNull()
    await act(async () => {
      loadDeckABtn.click()
    })
    expect(loadTrackToDeck).toHaveBeenCalledWith('A', t1, { autoplay: false })
    expect(useLibraryStore.getState().commandPaletteOpen).toBe(false)

    // Re-open with Ctrl+K while NowPlayingOverlay is open and press Escape — closes only CommandPalette
    usePlayerStore.setState({ nowPlayingOpen: true })
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true }))
    })
    expect(useLibraryStore.getState().commandPaletteOpen).toBe(true)

    const dialogEl = document.body.querySelector('[role="dialog"]') as HTMLElement
    await act(async () => {
      dialogEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    })
    expect(useLibraryStore.getState().commandPaletteOpen).toBe(false)
    expect(usePlayerStore.getState().nowPlayingOpen).toBe(true)
  })

  it('2.0-P2-03: FilterBar Column Picker & TrackTable support column toggling, horizontal scroll, multi-select batch bar, and keyboard nav', async () => {
    const t1 = makeTrack(1, { title: 'Alpha', artist: 'Artist One' })
    const t2 = makeTrack(2, { title: 'Beta', artist: 'Artist Two' })
    const t3 = makeTrack(3, { title: 'Gamma', artist: 'Artist Three' })
    const playlist: PlaylistRecord = { id: 5, name: 'Night Crate', description: null, trackCount: 0, createdAt: 0, updatedAt: 0 }

    const playTrack = vi.fn(async () => {})
    const addTrackToAutoDjQueue = vi.fn()
    const addTrackToPlaylist = vi.fn(async () => {})
    const setVolume = vi.fn()

    useLibraryStore.setState({ tracks: [t1, t2, t3], allTracks: [t1, t2, t3], playlists: [playlist], addTrackToPlaylist })
    usePlayerStore.setState({ playTrack, addTrackToAutoDjQueue, setVolume })

    function LibraryHarness() {
      useMediaKeys()
      return React.createElement(
        React.Fragment,
        null,
        React.createElement(FilterBar),
        React.createElement(TrackTable)
      )
    }

    const { container } = await mount(React.createElement(LibraryHarness))

    // Unified horizontal + vertical scroll container exists and renders virtualized horizontal grid rows
    const scrollContainer = container.querySelector('[data-track-table-scroll]') as HTMLElement
    expect(scrollContainer).not.toBeNull()
    expect(scrollContainer.className).toContain('overflow-auto')
    const headerRow = scrollContainer.querySelector('[role="row"]') as HTMLElement
    expect(headerRow.style.gridTemplateColumns.split(/\s+/).length).toBeGreaterThanOrEqual(8)
    const renderedRows = container.querySelectorAll('[data-track-row]')
    expect(renderedRows.length).toBe(3)
    expect((renderedRows[0] as HTMLElement).style.gridTemplateColumns).toBe(
      headerRow.style.gridTemplateColumns
    )
    expect(readRepoFile('src/renderer/src/components/library/TrackTable.tsx')).not.toMatch(
      /grid-cols-\[\$/
    )

    // Toggle "Genre" column off via Column Picker
    const colBtn = container.querySelector('button[aria-label="Toggle table columns"]') as HTMLButtonElement
    await act(async () => {
      colBtn.click()
    })
    const genreToggle = Array.from(container.querySelectorAll('[role="menuitemcheckbox"]')).find((b) =>
      b.textContent?.includes('Genre')
    ) as HTMLButtonElement
    await act(async () => {
      genreToggle.click()
    })
    expect(useLibraryStore.getState().visibleTableColumns.genre).toBe(false)
    expect(scrollContainer.textContent).not.toContain('Electronic')

    // Keyboard nav inside TrackTable: ArrowDown selects Alpha, ArrowDown selects Beta, Enter plays Beta (without changing volume)
    const tableGrid = container.querySelector('[data-track-table]') as HTMLElement
    await act(async () => {
      tableGrid.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', code: 'ArrowDown', bubbles: true, cancelable: true }))
    })
    await act(async () => {
      tableGrid.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', code: 'ArrowDown', bubbles: true, cancelable: true }))
    })
    await act(async () => {
      tableGrid.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }))
    })
    expect(setVolume).not.toHaveBeenCalled()
    expect(playTrack).toHaveBeenCalledWith(t2, [t1, t2, t3])

    // Shift+ArrowDown selects range -> Batch action bar appears
    await act(async () => {
      tableGrid.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', code: 'ArrowDown', shiftKey: true, bubbles: true, cancelable: true }))
    })
    const batchBar = container.querySelector('[aria-label="Batch track actions"]') as HTMLElement
    expect(batchBar).not.toBeNull()
    expect(batchBar.textContent).toContain('2 selected')

    const queueBtn = Array.from(batchBar.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Load to Queue')
    ) as HTMLButtonElement
    await act(async () => {
      queueBtn.click()
    })
    expect(addTrackToAutoDjQueue).toHaveBeenCalledTimes(2)
  })

  it('2.0-P2-04: ArtistView filters by clickable album chip, AlbumGrid sorts albums, and PlaylistView edits description + exposes drag handles', async () => {
    const tracks = [
      makeTrack(1, { title: 'Song A', artist: 'Bicep', album: 'Zeta Album', year: 2018, addedAt: 100 }),
      makeTrack(2, { title: 'Song B', artist: 'Bicep', album: 'Alpha Album', year: 2023, addedAt: 500 })
    ]
    const playlist: PlaylistRecord = {
      id: 7,
      name: 'Club Set',
      description: 'Warmup',
      trackCount: 2,
      createdAt: 0,
      updatedAt: 0
    }
    const renamePlaylist = vi.fn(async () => {})
    useLibraryStore.setState({
      tracks,
      allTracks: tracks,
      playlists: [playlist],
      activeView: 'playlist',
      selectedPlaylistId: 7,
      renamePlaylist
    })

    // 1. ArtistView album chip toggle
    const { container: artistContainer } = await mount(React.createElement(ArtistView))
    const albumChip = Array.from(artistContainer.querySelectorAll('button')).find(
      (b) => b.getAttribute('aria-pressed') !== null && b.textContent?.includes('Alpha Album')
    ) as HTMLButtonElement
    expect(albumChip).toBeDefined()
    expect(albumChip.getAttribute('aria-pressed')).toBe('false')
    await act(async () => {
      albumChip.click()
    })
    expect(albumChip.getAttribute('aria-pressed')).toBe('true')
    const artistRows = artistContainer.querySelectorAll('[data-track-row]')
    expect(artistRows.length).toBe(1)
    expect(artistRows[0].textContent).toContain('Song B')

    // 2. AlbumGrid sort selector + keyboard-accessible cards
    const { container: albumContainer } = await mount(React.createElement(AlbumGrid))
    const sortSelect = albumContainer.querySelector('select[aria-label="Sort albums by"]') as HTMLSelectElement
    expect(sortSelect).not.toBeNull()
    await act(async () => {
      sortSelect.value = 'year'
      sortSelect.dispatchEvent(new Event('change', { bubbles: true }))
    })
    const openButtons = Array.from(albumContainer.querySelectorAll('button[aria-label^="Open album "]'))
    expect(openButtons.length).toBe(2)
    expect(openButtons[0].getAttribute('aria-label')).toContain('Alpha Album')

    // 3. PlaylistView inline description edit + drag-reorder handle + Shuffle / icon Send to Mobile / Added column
    const playTrack = vi.fn(async (_track: TrackRecord, _queue?: TrackRecord[]) => {})
    const setShuffle = vi.fn()
    const toggleSort = vi.fn()
    useLibraryStore.setState({ toggleSort })
    usePlayerStore.setState({ playTrack, setShuffle })

    const { container: plContainer } = await mount(React.createElement(PlaylistView))
    const dragHandles = plContainer.querySelectorAll('button[aria-label^="Drag to reorder "]')
    expect(dragHandles.length).toBe(2)

    // Shuffle button enables shuffle and starts a track from the playlist
    const shuffleBtn = Array.from(plContainer.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Shuffle'
    ) as HTMLButtonElement
    expect(shuffleBtn).toBeDefined()
    await act(async () => {
      shuffleBtn.click()
    })
    expect(setShuffle).toHaveBeenCalledWith(true)
    expect(playTrack).toHaveBeenCalledTimes(1)
    expect(tracks).toContain(playTrack.mock.calls[0][0])

    // Send to Mobile is icon-only and sits between Play and Delete
    const playBtn = Array.from(plContainer.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Play'
    ) as HTMLButtonElement
    const sendBtn = plContainer.querySelector(
      'button[aria-label="Send to Mobile"]'
    ) as HTMLButtonElement
    const deleteBtn = plContainer.querySelector(
      'button[title="Delete playlist"]'
    ) as HTMLButtonElement
    expect(sendBtn).not.toBeNull()
    expect(sendBtn.textContent?.trim()).toBe('')
    expect(Boolean(playBtn.compareDocumentPosition(sendBtn) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true)
    expect(Boolean(sendBtn.compareDocumentPosition(deleteBtn) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true)

    // Sortable "Added" column header renders inside playlist view and calls toggleSort('added_at')
    const addedHeaderBtn = Array.from(plContainer.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Added'
    ) as HTMLButtonElement
    expect(addedHeaderBtn).toBeDefined()
    await act(async () => {
      addedHeaderBtn.click()
    })
    expect(toggleSort).toHaveBeenCalledWith('added_at')

    const editDescBtn = plContainer.querySelector(
      'button[aria-label="Edit playlist description"]'
    ) as HTMLButtonElement
    await act(async () => {
      editDescBtn.click()
    })
    const descInput = plContainer.querySelector(
      'input[aria-label="Playlist description"]'
    ) as HTMLInputElement
    await act(async () => {
      setReactInputValue(descInput, 'Peak hour transitions')
      descInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    })
    expect(renamePlaylist).toHaveBeenCalledWith(7, 'Club Set', 'Peak hour transitions')
  })

  it('2.0-P2-05: SettingsView renders 2-column 8-tab nav, live search across categories, font size presets, and accessible segmented ARIA', async () => {
    function SettingsWithTheme() {
      useDynamicTheme()
      return React.createElement(SettingsView)
    }

    const { container } = await mount(React.createElement(SettingsWithTheme))

    const tabs = Array.from(container.querySelectorAll('[role="tablist"] [role="tab"]'))
    expect(tabs.length).toBe(8)

    // Single-tab view renders heading once (not duplicated inside section card)
    const headings = Array.from(container.querySelectorAll('h1, h2')).map((h) =>
      h.textContent?.trim()
    )
    expect(headings.filter((h) => h === 'Appearance & Theme')).toHaveLength(1)

    // Appearance tab segmented controls expose role="radiogroup" and aria-pressed
    const radioGroups = container.querySelectorAll('[role="radiogroup"]')
    expect(radioGroups.length).toBeGreaterThanOrEqual(2)
    const pressedButtons = container.querySelectorAll('[role="radiogroup"] button[aria-pressed]')
    expect(pressedButtons.length).toBeGreaterThanOrEqual(2)

    // Safe Font Size preset switcher (Compact / Default / Comfortable / Large) updates html root font-size
    const fontGroup = container.querySelector('[role="radiogroup"][aria-label="Font size preset"]') as HTMLElement
    expect(fontGroup).not.toBeNull()
    const fontButtons = Array.from(fontGroup.querySelectorAll('button')) as HTMLButtonElement[]
    expect(fontButtons.map((b) => b.textContent?.trim())).toEqual([
      'Compact',
      'Default',
      'Comfortable',
      'Large'
    ])
    expect(document.documentElement.style.fontSize).toBe('16px')

    await act(async () => {
      fontButtons[3].click()
    })
    expect(usePlayerStore.getState().appearanceSettings.fontSizePreset).toBe('large')
    expect(document.documentElement.style.fontSize).toBe('18px')
    expect(document.documentElement.dataset.fontSizePreset).toBe('large')

    await act(async () => {
      fontButtons[0].click()
    })
    expect(document.documentElement.style.fontSize).toBe('15px')
    expect(document.documentElement.dataset.fontSizePreset).toBe('compact')

    // Switch to Library & DSP Analyzer tab -> inline Watched Folders manager with Add / Remove controls
    useLibraryStore.setState({
      folders: [
        {
          id: 1,
          path: 'C:\\Music\\House',
          name: 'House',
          isActive: true,
          lastScannedAt: Date.now(),
          createdAt: Date.now(),
          trackCount: 42
        }
      ]
    })
    const libraryTab = tabs.find((t) => t.textContent?.includes('Library')) as HTMLButtonElement
    await act(async () => {
      libraryTab.click()
    })
    expect(container.textContent).toContain('Watched Folders')
    expect(container.textContent).toContain('Add Folder')
    expect(container.textContent).toContain('House')
    expect(container.querySelector('button[aria-label="Remove House"]')).not.toBeNull()

    // Switch to Audio Output & PFL tab
    const audioTab = tabs.find((t) => t.textContent?.includes('Audio Output')) as HTMLButtonElement
    await act(async () => {
      audioTab.click()
    })
    expect(container.textContent).toContain('Headphone Cue Volume')

    // Instant search finds matching rows from multiple categories
    const searchInput = container.querySelector('input[aria-label="Filter settings"]') as HTMLInputElement
    await act(async () => {
      setReactInputValue(searchInput, 'port')
    })
    expect(container.textContent).toContain('Filtered Settings')
    expect(container.querySelector('input[aria-label="Party server port"]')).not.toBeNull()

    // Clearing search returns to active tab
    const clearBtn = container.querySelector('button[aria-label="Clear settings filter"]') as HTMLButtonElement
    await act(async () => {
      clearBtn.click()
    })
    expect(container.textContent).toContain('Audio Output & PFL Routing')
  })

  it('TrackTable supports sending single or multiple selected songs to mobile via context menu and batch bar', async () => {
    const t1 = makeTrack(11, { title: 'Midnight Pulse', artist: 'Kaelen Vance' })
    const t2 = makeTrack(12, { title: 'Glass Horizon', artist: 'Sora' })
    const startPlaylist = vi.fn(
      async (source: Parameters<typeof window.api.sync.startPlaylist>[0]): Promise<PlaylistSyncSessionState> => ({
        active: true,
        sessionId: 'sess-tracks',
        source,
        playlistName:
          source.type === 'tracks' && source.trackIds.length === 1
            ? 'Midnight Pulse'
            : '2 Selected Songs',
        totalTracks: source.type === 'tracks' ? source.trackIds.length : 0,
        totalBytes: 8_000_000,
        port: 4546,
        primaryUrl: 'http://192.168.1.50:4546',
        syncUrl: 'http://192.168.1.50:4546/sync?token=abc',
        allUrls: ['http://192.168.1.50:4546'],
        qrSvgDataUrl: null,
        pin: '1234',
        token: 'abc',
        manifestFetchedCount: 0,
        transferredTrackIds: [],
        bytesSent: 0,
        currentTransferTrackTitle: null,
        lastClientActivityAt: null,
        completion: null
      })
    )
    window.api.sync.startPlaylist = startPlaylist

    useLibraryStore.setState({ tracks: [t1, t2], allTracks: [t1, t2] })
    const { container } = await mount(React.createElement(TrackTable))

    // 0. Plain clicking a track row does NOT select it or open the batch bar; Ctrl+Click toggles selection
    const rows = container.querySelectorAll('[data-track-row]')
    expect(rows.length).toBe(2)
    await act(async () => {
      rows[0].dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    })
    expect(rows[0].getAttribute('aria-selected')).toBe('false')
    expect(container.querySelector('[aria-label="Batch track actions"]')).toBeNull()

    await act(async () => {
      rows[0].dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }))
    })
    expect(rows[0].getAttribute('aria-selected')).toBe('true')
    await act(async () => {
      rows[0].dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }))
    })
    expect(rows[0].getAttribute('aria-selected')).toBe('false')

    // 1. Right-click single track -> "Send to Mobile"
    await act(async () => {
      rows[0].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 50, clientY: 50 }))
    })
    const sendMenuBtn = Array.from(document.body.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Send to Mobile'
    ) as HTMLButtonElement
    expect(sendMenuBtn).toBeDefined()
    await act(async () => {
      sendMenuBtn.click()
    })
    expect(startPlaylist).toHaveBeenCalledWith({
      type: 'tracks',
      trackIds: [11],
      name: 'Midnight Pulse'
    })
    expect(document.body.textContent).toContain('Send Song to Mobile')

    // Close modal
    const closeModalBtn = document.body.querySelector(
      'button[aria-label="Close Wi-Fi sync modal"]'
    ) as HTMLButtonElement
    await act(async () => {
      closeModalBtn.click()
    })

    // 2. Select both tracks via checkboxes -> click "Send to Mobile" in Floating Batch Action Bar
    const checkboxes = Array.from(
      container.querySelectorAll('[data-track-row] input[type="checkbox"]')
    ) as HTMLInputElement[]
    expect(checkboxes.length).toBe(2)
    await act(async () => {
      checkboxes[0].click()
    })
    await act(async () => {
      checkboxes[1].click()
    })
    const batchRegion = container.querySelector('[aria-label="Batch track actions"]') as HTMLElement
    expect(batchRegion).not.toBeNull()
    const batchSendBtn = Array.from(batchRegion.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Send to Mobile')
    ) as HTMLButtonElement
    expect(batchSendBtn).toBeDefined()
    await act(async () => {
      batchSendBtn.click()
    })
    expect(startPlaylist).toHaveBeenLastCalledWith({
      type: 'tracks',
      trackIds: [11, 12],
      name: undefined
    })
    expect(document.body.textContent).toContain('Send Songs to Mobile')
  })

  it('2.0-P2 Static Guard: all Phase 2 files uphold Layered Studio Slate surface tokens and WCAG contrast rules', () => {
    const phase2Files = [
      'src/renderer/src/components/layout/TitleBar.tsx',
      'src/renderer/src/components/layout/Sidebar.tsx',
      'src/renderer/src/components/common/CommandPalette.tsx',
      'src/renderer/src/components/library/FilterBar.tsx',
      'src/renderer/src/components/library/TrackTable.tsx',
      'src/renderer/src/components/library/ArtistView.tsx',
      'src/renderer/src/components/library/AlbumGrid.tsx',
      'src/renderer/src/components/library/PlaylistView.tsx',
      'src/renderer/src/components/settings/SettingsView.tsx'
    ]

    const bannedHexPattern =
      /#(?:0B0D13|0F1219|0e1220|0d101d|0E1017|0C0E14|11131C|12151E|080b14|0F121A|141824|11131B|090d16)\b/i

    for (const relPath of phase2Files) {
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
