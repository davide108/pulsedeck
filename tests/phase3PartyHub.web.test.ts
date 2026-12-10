// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import React, { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PartyHubView } from '@/components/party/PartyHubView'
import { PartyModePanel } from '@/components/party/PartyModePanel'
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
  type AutoDjQueueItem,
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
    duration: 240,
    artworkPath: null,
    bpm: 124,
    bpmSource: 'analyzed',
    musicalKey: 'Am',
    camelotKey: '8A',
    keySource: 'analyzed',
    replaygainDb: -2.0,
    energy: 0.72,
    waveformPeaks: [0.2, 0.5, 0.85, 0.4, 0.7],
    introCueSec: 8,
    outroCueSec: 210,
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

function makeQueueItem(track: TrackRecord): AutoDjQueueItem {
  return {
    track,
    locked: false,
    score: 0.92,
    bpmScore: 0.95,
    harmonicScore: 0.9,
    flowScore: 0.9,
    matchReason: 'Harmonic match',
    tempoRelation: 'exact',
    harmonicRelation: '8A → 9A'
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
    port: 8787,
    primaryUrl: 'http://192.168.1.42:8787',
    allUrls: ['http://192.168.1.42:8787'],
    qrSvgDataUrl: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg"></svg>',
    pin: '4829',
    connectedGuests: 18,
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
    guestId: `guest-${id}`,
    guestName: 'alex',
    source: 'local',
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
    voteGuestIds: [`guest-${id}`],
    voteCount: 1,
    enqueuedInRenderer: false,
    ...overrides
  }
}

function makePartyRecap(overrides: Partial<PartySessionRecap> = {}): PartySessionRecap {
  return {
    sessionId: 'session-prev',
    startedAt: 1_700_000_000_000,
    endedAt: 1_700_003_600_000,
    durationSec: 3600,
    totalGuests: 10,
    totalRequests: 16,
    acceptedRequests: 12,
    downloadedRequests: 2,
    totalVotesCast: 42,
    topArtist: { artist: 'Kiasmos', requestCount: 4 },
    mostUpvotedTrack: {
      trackId: 1,
      title: 'Midnight Horizon',
      artist: 'Kiasmos',
      votes: 11,
      requestedBy: 'maya'
    },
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
      regeneratePin: vi.fn(async () => makePartySession({ pin: '9134' })),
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

  usePartyStore.setState({
    session: null,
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
                width: 800,
                height: 450,
                top: 0,
                left: 0,
                bottom: 450,
                right: 800,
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

describe('Phase 3 Milestone M4 — 2-Column Party Hub (2.0-P3-04)', () => {
  it('Static Compliance: enforces Layered Studio Slate tokens, WCAG contrast, and zero EnlargedQrModal mounts', () => {
    const targetFiles = [
      'src/renderer/src/components/party/PartyHubView.tsx',
      'src/renderer/src/components/party/PartyModePanel.tsx',
      'src/renderer/src/components/party/PartyTvOverlay.tsx'
    ]

    const bannedHexPattern =
      /#(?:0B0D13|0F1219|0e1220|0d101d|0E1017|0C0E14|11131C|12151E|080b14|0F121A|141824|11131B|090d16|090A0F|06070c)\b/i

    for (const relPath of targetFiles) {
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
      expect(src, `${relPath} contains placeholder:text-slate-500`).not.toMatch(
        /placeholder:text-slate-500/
      )
      expect(src, `${relPath} contains placeholder:text-slate-600`).not.toMatch(
        /placeholder:text-slate-600/
      )
    }

    const partyHubSrc = readRepoFile('src/renderer/src/components/party/PartyHubView.tsx')
    const partyPanelSrc = readRepoFile('src/renderer/src/components/party/PartyModePanel.tsx')

    expect(partyHubSrc).not.toMatch(/<EnlargedQrModal\b/)
    expect(partyPanelSrc).not.toMatch(/<EnlargedQrModal\b/)
    expect(partyPanelSrc).toMatch(/export\s+function\s+EnlargedQrModal\s*\(/)
  })

  it('renders 2-column PartyHubView with session header, role="switch" toggles, Tools Setup, and Clean Downloads', async () => {
    const requestStartParty = vi.fn(async () => {})
    const stopParty = vi.fn(async () => {})
    const updatePartySettings = vi.fn(async () => {})
    const cleanDownloads = vi.fn(async () => {})

    usePartyStore.setState({
      session: makePartySession({ active: false, connectedGuests: 0 }),
      requestStartParty,
      stopParty,
      updatePartySettings,
      cleanDownloads
    })

    const { container, rerender } = await mount(React.createElement(PartyHubView))

    const rootGrid = container.querySelector('[data-testid="party-hub-view"]') as HTMLElement
    expect(rootGrid).not.toBeNull()
    expect(rootGrid.className).toContain('lg:grid-cols-[minmax(380px,460px)_1fr]')
    expect(container.textContent).toContain('STANDBY')
    expect(container.textContent).toContain('0 Guests Connected')

    const startBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Start Party Mode')
    ) as HTMLButtonElement
    expect(startBtn).toBeDefined()
    await act(async () => {
      startBtn.click()
    })
    expect(requestStartParty).toHaveBeenCalledTimes(1)

    // Switch to active session with downloads
    await act(async () => {
      usePartyStore.setState({
        session: makePartySession({
          active: true,
          connectedGuests: 18,
          downloadedFilesCount: 3,
          settings: {
            ...DEFAULT_PARTY_SETTINGS,
            requirePin: true,
            autoApprove: false,
            autoCleanDownloads: true
          }
        })
      })
    })
    await rerender(React.createElement(PartyHubView))

    expect(container.textContent).toContain('LAN Crowd DJ · LIVE')
    expect(container.textContent).toContain('18 Guests Connected')

    const switches = Array.from(container.querySelectorAll('[role="switch"]')) as HTMLButtonElement[]
    const pinSwitch = switches.find((s) => s.textContent?.includes('PIN Required'))!
    const autoApproveSwitch = switches.find((s) => s.textContent?.includes('Auto-Approve'))!
    const autoCleanSwitch = switches.find((s) => s.textContent?.includes('Auto-Clean'))!

    expect(pinSwitch.getAttribute('aria-checked')).toBe('true')
    expect(autoApproveSwitch.getAttribute('aria-checked')).toBe('false')
    expect(autoCleanSwitch.getAttribute('aria-checked')).toBe('true')

    await act(async () => {
      autoApproveSwitch.click()
    })
    expect(updatePartySettings).toHaveBeenCalledWith({ autoApprove: true })

    await act(async () => {
      pinSwitch.click()
    })
    expect(updatePartySettings).toHaveBeenCalledWith({ requirePin: false })

    // Tools Setup trigger opens setupModalOpen
    const toolsBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Tools Setup')
    ) as HTMLButtonElement
    await act(async () => {
      toolsBtn.click()
    })
    expect(usePartyStore.getState().setupModalOpen).toBe(true)

    // Clean Downloads trigger
    const cleanBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Clean Downloads')
    ) as HTMLButtonElement
    expect(cleanBtn).toBeDefined()
    await act(async () => {
      cleanBtn.click()
    })
    expect(cleanDownloads).toHaveBeenCalledTimes(1)

    // Stop Party trigger
    const stopBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Stop Party')
    ) as HTMLButtonElement
    await act(async () => {
      stopBtn.click()
    })
    expect(stopParty).toHaveBeenCalledTimes(1)
  })

  it('QR / PIN Join Card opens root EnlargedQrModal via store without mounting local modal, regenerates PIN, copies URL, and toggles TV window', async () => {
    const regeneratePin = vi.fn(async () => {})
    const setTvModeOpen = vi.fn()
    const setEnlargedQrOpen = vi.fn()

    usePartyStore.setState({
      session: makePartySession({
        active: true,
        pin: '4829',
        primaryUrl: 'http://192.168.1.42:8787'
      }),
      tvModeOpen: false,
      regeneratePin,
      setTvModeOpen,
      setEnlargedQrOpen
    })

    const { container, rerender } = await mount(React.createElement(PartyHubView))

    // Clicking QR button calls setEnlargedQrOpen(true) and mounts zero local dialogs
    const qrBtn = container.querySelector(
      'button[aria-label="Enlarge Party Mode QR code"]'
    ) as HTMLButtonElement
    expect(qrBtn).not.toBeNull()
    await act(async () => {
      qrBtn.click()
    })
    expect(setEnlargedQrOpen).toHaveBeenCalledWith(true)
    expect(document.body.querySelectorAll('[role="dialog"]')).toHaveLength(0)

    // PIN & New PIN
    expect(container.textContent).toContain('4829')
    const newPinBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('New PIN')
    ) as HTMLButtonElement
    await act(async () => {
      newPinBtn.click()
    })
    expect(regeneratePin).toHaveBeenCalledTimes(1)

    // LAN URL & Copy
    expect(container.textContent).toContain('http://192.168.1.42:8787')
    const copyBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Copy'
    ) as HTMLButtonElement
    await act(async () => {
      copyBtn.click()
    })
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('http://192.168.1.42:8787')

    // Open Party TV Window -> Focus Party TV Window + Close
    const openTvBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Open Party TV Window')
    ) as HTMLButtonElement
    await act(async () => {
      openTvBtn.click()
    })
    expect(setTvModeOpen).toHaveBeenCalledWith(true)

    await act(async () => {
      usePartyStore.setState({ tvModeOpen: true })
    })
    await rerender(React.createElement(PartyHubView))
    expect(container.textContent).toContain('Focus Party TV Window')
    const closeTvBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Close'
    ) as HTMLButtonElement
    expect(closeTvBtn).toBeDefined()
    await act(async () => {
      closeTvBtn.click()
    })
    expect(setTvModeOpen).toHaveBeenCalledWith(false)
  })

  it('PartyModePanel mode="inbox-only" hides session header and renders decluttered request rows with Accept/Dismiss & tabs', async () => {
    const moderateRequest = vi.fn(async () => {})
    const clearRequests = vi.fn(async () => {})

    usePartyStore.setState({
      session: makePartySession({
        active: true,
        requests: [
          makePartyRequest('r1', 'pending', {
            title: 'Afterglow',
            artist: 'RÜFÜS DU SOL',
            guestName: 'alex',
            source: 'local',
            voteCount: 9
          }),
          makePartyRequest('r2', 'pending', {
            title: 'Innerbloom (Edit)',
            artist: 'Lane 8',
            guestName: 'maya',
            source: 'spotify-url',
            voteCount: 7
          }),
          makePartyRequest('r3', 'played', {
            title: 'Opus',
            artist: 'Eric Prydz',
            guestName: 'sam',
            source: 'local',
            voteCount: 3
          }),
          makePartyRequest('r4', 'bookmarked', {
            title: 'Breathe',
            artist: 'CamelPhat',
            guestName: 'jordan',
            source: 'missing-search',
            voteCount: 5
          })
        ]
      }),
      moderateRequest,
      clearRequests
    })

    const { container } = await mount(
      React.createElement(PartyModePanel, { mode: 'inbox-only' })
    )

    // Session header must not render in inbox-only mode
    expect(container.textContent).not.toContain('Stop Party')
    expect(container.textContent).not.toContain('Session Options')

    // Pending rows show @guest, votes, source pill, and inline Accept/Dismiss
    expect(container.textContent).toContain('Afterglow — RÜFÜS DU SOL')
    expect(container.textContent).toContain('@alex')
    expect(container.textContent).toContain('▲ 9')
    expect(container.textContent).toContain('Library')
    expect(container.textContent).toContain('Spotify')

    const acceptButtons = Array.from(container.querySelectorAll('button')).filter(
      (b) => b.textContent?.trim() === 'Accept'
    ) as HTMLButtonElement[]
    const dismissButtons = Array.from(container.querySelectorAll('button')).filter(
      (b) => b.textContent?.trim() === 'Dismiss'
    ) as HTMLButtonElement[]
    expect(acceptButtons).toHaveLength(2)
    expect(dismissButtons).toHaveLength(2)

    await act(async () => {
      acceptButtons[0].click()
    })
    expect(moderateRequest).toHaveBeenCalledWith('r1', 'approve')

    await act(async () => {
      dismissButtons[1].click()
    })
    expect(moderateRequest).toHaveBeenCalledWith('r2', 'dismiss')

    // Tabs & Clear Resolved / Clear Bookmarks
    const historyTab = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.trim().startsWith('Queued / History')
    ) as HTMLButtonElement
    await act(async () => {
      historyTab.click()
    })
    expect(container.textContent).toContain('Opus')

    const clearResolvedBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Clear Resolved'
    ) as HTMLButtonElement
    expect(clearResolvedBtn.disabled).toBe(false)
    await act(async () => {
      clearResolvedBtn.click()
    })
    expect(clearRequests).toHaveBeenCalledWith('resolved')

    const bookmarksTab = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.trim().startsWith('Bookmarks')
    ) as HTMLButtonElement
    await act(async () => {
      bookmarksTab.click()
    })
    expect(container.textContent).toContain('Breathe')

    const clearBookmarksBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Clear Bookmarks'
    ) as HTMLButtonElement
    expect(clearBookmarksBtn.disabled).toBe(false)
    await act(async () => {
      clearBookmarksBtn.click()
    })
    expect(clearRequests).toHaveBeenCalledWith('bookmarks')
  })

  it('renders 16:9 Party TV Preview with Now Playing & Karaoke Lyrics tab switching, synced lyric highlight, Up Next top 3, stats strip, and Export Party Recap', async () => {
    const activeTrack = makeTrack(101, {
      title: 'Midnight Horizon',
      artist: 'Kiasmos',
      bpm: 124,
      camelotKey: '8A',
      duration: 312
    })
    const q1 = makeTrack(102, { title: 'Innerbloom', artist: 'Lane 8' })
    const q2 = makeTrack(103, { title: 'Breathe', artist: 'CamelPhat' })
    const q3 = makeTrack(104, { title: 'Afterglow', artist: 'RÜFÜS DU SOL' })
    const q4 = makeTrack(105, { title: 'Should Not Appear', artist: 'Hidden' })

    vi.mocked(window.api.lyrics.getForTrack).mockResolvedValue({
      trackId: 101,
      syncedLyrics:
        '[00:10.00] Watching the shadows wash away\n[00:20.00] Dancing through the neon rain...\n[00:35.00] Lost in the rhythm once again',
      plainLyrics: null,
      source: 'lrclib',
      providerTrackName: null,
      providerArtistName: null,
      isInstrumental: false,
      offsetMs: 0,
      updatedAt: Date.now()
    })

    usePlayerStore.setState({
      activeTrack,
      isPlaying: true,
      autoDjQueue: [
        makeQueueItem(q1),
        makeQueueItem(q2),
        makeQueueItem(q3),
        makeQueueItem(q4)
      ],
      telemetry: {
        ...usePlayerStore.getState().telemetry,
        activeDeckId: 'A',
        decks: {
          A: makeDeckTelemetry('A', {
            track: activeTrack,
            status: 'playing',
            currentTime: 22,
            duration: 312
          }),
          B: makeDeckTelemetry('B')
        }
      }
    })

    usePartyStore.setState({
      session: makePartySession({
        active: true,
        connectedGuests: 18,
        requesterByTrackId: { 101: 'maya' },
        votesByTrackId: { 101: 11, 102: 7 },
        requests: [
          makePartyRequest('1', 'played', { trackId: 101, voteCount: 11 }),
          makePartyRequest('2', 'queued', { trackId: 102, voteCount: 7 }),
          makePartyRequest('3', 'pending', { trackId: null, voteCount: 4 })
        ]
      }),
      sessionStartedAt: Date.now() - 600_000
    })

    const { container } = await mount(React.createElement(PartyHubView))

    // 16:9 stage + top row + Up Next top 3
    const stage = container.querySelector('#party-tv-preview-stage') as HTMLElement
    expect(stage).not.toBeNull()
    expect(stage.className).toContain('aspect-video')
    expect(stage.textContent).toContain('Midnight Horizon — Kiasmos')
    expect(stage.textContent).toContain('@maya')
    expect(stage.textContent).toContain('▲ 11')
    expect(stage.textContent).toContain('Innerbloom — Lane 8')
    expect(stage.textContent).toContain('Breathe — CamelPhat')
    expect(stage.textContent).toContain('Afterglow — RÜFÜS DU SOL')
    expect(stage.textContent).not.toContain('Should Not Appear')

    // Now Playing tab active initially
    const nowPlayingTab = container.querySelector(
      '#party-tv-preview-tab-now-playing'
    ) as HTMLButtonElement
    const lyricsTab = container.querySelector(
      '#party-tv-preview-tab-lyrics'
    ) as HTMLButtonElement
    expect(nowPlayingTab.getAttribute('aria-selected')).toBe('true')
    expect(lyricsTab.getAttribute('aria-selected')).toBe('false')
    expect(container.querySelector('[data-testid="party-tv-now-playing"]')).not.toBeNull()
    expect(stage.textContent).toContain('124 BPM')
    expect(stage.textContent).toContain('8A')

    // Switch to Karaoke Lyrics tab -> fetches lyrics offline and highlights active line in white
    await act(async () => {
      lyricsTab.click()
    })
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(nowPlayingTab.getAttribute('aria-selected')).toBe('false')
    expect(lyricsTab.getAttribute('aria-selected')).toBe('true')
    expect(window.api.lyrics.getForTrack).toHaveBeenCalledWith(101, {
      allowOnline: false
    })

    const prevLine = container.querySelector('[data-lyric-role="previous"]') as HTMLElement
    const activeLine = container.querySelector('[data-lyric-role="active"]') as HTMLElement
    const nextLine = container.querySelector('[data-lyric-role="next"]') as HTMLElement
    expect(prevLine.textContent).toBe('Watching the shadows wash away')
    expect(prevLine.className).toContain('text-slate-400')
    expect(activeLine.textContent).toBe('Dancing through the neon rain...')
    expect(activeLine.className).toContain('text-white')
    expect(nextLine.textContent).toBe('Lost in the rhythm once again')
    expect(nextLine.className).toContain('text-slate-400')

    // Real-time stats strip via computePartyLiveStats (18 Guests | 3 Requests | 1 Played | 22 Votes)
    const statsStrip = container.querySelector('[data-testid="party-live-stats"]') as HTMLElement
    expect(statsStrip.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      '18 Guests | 3 Requests | 1 Played | 22 Votes'
    )

    // Export Party Recap opens PartyRecapModal without stopping the active session
    const exportBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Export Party Recap')
    ) as HTMLButtonElement
    await act(async () => {
      exportBtn.click()
    })

    const partyState = usePartyStore.getState()
    expect(partyState.recapModalOpen).toBe(true)
    expect(partyState.activeRecap).not.toBeNull()
    expect(partyState.activeRecap?.totalGuests).toBe(18)
    expect(partyState.activeRecap?.totalRequests).toBe(3)
    expect(partyState.activeRecap?.totalVotesCast).toBe(22)
    expect(partyState.session?.active).toBe(true)
  })

  it('handles plain lyrics and instrumental fallbacks in Karaoke Lyrics preview and inactive lastRecap stats', async () => {
    const track = makeTrack(201, { title: 'Ambient Pulse', artist: 'Jon Hopkins' })
    vi.mocked(window.api.lyrics.getForTrack).mockResolvedValueOnce({
      trackId: 201,
      syncedLyrics: null,
      plainLyrics: 'Line one\nLine two',
      source: 'embedded',
      providerTrackName: null,
      providerArtistName: null,
      isInstrumental: false,
      offsetMs: 0,
      updatedAt: Date.now()
    })

    usePlayerStore.setState({
      activeTrack: track,
      telemetry: {
        ...usePlayerStore.getState().telemetry,
        activeDeckId: 'A',
        decks: {
          A: makeDeckTelemetry('A', { track, currentTime: 10, duration: 200 }),
          B: makeDeckTelemetry('B')
        }
      }
    })

    usePartyStore.setState({
      session: makePartySession({
        active: false,
        connectedGuests: 0,
        lastRecap: makePartyRecap()
      })
    })

    const { container } = await mount(React.createElement(PartyHubView))

    // Stats fall back to lastRecap when inactive
    const statsStrip = container.querySelector('[data-testid="party-live-stats"]') as HTMLElement
    expect(statsStrip.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      '10 Guests | 16 Requests | 12 Played | 42 Votes'
    )

    const lyricsTab = container.querySelector(
      '#party-tv-preview-tab-lyrics'
    ) as HTMLButtonElement
    await act(async () => {
      lyricsTab.click()
    })
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(container.querySelector('[data-testid="party-tv-plain-lyrics"]')).not.toBeNull()
    expect(container.textContent).toContain('Line one')
  })
})
