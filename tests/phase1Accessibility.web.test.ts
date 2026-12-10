// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import React, { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MiniPlayer } from '@/components/layout/MiniPlayer'
import { AlbumGrid } from '@/components/library/AlbumGrid'
import { PlaylistSyncModal } from '@/components/library/PlaylistSyncModal'
import { TrackInfoModal } from '@/components/library/TrackInfoModal'
import { EnlargedQrModal, PartyModePanel } from '@/components/party/PartyModePanel'
import { PartyRecapModal } from '@/components/party/PartyRecapModal'
import { PartySetupModal } from '@/components/party/PartySetupModal'
import { PartyTvOverlay } from '@/components/party/PartyTvOverlay'
import { DualDeckView } from '@/components/player/DualDeckView'
import { LyricsPanel } from '@/components/player/LyricsPanel'
import { NowPlayingOverlay } from '@/components/player/NowPlayingOverlay'
import { PlayerBar } from '@/components/player/PlayerBar'
import { SettingsView } from '@/components/settings/SettingsView'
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
  type DeckTelemetry,
  type PartyGuestRequest,
  type PartySessionRecap,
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
    format: 'mp3',
    title: `Track ${id}`,
    artist: `Artist ${id}`,
    album: `Album ${id}`,
    albumArtist: `Artist ${id}`,
    genre: 'Electronic',
    year: 2025,
    trackNumber: id,
    duration: 200,
    artworkPath: null,
    bpm: 124,
    bpmSource: 'analyzed',
    musicalKey: 'Am',
    camelotKey: '8A',
    keySource: 'analyzed',
    replaygainDb: -2.5,
    energy: 0.72,
    waveformPeaks: [0.2, 0.5, 0.85, 0.4, 0.7],
    introCueSec: 8,
    outroCueSec: 175,
    hotCues: [],
    beatgridOffsetSec: null,
    analysisStatus: 'done',
    isMissing: false,
    playCount: 3,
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

function makePartyTools(overrides: Partial<PartyToolStatus> = {}): PartyToolStatus {
  return {
    checkedAt: Date.now(),
    platform: 'win32',
    spotdl: { available: true, resolvedPath: '/usr/local/bin/spotdl', version: '4.2.5' },
    ytDlp: { available: true, resolvedPath: '/usr/local/bin/yt-dlp', version: '2025.1.1' },
    ffmpeg: { available: true, resolvedPath: '/usr/local/bin/ffmpeg', version: '7.1' },
    ...overrides
  }
}

function makePartySession(overrides: Partial<PartySessionState> = {}): PartySessionState {
  return {
    active: true,
    port: 4545,
    primaryUrl: 'http://192.168.1.42:4545',
    allUrls: ['http://192.168.1.42:4545'],
    qrSvgDataUrl: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg"></svg>',
    pin: '4829',
    connectedGuests: 3,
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
    guestName: 'Alex',
    source: 'missing-search',
    status,
    statusNote: null,
    errorMessage: null,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    trackId: null,
    title: `Song ${id}`,
    artist: `Artist ${id}`,
    album: null,
    durationSec: 210,
    artworkUrl: null,
    externalUrl: null,
    voteGuestIds: ['guest-1'],
    voteCount: 1,
    enqueuedInRenderer: false,
    ...overrides
  }
}

function makePartyRecap(overrides: Partial<PartySessionRecap> = {}): PartySessionRecap {
  return {
    sessionId: 'session-1',
    startedAt: 1_700_000_000_000,
    endedAt: 1_700_003_600_000,
    durationSec: 3600,
    totalGuests: 8,
    totalRequests: 14,
    acceptedRequests: 11,
    downloadedRequests: 3,
    totalVotesCast: 27,
    topArtist: { artist: 'Daft Punk', requestCount: 4 },
    mostUpvotedTrack: {
      trackId: 1,
      title: 'One More Time',
      artist: 'Daft Punk',
      votes: 9,
      requestedBy: 'Sam'
    },
    ...overrides
  }
}

function makeSyncState(overrides: Partial<PlaylistSyncSessionState> = {}): PlaylistSyncSessionState {
  return {
    active: true,
    sessionId: 'sync-1',
    source: { type: 'liked' },
    playlistName: 'Liked Songs',
    totalTracks: 12,
    totalBytes: 48_000_000,
    port: 4546,
    primaryUrl: 'http://192.168.1.42:4546',
    syncUrl: 'http://192.168.1.42:4546/?token=abc',
    allUrls: ['http://192.168.1.42:4546/?token=abc'],
    qrSvgDataUrl: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg"></svg>',
    pin: '1234',
    token: 'abc',
    manifestFetchedCount: 0,
    transferredTrackIds: [],
    bytesSent: 0,
    currentTransferTrackTitle: null,
    lastClientActivityAt: null,
    completion: null,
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
      getState: vi.fn(async () => makePartySession({ active: false })),
      start: vi.fn(async () => makePartySession()),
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
      getState: vi.fn(async () => makeSyncState({ active: false })),
      startPlaylist: vi.fn(async () => makeSyncState()),
      stop: vi.fn(async () => makeSyncState({ active: false }))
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
    },
    unmount: async () => {
      await act(async () => {
        root.unmount()
      })
      container.remove()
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
    selectedPlaylistId: null,
    selectedAlbum: null,
    selectedArtist: null,
    folders: [],
    tracks: [],
    allTracks: [],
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
    session: null,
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

function setReactInputValue(input: HTMLInputElement, value: string) {
  const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  valueSetter?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
}

function createPointerEvent(type: string, init: PointerEventInit = {}): Event {
  if (typeof window.PointerEvent === 'function') {
    return new window.PointerEvent(type, { bubbles: true, cancelable: true, ...init })
  }
  return new window.MouseEvent(type, { bubbles: true, cancelable: true, ...init })
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

  const api = createMockIpcApi()
  Object.defineProperty(window, 'api', {
    configurable: true,
    writable: true,
    value: api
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

  if (typeof window.PointerEvent !== 'function') {
    window.PointerEvent = window.MouseEvent as unknown as typeof PointerEvent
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
  resetStores()
  vi.restoreAllMocks()
})

describe('Phase 1 Accessibility, Tokens & Bug Fixes', () => {
  it('2.0-P1-01: mounts EnlargedQrModal once at App root and zero times inside PartyModePanel', async () => {
    const partyModeSrc = readRepoFile('src/renderer/src/components/party/PartyModePanel.tsx')
    const appSrc = readRepoFile('src/renderer/src/App.tsx')

    expect(partyModeSrc).toMatch(/export\s+function\s+EnlargedQrModal\s*\(/)
    expect(partyModeSrc).not.toMatch(/<EnlargedQrModal\b/)

    const appMatches = appSrc.match(/<EnlargedQrModal\b/g) ?? []
    expect(appMatches).toHaveLength(1)

    usePartyStore.setState({
      session: makePartySession({ active: true }),
      enlargedQrOpen: true
    })

    await mount(React.createElement(PartyModePanel))
    expect(document.body.querySelectorAll('[role="dialog"]')).toHaveLength(0)

    await mount(React.createElement(EnlargedQrModal))
    expect(document.body.querySelectorAll('[role="dialog"]')).toHaveLength(1)
  })

  it('2.0-P1-02: SettingsView buffers party server port edits, commits valid 1024-65535 on Enter/blur once, and reverts invalid input', async () => {
    const updatePartySettings = vi.fn(async (patch: { port?: number }) => {
      if (typeof patch.port === 'number') {
        const current = usePartyStore.getState().session ?? makePartySession({ active: false })
        usePartyStore.setState({
          session: {
            ...current,
            settings: { ...current.settings, port: patch.port }
          }
        })
      }
    })

    usePartyStore.setState({
      session: makePartySession({
        active: false,
        settings: { ...DEFAULT_PARTY_SETTINGS, port: 4173 }
      }),
      updatePartySettings
    })

    const { container } = await mount(React.createElement(SettingsView))
    const partyTab = Array.from(container.querySelectorAll('[role="tab"]')).find((el) =>
      el.textContent?.includes('Party Mode')
    ) as HTMLButtonElement | undefined
    expect(partyTab).toBeDefined()
    await act(async () => {
      partyTab?.click()
    })
    const input = container.querySelector('input[aria-label="Party server port"]') as HTMLInputElement
    expect(input).not.toBeNull()
    expect(input.value).toBe('4173')

    // Clearing and typing intermediate digits does NOT fire IPC updates
    await act(async () => {
      setReactInputValue(input, '')
    })
    expect(input.value).toBe('')
    expect(updatePartySettings).not.toHaveBeenCalled()

    await act(async () => {
      setReactInputValue(input, '80')
    })
    expect(updatePartySettings).not.toHaveBeenCalled()

    await act(async () => {
      setReactInputValue(input, '8080')
    })
    expect(updatePartySettings).not.toHaveBeenCalled()

    // Pressing Enter commits once; subsequent blur must not duplicate IPC call
    await act(async () => {
      input.focus()
      input.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
      )
    })
    expect(updatePartySettings).toHaveBeenCalledTimes(1)
    expect(updatePartySettings).toHaveBeenLastCalledWith({ port: 8080 })

    await act(async () => {
      input.blur()
      input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
    })
    expect(updatePartySettings).toHaveBeenCalledTimes(1)

    // Blur alone commits valid changed value
    await act(async () => {
      input.focus()
      setReactInputValue(input, '9090')
    })
    await act(async () => {
      input.blur()
      input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
    })
    expect(updatePartySettings).toHaveBeenCalledTimes(2)
    expect(updatePartySettings).toHaveBeenLastCalledWith({ port: 9090 })

    // Invalid ports revert without IPC write
    for (const invalidValue of ['80', '70000', 'abc', '']) {
      await act(async () => {
        input.focus()
        setReactInputValue(input, invalidValue)
      })
      await act(async () => {
        input.blur()
        input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
      })
      expect(updatePartySettings).toHaveBeenCalledTimes(2)
      expect(input.value).toBe('9090')
    }

    // Pressing Escape reverts buffered value without committing
    await act(async () => {
      input.focus()
      setReactInputValue(input, '9999')
    })
    await act(async () => {
      input.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
      )
    })
    expect(updatePartySettings).toHaveBeenCalledTimes(2)
    expect(input.value).toBe('9090')
  })

  it('2.0-P1-03: PartyModePanel clear button label, disabled state, and clearRequests scope track active tab', async () => {
    const clearRequests = vi.fn(async () => {})
    usePartyStore.setState({
      session: makePartySession({
        active: true,
        requests: [makePartyRequest('bm-1', 'bookmarked')]
      }),
      clearRequests
    })

    const { container } = await mount(React.createElement(PartyModePanel))

    const findTab = (prefix: string) =>
      Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.trim().startsWith(prefix)
      ) as HTMLButtonElement

    const findClearBtn = () =>
      Array.from(container.querySelectorAll('button')).find((b) =>
        /^Clear\s+(Resolved|Bookmarks)$/.test(b.textContent?.trim() ?? '')
      ) as HTMLButtonElement

    // Pending tab: 0 resolved history -> "Clear Resolved" & disabled even though 1 bookmark exists
    expect(findClearBtn().textContent?.trim()).toBe('Clear Resolved')
    expect(findClearBtn().disabled).toBe(true)

    // Queued / History tab: still "Clear Resolved" & disabled
    await act(async () => {
      findTab('Queued / History').click()
    })
    expect(findClearBtn().textContent?.trim()).toBe('Clear Resolved')
    expect(findClearBtn().disabled).toBe(true)

    // Bookmarks tab: label reads "Clear Bookmarks", enabled, and invokes clearRequests('bookmarks')
    await act(async () => {
      findTab('Bookmarks').click()
    })
    expect(findClearBtn().textContent?.trim()).toBe('Clear Bookmarks')
    expect(findClearBtn().disabled).toBe(false)

    await act(async () => {
      findClearBtn().click()
    })
    expect(clearRequests).toHaveBeenCalledWith('bookmarks')

    // Now flip to 1 resolved history and 0 bookmarks -> Pending/History enabled, Bookmarks disabled
    clearRequests.mockClear()
    await act(async () => {
      usePartyStore.setState({
        session: makePartySession({
          active: true,
          requests: [makePartyRequest('hist-1', 'played')]
        })
      })
    })
    expect(findClearBtn().textContent?.trim()).toBe('Clear Bookmarks')
    expect(findClearBtn().disabled).toBe(true)

    await act(async () => {
      findTab('Pending').click()
    })
    expect(findClearBtn().textContent?.trim()).toBe('Clear Resolved')
    expect(findClearBtn().disabled).toBe(false)

    await act(async () => {
      findClearBtn().click()
    })
    expect(clearRequests).toHaveBeenCalledWith('resolved')
  })

  it('2.0-P1-04: enforces minimum typography/contrast across 7 target files and associates PartySetupModal labels', async () => {
    const targetFiles = [
      'src/renderer/src/components/library/TrackInfoModal.tsx',
      'src/renderer/src/components/party/PartyRecapModal.tsx',
      'src/renderer/src/components/party/PartySetupModal.tsx',
      'src/renderer/src/components/layout/MiniPlayer.tsx',
      'src/renderer/src/components/library/AlbumGrid.tsx',
      'src/renderer/src/components/library/ArtistView.tsx',
      'src/renderer/src/components/library/PlaylistSyncModal.tsx'
    ]

    for (const relPath of targetFiles) {
      const src = readRepoFile(relPath)
      expect(src, `${relPath} must not contain text-[9px]`).not.toMatch(/text-\[9px\]/)
      expect(src, `${relPath} must not contain text-slate-500`).not.toMatch(
        /(?:^|[\s"'`:])text-slate-500(?:$|[\s"'`])/
      )
      expect(src, `${relPath} must not contain placeholder:text-slate-500`).not.toMatch(
        /placeholder:text-slate-500/
      )
      expect(src, `${relPath} must not contain placeholder:text-slate-600`).not.toMatch(
        /placeholder:text-slate-600/
      )
      expect(src, `${relPath} must not contain text-slate-600`).not.toMatch(
        /(?:^|[\s"'`:])text-slate-600(?:$|[\s"'`])/
      )

      // No sub-11px non-micro-kicker text
      const lines = src.split('\n')
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i]
        if (/text-\[(?:[0-9]|10(?:\.\d+)?)px\]/.test(line)) {
          // Only uppercase text-slate-300 micro-kickers could ever use text-[10px]
          expect(
            line,
            `${relPath}:${i + 1} has sub-11px non-micro-kicker text`
          ).toMatch(/uppercase.*text-slate-300|text-slate-300.*uppercase/)
        }
      }
    }

    // JSDOM label-control association check for PartySetupModal custom binary paths
    usePartyStore.setState({
      setupModalOpen: true,
      session: makePartySession({ active: false })
    })

    await mount(React.createElement(PartySetupModal))

    const expandBtn = Array.from(document.body.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Custom Binary Paths')
    ) as HTMLButtonElement
    expect(expandBtn).toBeDefined()

    await act(async () => {
      expandBtn.click()
    })

    const expectedAssociations = [
      { labelMatch: /spotdl Executable Path/i, id: 'party-setup-spotdl-path' },
      { labelMatch: /yt-dlp Executable Path/i, id: 'party-setup-ytdlp-path' },
      { labelMatch: /ffmpeg Executable Path/i, id: 'party-setup-ffmpeg-path' }
    ]

    for (const item of expectedAssociations) {
      const label = Array.from(document.body.querySelectorAll('label')).find((l) =>
        item.labelMatch.test(l.textContent ?? '')
      ) as HTMLLabelElement | undefined
      expect(label).toBeDefined()
      expect(label?.htmlFor).toBe(item.id)
      const input = document.getElementById(item.id) as HTMLInputElement | null
      expect(input).not.toBeNull()
      expect(input?.tagName).toBe('INPUT')
      expect(label?.control).toBe(input)
    }
  })

  it('2.0-P1-05: defines semantic surface tokens and purges banned hexes and glass-panel/glass-elevated in Phase 1 targets', () => {
    const globalsCss = readRepoFile('src/renderer/src/styles/globals.css')
    for (const token of [
      '--surface-0:',
      '--surface-1:',
      '--surface-2:',
      '--surface-inset:',
      '--surface-0-rgb:',
      '--surface-1-rgb:',
      '--surface-2-rgb:',
      '--surface-inset-rgb:'
    ]) {
      expect(globalsCss).toContain(token)
    }
    expect(globalsCss).toContain('[role="slider"]:focus-visible')
    expect(globalsCss).toContain('textarea:focus-visible')
    expect(globalsCss).toContain('[role="menuitem"]:focus-visible')
    expect(globalsCss).toContain('[role="tab"]:focus-visible')

    const tailwindConfig = readRepoFile('tailwind.config.ts')
    for (const key of [
      'surface0',
      'surface1',
      'surface2',
      'surfaceInset',
      'obsidian',
      'surface',
      'surfaceElevated'
    ]) {
      expect(tailwindConfig).toMatch(new RegExp(`${key}:\\s*['"]rgb\\(var\\(--[\\w-]+\\)\\s*/\\s*<alpha-value>\\)['"]`))
    }

    const phase1SurfaceTargets = [
      'src/renderer/src/components/layout/TitleBar.tsx',
      'src/renderer/src/components/library/FilterBar.tsx',
      'src/renderer/src/components/library/TrackTable.tsx',
      'src/renderer/src/components/library/AlbumGrid.tsx',
      'src/renderer/src/components/library/FolderManager.tsx',
      'src/renderer/src/components/library/TrackInfoModal.tsx',
      'src/renderer/src/components/settings/SettingsView.tsx',
      'src/renderer/src/components/player/DualDeckView.tsx',
      'src/renderer/src/components/player/LyricsPanel.tsx',
      'src/renderer/src/components/party/PartyRecapModal.tsx',
      'src/renderer/src/components/party/PartySetupModal.tsx',
      'src/renderer/src/components/party/PartyModePanel.tsx',
      'src/renderer/src/components/library/PlaylistSyncModal.tsx',
      'src/renderer/src/components/player/PlayerBar.tsx'
    ]

    const bannedHexPattern =
      /#(?:0B0D13|0F1219|0e1220|0d101d|0E1017|0C0E14|11131C|12151E|080b14|0F121A|141824|11131B|090d16)\b/i

    for (const relPath of phase1SurfaceTargets) {
      const src = readRepoFile(relPath)
      expect(src, `${relPath} contains banned hardcoded surface hex`).not.toMatch(bannedHexPattern)
      expect(src, `${relPath} contains glass-panel`).not.toMatch(/\bglass-panel\b/)
      expect(src, `${relPath} contains glass-elevated`).not.toMatch(/\bglass-elevated\b/)
    }
  })

  describe('2.0-P1-06a: Radix Dialog migration & Escape isolation across all 5 modals', () => {
    it('all 5 modals import @radix-ui/react-dialog and stop Escape propagation', () => {
      const modalFiles = [
        'src/renderer/src/components/library/TrackInfoModal.tsx',
        'src/renderer/src/components/library/PlaylistSyncModal.tsx',
        'src/renderer/src/components/party/PartySetupModal.tsx',
        'src/renderer/src/components/party/PartyRecapModal.tsx',
        'src/renderer/src/components/party/PartyModePanel.tsx'
      ]

      for (const relPath of modalFiles) {
        const src = readRepoFile(relPath)
        expect(src, `${relPath} must import @radix-ui/react-dialog`).toMatch(
          /from\s+['"]@radix-ui\/react-dialog['"]/
        )
        expect(src, `${relPath} must stop Escape propagation via onEscapeKeyDown`).toMatch(
          /onEscapeKeyDown=\{\s*\(?e\)?\s*=>\s*\{?[\s\S]*?e\.stopPropagation\(\)/
        )
        expect(src, `${relPath} must not keep manual window Escape listeners`).not.toMatch(
          /window\.addEventListener\(\s*['"]keydown['"]/
        )
      }
    })

    it('renders TrackInfoModal as accessible Radix Dialog and closes on Escape, Close button, and outside click', async () => {
      const track = makeTrack(7)
      useLibraryStore.setState({ editingTrack: track })

      await mount(React.createElement(TrackInfoModal))

      const dialog = document.body.querySelector('[role="dialog"]') as HTMLElement
      expect(dialog).not.toBeNull()
      expect(dialog.getAttribute('aria-modal')).toBe('true')
      expect(dialog.contains(document.activeElement)).toBe(true)
      const labelledBy = dialog.getAttribute('aria-labelledby')
      expect(labelledBy).toBeTruthy()
      expect(document.getElementById(labelledBy!)?.textContent?.trim().length).toBeGreaterThan(0)

      // Close via Escape
      await act(async () => {
        dialog.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
        )
      })
      expect(useLibraryStore.getState().editingTrack).toBeNull()

      // Reopen and close via Close button
      await act(async () => {
        useLibraryStore.getState().openTrackInfo(track)
      })
      const closeBtn = document.body.querySelector(
        '[role="dialog"] button[aria-label="Close Track Info"]'
      ) as HTMLButtonElement
      expect(closeBtn).not.toBeNull()
      await act(async () => {
        closeBtn.click()
      })
      expect(useLibraryStore.getState().editingTrack).toBeNull()

      // Reopen and close via backdrop/overlay click
      await act(async () => {
        useLibraryStore.getState().openTrackInfo(track)
      })
      await act(async () => {
        await new Promise((r) => setTimeout(r, 10))
      })
      const overlay = document.body.querySelector(
        '[data-state="open"].fixed.inset-0'
      ) as HTMLElement | null
      expect(overlay).not.toBeNull()
      await act(async () => {
        overlay!.dispatchEvent(createPointerEvent('pointerdown', { button: 0 }))
        overlay!.dispatchEvent(createPointerEvent('pointerup', { button: 0 }))
        overlay!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }))
        await new Promise((r) => setTimeout(r, 10))
      })
      expect(useLibraryStore.getState().editingTrack).toBeNull()
    })

    it('renders PlaylistSyncModal, PartySetupModal, PartyRecapModal, and EnlargedQrModal as accessible Radix Dialogs closing on Escape/Close', async () => {
      // 1. PlaylistSyncModal
      let syncOpen = true
      const onSyncClose = vi.fn(() => {
        syncOpen = false
      })
      const syncMount = await mount(
        React.createElement(PlaylistSyncModal, {
          source: { type: 'liked' },
          onClose: onSyncClose
        })
      )
      const syncDialog = document.body.querySelector('[role="dialog"]') as HTMLElement
      expect(syncDialog).not.toBeNull()
      expect(syncDialog.getAttribute('aria-modal')).toBe('true')
      expect(syncDialog.contains(document.activeElement)).toBe(true)
      expect(
        document.getElementById(syncDialog.getAttribute('aria-labelledby')!)?.textContent
      ).toContain('Send Playlist to Mobile')
      await act(async () => {
        syncDialog.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
        )
      })
      expect(onSyncClose).toHaveBeenCalledTimes(1)
      expect(syncOpen).toBe(false)
      await syncMount.rerender(
        React.createElement(PlaylistSyncModal, { source: { type: 'liked' }, onClose: onSyncClose })
      )
      const syncCloseBtn = document.body.querySelector(
        '[role="dialog"] button[aria-label="Close Wi-Fi sync modal"]'
      ) as HTMLButtonElement
      expect(syncCloseBtn).not.toBeNull()
      await act(async () => {
        syncCloseBtn.click()
      })
      expect(onSyncClose).toHaveBeenCalledTimes(2)
      await syncMount.unmount()

      // 2. PartySetupModal
      usePartyStore.setState({
        setupModalOpen: true,
        session: makePartySession({ active: false })
      })
      const setupMount = await mount(React.createElement(PartySetupModal))
      const setupDialog = document.body.querySelector('[role="dialog"]') as HTMLElement
      expect(setupDialog).not.toBeNull()
      expect(setupDialog.getAttribute('aria-modal')).toBe('true')
      expect(setupDialog.contains(document.activeElement)).toBe(true)
      expect(
        document.getElementById(setupDialog.getAttribute('aria-labelledby')!)?.textContent
      ).toContain('Optional Request Downloads Setup')
      await act(async () => {
        setupDialog.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
        )
      })
      expect(usePartyStore.getState().setupModalOpen).toBe(false)
      await act(async () => {
        usePartyStore.setState({ setupModalOpen: true })
      })
      const setupCloseBtn = document.body.querySelector(
        '[role="dialog"] button[aria-label="Close setup modal"]'
      ) as HTMLButtonElement
      expect(setupCloseBtn).not.toBeNull()
      await act(async () => {
        setupCloseBtn.click()
      })
      expect(usePartyStore.getState().setupModalOpen).toBe(false)
      await setupMount.unmount()

      // 3. PartyRecapModal
      usePartyStore.setState({
        recapModalOpen: true,
        activeRecap: makePartyRecap()
      })
      const recapMount = await mount(React.createElement(PartyRecapModal))
      const recapDialog = document.body.querySelector('[role="dialog"]') as HTMLElement
      expect(recapDialog).not.toBeNull()
      expect(recapDialog.getAttribute('aria-modal')).toBe('true')
      expect(recapDialog.contains(document.activeElement)).toBe(true)
      expect(
        document.getElementById(recapDialog.getAttribute('aria-labelledby')!)?.textContent
      ).toContain('Party Wrap-Up')
      await act(async () => {
        recapDialog.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
        )
      })
      expect(usePartyStore.getState().recapModalOpen).toBe(false)
      await act(async () => {
        usePartyStore.setState({ recapModalOpen: true })
      })
      const recapCloseBtn = document.body.querySelector(
        '[role="dialog"] button[aria-label="Close party recap"]'
      ) as HTMLButtonElement
      expect(recapCloseBtn).not.toBeNull()
      await act(async () => {
        recapCloseBtn.click()
      })
      expect(usePartyStore.getState().recapModalOpen).toBe(false)
      await recapMount.unmount()

      // 4. EnlargedQrModal
      usePartyStore.setState({
        enlargedQrOpen: true,
        session: makePartySession({ active: true })
      })
      const qrMount = await mount(React.createElement(EnlargedQrModal))
      const qrDialog = document.body.querySelector('[role="dialog"]') as HTMLElement
      expect(qrDialog).not.toBeNull()
      expect(qrDialog.getAttribute('aria-modal')).toBe('true')
      expect(qrDialog.contains(document.activeElement)).toBe(true)
      expect(
        document.getElementById(qrDialog.getAttribute('aria-labelledby')!)?.textContent
      ).toContain('Scan to Join Party')
      await act(async () => {
        qrDialog.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
        )
      })
      expect(usePartyStore.getState().enlargedQrOpen).toBe(false)
      await act(async () => {
        usePartyStore.setState({ enlargedQrOpen: true })
      })
      const qrCloseBtn = document.body.querySelector(
        '[role="dialog"] button[aria-label="Close QR overlay"]'
      ) as HTMLButtonElement
      expect(qrCloseBtn).not.toBeNull()
      await act(async () => {
        qrCloseBtn.click()
      })
      expect(usePartyStore.getState().enlargedQrOpen).toBe(false)
      await qrMount.unmount()
    })

    it('Escape on TrackInfoModal closes only TrackInfoModal without closing NowPlayingOverlay behind it', async () => {
      const track = makeTrack(99)
      usePlayerStore.setState({
        activeTrack: track,
        nowPlayingOpen: true,
        nowPlayingTab: 'visualizer'
      })
      useLibraryStore.setState({
        editingTrack: track
      })

      function Harness() {
        useMediaKeys()
        return React.createElement(
          React.Fragment,
          null,
          React.createElement(NowPlayingOverlay),
          React.createElement(TrackInfoModal)
        )
      }

      await mount(React.createElement(Harness))

      const dialog = document.body.querySelector('[role="dialog"]') as HTMLElement
      expect(dialog).not.toBeNull()
      expect(usePlayerStore.getState().nowPlayingOpen).toBe(true)

      // First Escape closes TrackInfoModal while NowPlayingOverlay stays open
      await act(async () => {
        dialog.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
        )
      })
      expect(useLibraryStore.getState().editingTrack).toBeNull()
      expect(usePlayerStore.getState().nowPlayingOpen).toBe(true)

      // Second Escape (no modal open) closes NowPlayingOverlay via useMediaKeys
      await act(async () => {
        document.body.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
        )
      })
      expect(usePlayerStore.getState().nowPlayingOpen).toBe(false)
    })
  })

  it('2.0-P1-06b: PlayerBar renders non-nested sibling buttons with zero interactive descendants', async () => {
    const track = makeTrack(12, { title: 'Test Song', artist: 'Test Artist' })
    const toggleTrackLike = vi.fn(async () => track)
    const openTrackInfo = vi.fn()
    const setNowPlayingOpen = vi.fn()

    usePlayerStore.setState({
      activeTrack: track,
      setNowPlayingOpen,
      telemetry: {
        ...usePlayerStore.getState().telemetry,
        decks: {
          A: makeDeckTelemetry('A', { track, duration: 200, currentTime: 10 }),
          B: makeDeckTelemetry('B')
        }
      }
    })
    useLibraryStore.setState({
      workspaceMode: 'listen',
      activeView: 'tracks',
      listenDrawerOpen: false,
      listenDrawerTab: 'queue',
      toggleTrackLike,
      openTrackInfo
    })

    const { container } = await mount(React.createElement(PlayerBar))

    const interactiveEls = container.querySelectorAll(
      'button, [role="button"], a[href], input, select, textarea'
    )
    expect(interactiveEls.length).toBeGreaterThan(0)
    for (const el of interactiveEls) {
      expect(
        el.querySelector('button, [role="button"], a[href], input, select, textarea')
      ).toBeNull()
    }

    const nowPlayingBtn = container.querySelector(
      'button[aria-label="Toggle Now Playing panel"]'
    ) as HTMLButtonElement
    const likeBtn = container.querySelector(
      'button[aria-label="Save to Liked Songs"]'
    ) as HTMLButtonElement
    const infoBtn = container.querySelector(
      'button[aria-label="Track Info & Edit Metadata"]'
    ) as HTMLButtonElement

    expect(nowPlayingBtn).not.toBeNull()
    expect(likeBtn).not.toBeNull()
    expect(infoBtn).not.toBeNull()
    expect(nowPlayingBtn.contains(likeBtn)).toBe(false)
    expect(nowPlayingBtn.contains(infoBtn)).toBe(false)

    await act(async () => {
      likeBtn.click()
    })
    expect(toggleTrackLike).toHaveBeenCalledWith(12)
    expect(setNowPlayingOpen).not.toHaveBeenCalled()

    await act(async () => {
      infoBtn.click()
    })
    expect(openTrackInfo).toHaveBeenCalledWith(track)
    expect(setNowPlayingOpen).not.toHaveBeenCalled()

    await act(async () => {
      nowPlayingBtn.click()
    })
    expect(useLibraryStore.getState().listenDrawerOpen).toBe(true)
    expect(useLibraryStore.getState().listenDrawerTab).toBe('now-playing')
    expect(setNowPlayingOpen).not.toHaveBeenCalled()

    await act(async () => {
      nowPlayingBtn.click()
    })
    expect(useLibraryStore.getState().listenDrawerOpen).toBe(false)
  })

  it('2.0-P1-06c: AlbumGrid renders keyboard-accessible sibling Open album and Play buttons without nested buttons', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
      () =>
        ({
          width: 1024,
          height: 800,
          top: 0,
          left: 0,
          right: 1024,
          bottom: 800,
          x: 0,
          y: 0,
          toJSON: () => {}
        }) as DOMRect
    )
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(800)
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(1024)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(800)
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(1024)

    const track = makeTrack(21, {
      album: 'Discovery',
      artist: 'Daft Punk',
      albumArtist: 'Daft Punk'
    })
    const playTrack = vi.fn(async () => {})
    const setSelectedAlbum = vi.fn()

    useLibraryStore.setState({
      tracks: [track],
      selectedAlbum: null,
      setSelectedAlbum
    })
    usePlayerStore.setState({ playTrack })

    const { container } = await mount(React.createElement(AlbumGrid))
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30))
    })

    const openBtn = container.querySelector(
      'button[aria-label="Open album Discovery by Daft Punk"]'
    ) as HTMLButtonElement
    const playBtn = container.querySelector(
      'button[aria-label="Play Discovery"]'
    ) as HTMLButtonElement

    expect(openBtn).not.toBeNull()
    expect(playBtn).not.toBeNull()
    expect(openBtn.contains(playBtn)).toBe(false)
    expect(container.querySelector('[role="button"] button')).toBeNull()

    await act(async () => {
      playBtn.click()
    })
    expect(playTrack).toHaveBeenCalledWith(track, [track])
    expect(setSelectedAlbum).not.toHaveBeenCalled()

    await act(async () => {
      openBtn.click()
    })
    expect(setSelectedAlbum).toHaveBeenCalledWith({
      album: 'Discovery',
      artist: 'Daft Punk'
    })
  })

  it('2.0-P1-06d: DualDeckView adds focus-within:ring-2 focus-within:ring-accent to every opacity-0 range slider wrapper and exposes 8 accessible rotary knobs', async () => {
    const trackA = makeTrack(31, { title: 'Deck A Track' })
    const trackB = makeTrack(32, { title: 'Deck B Track' })

    usePlayerStore.setState({
      telemetry: {
        ...usePlayerStore.getState().telemetry,
        decks: {
          A: makeDeckTelemetry('A', { track: trackA, duration: 200 }),
          B: makeDeckTelemetry('B', { track: trackB, duration: 200 })
        }
      }
    })

    const { container } = await mount(
      React.createElement(DualDeckView, { onOpenPartyTab: vi.fn() })
    )

    const hiddenRanges = Array.from(
      container.querySelectorAll('input[type="range"]')
    ).filter((input) => input.className.includes('opacity-0'))

    // 2 tempo pitch faders + 2 vertical channel volume faders + 1 crossfader = 5
    expect(hiddenRanges.length).toBeGreaterThanOrEqual(5)

    for (const range of hiddenRanges) {
      const parent = range.parentElement
      expect(parent).not.toBeNull()
      expect(parent?.className).toContain('focus-within:ring-2')
      expect(parent?.className).toContain('focus-within:ring-accent')
    }

    const rotaryKnobs = Array.from(
      container.querySelectorAll('[role="slider"][data-rotary-knob="true"]')
    ) as HTMLElement[]
    expect(rotaryKnobs).toHaveLength(8)
    for (const knob of rotaryKnobs) {
      expect(knob.tabIndex).toBe(0)
      expect(knob.className).toContain('focus-visible:ring-2')
      expect(knob.className).toContain('focus-visible:ring-accent')
    }
  })

  it('2.0-P1-06e: MiniPlayer supports keyboard/pointer scrubbing, mute + volume slider, and keeps Deck badge in top row', async () => {
    const track = makeTrack(41, { title: 'Mini Track', duration: 200 })
    const seek = vi.fn()
    const setVolume = vi.fn()
    const toggleMute = vi.fn()

    usePlayerStore.setState({
      activeTrack: track,
      volume: 0.75,
      muted: false,
      audioSettings: { ...DEFAULT_AUDIO_SETTINGS, seekStepSec: 5 },
      seek,
      setVolume,
      toggleMute,
      telemetry: {
        ...usePlayerStore.getState().telemetry,
        activeDeckId: 'A',
        decks: {
          A: makeDeckTelemetry('A', { track, duration: 200, currentTime: 50 }),
          B: makeDeckTelemetry('B')
        }
      }
    })

    const { container } = await mount(React.createElement(MiniPlayer))

    const slider = container.querySelector('[role="slider"][aria-label="Track progress"]') as HTMLElement
    expect(slider).not.toBeNull()
    expect(slider.getAttribute('tabindex')).toBe('0')
    expect(slider.getAttribute('aria-valuemin')).toBe('0')
    expect(slider.getAttribute('aria-valuemax')).toBe('200')
    expect(slider.getAttribute('aria-valuenow')).toBe('50')

    // Keyboard scrubbing
    await act(async () => {
      slider.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })
      )
    })
    expect(seek).toHaveBeenLastCalledWith(55)

    await act(async () => {
      slider.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'ArrowRight',
          shiftKey: true,
          bubbles: true,
          cancelable: true
        })
      )
    })
    expect(seek).toHaveBeenLastCalledWith(65)

    await act(async () => {
      slider.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true })
      )
    })
    expect(seek).toHaveBeenLastCalledWith(45)

    await act(async () => {
      slider.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true })
      )
    })
    expect(seek).toHaveBeenLastCalledWith(0)

    await act(async () => {
      slider.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true })
      )
    })
    expect(seek).toHaveBeenLastCalledWith(200)

    // Pointer drag scrubbing
    vi.spyOn(slider, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 200,
      bottom: 10,
      width: 200,
      height: 10,
      x: 0,
      y: 0,
      toJSON: () => {}
    } as DOMRect)

    await act(async () => {
      slider.dispatchEvent(createPointerEvent('pointerdown', { clientX: 100, pointerId: 1 }))
    })
    expect(seek).toHaveBeenLastCalledWith(100)

    await act(async () => {
      slider.dispatchEvent(createPointerEvent('pointermove', { clientX: 150, pointerId: 1 }))
    })
    expect(seek).toHaveBeenLastCalledWith(150)

    await act(async () => {
      slider.dispatchEvent(createPointerEvent('pointerup', { clientX: 150, pointerId: 1 }))
    })

    // Mute & Volume slider
    const muteBtn = container.querySelector(
      'button[aria-label="Mute"], button[aria-label="Unmute"]'
    ) as HTMLButtonElement
    expect(muteBtn).not.toBeNull()
    await act(async () => {
      muteBtn.click()
    })
    expect(toggleMute).toHaveBeenCalledTimes(1)

    const volumeSlider = container.querySelector(
      'input[type="range"][aria-label="Master volume"]'
    ) as HTMLInputElement
    expect(volumeSlider).not.toBeNull()
    await act(async () => {
      setReactInputValue(volumeSlider, '0.4')
    })
    expect(setVolume).toHaveBeenCalledWith(0.4)

    // Deck badge sits in the top metadata row alongside BPM/Key, NOT in bottom Controls Row
    const deckBadge = Array.from(container.querySelectorAll('span')).find(
      (s) => s.textContent?.trim() === 'Deck A'
    )
    expect(deckBadge).toBeDefined()
    expect(deckBadge?.parentElement?.textContent).toContain('BPM')
    const controlsRow = muteBtn.closest('.no-drag.flex.items-center.justify-between')
    expect(controlsRow).not.toBeNull()
    expect(controlsRow?.textContent).not.toContain('Deck A')
    expect(controlsRow?.className).not.toContain('flex-wrap')
  })

  it('2.0-P1-06f: PartyTvOverlay Lyrics tab progress bar exposes slider ARIA and seeks on ArrowRight/ArrowLeft', async () => {
    const sendTvCommand = vi.fn()
    const api = window.api
    vi.mocked(api.party.getState).mockResolvedValue(makePartySession({ active: true }))
    vi.mocked(api.party.getPlaybackSnapshot).mockResolvedValue({
      nowPlaying: {
        trackId: 55,
        title: 'TV Track',
        artist: 'TV Artist',
        album: 'TV Album',
        duration: 240,
        currentTime: 60,
        isPlaying: false,
        bpm: 126,
        camelotKey: '9A',
        updatedAtMs: Date.now()
      },
      upNext: []
    })
    vi.mocked(api.party.sendTvCommand).mockImplementation(sendTvCommand)

    const { container } = await mount(React.createElement(PartyTvOverlay))

    // Flush async mount effects
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })

    // Switch to Lyrics tab
    const lyricsTabBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Lyrics')
    ) as HTMLButtonElement
    expect(lyricsTabBtn).toBeDefined()
    await act(async () => {
      lyricsTabBtn.click()
    })
    await act(async () => {
      await Promise.resolve()
    })

    const slider = container.querySelector(
      '[role="slider"][aria-label="Seek playback position"]'
    ) as HTMLElement
    expect(slider).not.toBeNull()
    expect(slider.getAttribute('tabindex')).toBe('0')
    expect(slider.getAttribute('aria-valuemin')).toBe('0')
    expect(slider.getAttribute('aria-valuemax')).toBe('240')
    expect(slider.getAttribute('aria-valuenow')).toBe('60')

    await act(async () => {
      slider.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })
      )
    })
    expect(sendTvCommand).toHaveBeenLastCalledWith({ type: 'seek', timeSec: 65 })

    await act(async () => {
      slider.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true })
      )
    })
    expect(sendTvCommand).toHaveBeenLastCalledWith({ type: 'seek', timeSec: 60 })
  })

  it('2.0-P1-06g: LyricsPanel scrollIntoView uses auto when reducedEffects or prefers-reduced-motion is true, and smooth when both are false', async () => {
    const scrollSpy = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(() => {})
    const track = makeTrack(77, { title: 'Lyric Track' })
    const lyricsRecord: TrackLyricsRecord = {
      trackId: 77,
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

    // Case 1: reducedEffects=false and prefers-reduced-motion=false => 'smooth'
    usePlayerStore.setState({
      activeTrack: track,
      appearanceSettings: { ...DEFAULT_APPEARANCE_SETTINGS, reducedEffects: false },
      telemetry: {
        ...usePlayerStore.getState().telemetry,
        activeDeckId: 'A',
        decks: {
          A: makeDeckTelemetry('A', { track, duration: 200, currentTime: 6 }),
          B: makeDeckTelemetry('B')
        }
      }
    })

    const m1 = await mount(React.createElement(LyricsPanel))
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(scrollSpy).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' })
    await m1.unmount()

    // Case 2: reducedEffects=true => 'auto'
    scrollSpy.mockClear()
    usePlayerStore.setState({
      appearanceSettings: { ...DEFAULT_APPEARANCE_SETTINGS, reducedEffects: true }
    })
    const m2 = await mount(React.createElement(LyricsPanel))
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(scrollSpy).toHaveBeenCalledWith({ behavior: 'auto', block: 'center' })
    await m2.unmount()

    // Case 3: reducedEffects=false + prefers-reduced-motion: reduce => 'auto'
    scrollSpy.mockClear()
    vi.mocked(window.matchMedia).mockImplementation((query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)',
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn()
    }))
    usePlayerStore.setState({
      appearanceSettings: { ...DEFAULT_APPEARANCE_SETTINGS, reducedEffects: false }
    })
    await mount(React.createElement(LyricsPanel))
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(scrollSpy).toHaveBeenCalledWith({ behavior: 'auto', block: 'center' })
  })
})
