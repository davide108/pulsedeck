import { create } from 'zustand'
import { AnalysisManager, type AnalysisProgress } from '@/audio/AnalysisManager'
import {
  DualDeckEngine,
  isAudioSinkIdSupported,
  type EngineTelemetrySnapshot
} from '@/audio/DualDeckEngine'
import { TransitionScheduler } from '@/audio/TransitionScheduler'
import { useLibraryStore } from '@/store/useLibraryStore'
import {
  DEFAULT_APPEARANCE_SETTINGS,
  DEFAULT_APP_SETTINGS,
  DEFAULT_AUDIO_SETTINGS,
  DEFAULT_AUTO_DJ_CONFIG,
  DEFAULT_HOT_CUE_COLORS,
  DEFAULT_LIBRARY_SETTINGS,
  type AppearanceSettings,
  type AudioSettings,
  type AutoDjConfig,
  type AutoDjQueueItem,
  type DeckEqState,
  type DeckId,
  type DeckTelemetry,
  type HotCueIndex,
  type LibrarySettings,
  type LoopBeats,
  type RepeatMode,
  type TrackHotCue,
  type TrackRecord,
  type UpdateState
} from '@shared/types'

export type NowPlayingTab = 'visualizer' | 'lyrics'

export interface AudioOutputDeviceInfo {
  deviceId: string
  label: string
  groupId: string
}

export interface ToastMessage {
  id: string
  type: 'error' | 'info'
  title: string
  message: string
  action?: 'open-settings'
  durationMs?: number
}

export function computeAlignedBeatgridOffset(currentTimeSec: number, bpm: number | null): number {
  const safeTime = Number.isFinite(currentTimeSec) ? Math.max(0, currentTimeSec) : 0
  const beatSec = bpm !== null && Number.isFinite(bpm) && bpm > 0 ? 60 / bpm : 0.5
  const rawPhase = ((safeTime % beatSec) + beatSec) % beatSec
  const rounded = Number(rawPhase.toFixed(4))
  return rounded >= beatSec ? 0 : rounded
}

export function computeNudgedBeatgridOffset(
  currentOffsetSec: number | null,
  deltaSec: number,
  bpm: number | null
): number {
  const base = currentOffsetSec !== null && Number.isFinite(currentOffsetSec) ? currentOffsetSec : 0
  const safeDelta = Number.isFinite(deltaSec) ? deltaSec : 0
  const raw = base + safeDelta
  if (bpm !== null && Number.isFinite(bpm) && bpm > 0) {
    const beatSec = 60 / bpm
    const wrapped = ((raw % beatSec) + beatSec) % beatSec
    const rounded = Number(wrapped.toFixed(4))
    return rounded >= beatSec ? 0 : rounded
  }
  return Number(raw.toFixed(4))
}

const EMPTY_TELEMETRY: EngineTelemetrySnapshot = {
  activeDeckId: 'A',
  crossfader: 0,
  decks: {
    A: {
      deckId: 'A',
      track: null,
      status: 'idle',
      currentTime: 0,
      duration: 0,
      playbackRate: 1,
      crossfadeGain: 1,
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
      pflEnabled: false
    },
    B: {
      deckId: 'B',
      track: null,
      status: 'idle',
      currentTime: 0,
      duration: 0,
      playbackRate: 1,
      crossfadeGain: 0,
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
      pflEnabled: false
    }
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
}

const EMPTY_ANALYSIS: AnalysisProgress = {
  running: false,
  completed: 0,
  total: 0,
  failed: 0,
  currentTrackId: null,
  currentTitle: null
}

let engine: DualDeckEngine | null = null
let scheduler: TransitionScheduler | null = null
let analysisManager: AnalysisManager | null = null
let rafId: number | null = null
let volumePersistTimer: ReturnType<typeof setTimeout> | null = null
let cueVolumePersistTimer: ReturnType<typeof setTimeout> | null = null
let lastTelemetryCommitMs = 0
let wasTelemetryHidden = false

const MAX_WAVEFORM_PEAKS_CACHE = 24
const waveformPeaksCache = new Map<number, number[]>()
const waveformPeaksInFlight = new Map<number, Promise<number[] | null>>()

function areWaveformPeaksEqual(a: number[], b: number[]): boolean {
  if (a === b) return true
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false
  }
  return true
}

function getCachedWaveformPeaks(trackId: number): number[] | undefined {
  const hit = waveformPeaksCache.get(trackId)
  if (hit !== undefined) {
    waveformPeaksCache.delete(trackId)
    waveformPeaksCache.set(trackId, hit)
  }
  return hit
}

function setCachedWaveformPeaks(trackId: number, peaks: number[]): number[] {
  const existing = waveformPeaksCache.get(trackId)
  if (existing !== undefined) {
    waveformPeaksCache.delete(trackId)
    const canonical = areWaveformPeaksEqual(existing, peaks) ? existing : peaks
    waveformPeaksCache.set(trackId, canonical)
    return canonical
  }
  if (waveformPeaksCache.size >= MAX_WAVEFORM_PEAKS_CACHE) {
    const oldestKey = waveformPeaksCache.keys().next().value
    if (oldestKey !== undefined) {
      waveformPeaksCache.delete(oldestKey)
    }
  }
  waveformPeaksCache.set(trackId, peaks)
  return peaks
}

function areHotCuesEqual(a: TrackHotCue[] | undefined, b: TrackHotCue[] | undefined): boolean {
  const listA = a ?? []
  const listB = b ?? []
  if (listA === listB) return true
  if (listA.length !== listB.length) return false
  for (let i = 0; i < listA.length; i++) {
    const ca = listA[i]
    const cb = listB[i]
    if (
      ca.slot !== cb.slot ||
      ca.timeSec !== cb.timeSec ||
      (ca.label ?? null) !== (cb.label ?? null) ||
      (ca.color ?? null) !== (cb.color ?? null)
    ) {
      return false
    }
  }
  return true
}

function isSameTrackSnapshot(a: TrackRecord | null, b: TrackRecord | null): boolean {
  if (a === b) return true
  if (!a || !b) return false
  return (
    a.id === b.id &&
    a.title === b.title &&
    a.artist === b.artist &&
    a.album === b.album &&
    a.albumArtist === b.albumArtist &&
    a.genre === b.genre &&
    a.year === b.year &&
    a.trackNumber === b.trackNumber &&
    a.duration === b.duration &&
    a.artworkPath === b.artworkPath &&
    a.bpm === b.bpm &&
    a.bpmSource === b.bpmSource &&
    a.musicalKey === b.musicalKey &&
    a.camelotKey === b.camelotKey &&
    a.keySource === b.keySource &&
    a.replaygainDb === b.replaygainDb &&
    a.energy === b.energy &&
    a.waveformPeaks === b.waveformPeaks &&
    a.introCueSec === b.introCueSec &&
    a.outroCueSec === b.outroCueSec &&
    (a.beatgridOffsetSec ?? null) === (b.beatgridOffsetSec ?? null) &&
    areHotCuesEqual(a.hotCues, b.hotCues) &&
    a.analysisStatus === b.analysisStatus &&
    a.isMissing === b.isMissing &&
    a.playCount === b.playCount &&
    a.lastPlayedAt === b.lastPlayedAt &&
    (a.metadataEditedAt ?? null) === (b.metadataEditedAt ?? null) &&
    Boolean(a.isLiked) === Boolean(b.isLiked) &&
    (a.likedAt ?? null) === (b.likedAt ?? null)
  )
}

interface PlayerState {
  activeTrack: TrackRecord | null
  activeSource: 'manual' | 'autodj'
  isPlaying: boolean
  telemetry: EngineTelemetrySnapshot
  autoDjQueue: AutoDjQueueItem[]
  autoDjConfig: AutoDjConfig
  analysisProgress: AnalysisProgress
  volume: number
  muted: boolean
  shuffle: boolean
  repeatMode: RepeatMode
  audioSettings: AudioSettings
  appearanceSettings: AppearanceSettings
  librarySettings: LibrarySettings
  sidebarCollapsed: boolean
  autoCheckUpdates: boolean
  updateState: UpdateState | null
  isMaximized: boolean
  isMiniPlayer: boolean
  nowPlayingOpen: boolean
  nowPlayingTab: NowPlayingTab
  toasts: ToastMessage[]
  libraryTracks: TrackRecord[]
  availableAudioOutputs: AudioOutputDeviceInfo[]
  isSinkIdSupported: boolean
  pflNotice: string | null

  init: () => Promise<() => void>
  syncLibraryTracks: (tracks: TrackRecord[]) => void
  refreshActiveTrack: (track: TrackRecord) => void
  scheduleAnalysisCheck: (delayMs?: number) => void

  playTrack: (track: TrackRecord, contextTracks?: TrackRecord[]) => Promise<void>
  crossfadeToTrack: (track: TrackRecord, contextTracks?: TrackRecord[]) => Promise<void>
  togglePlayPause: () => Promise<void>
  pausePlayback: () => Promise<void>
  stopPlayback: () => Promise<void>
  skipNext: () => Promise<void>
  previousTrack: () => Promise<void>
  seek: (positionSec: number) => void
  triggerManualCrossfade: () => Promise<void>

  setVolume: (volume: number) => void
  toggleMute: () => void
  setShuffle: (enabled: boolean) => void
  toggleShuffle: () => void
  setRepeatMode: (mode: RepeatMode) => void
  cycleRepeatMode: () => void
  toggleAutoDj: () => void
  updateAutoDjConfig: (partial: Partial<AutoDjConfig>) => void
  updateAudioSettings: (partial: Partial<AudioSettings>) => void
  updateAppearanceSettings: (partial: Partial<AppearanceSettings>) => void
  updateLibrarySettings: (partial: Partial<LibrarySettings>) => void
  pauseAnalysis: () => void
  resumeAnalysis: () => void
  resetAllDeckEq: () => void
  resetAllSettings: () => Promise<void>
  toggleQueueLock: (index: number) => void
  reorderQueue: (fromIndex: number, toIndex: number) => void
  removeFromQueue: (index: number) => void
  rerollQueue: () => void
  addTrackToAutoDjQueue: (track: TrackRecord) => void
  reorderPartyQueueByVotes: (votesByTrackId: Record<number, number>) => void
  setDeckEq: (deckId: DeckId, band: keyof DeckEqState, gainDb: number) => void
  loadTrackToDeck: (
    deckId: DeckId,
    track: TrackRecord,
    options?: { autoplay?: boolean }
  ) => Promise<void>
  unloadDeck: (deckId: DeckId) => void
  toggleDeckPlayPause: (deckId: DeckId) => Promise<void>
  seekDeck: (deckId: DeckId, timeSec: number) => void
  startDeckScratch: (deckId: DeckId) => void
  scratchDeck: (deckId: DeckId, deltaSec: number, velocityRatio?: number) => void
  endDeckScratch: (deckId: DeckId) => void
  setDeckPlaybackRate: (deckId: DeckId, rate: number) => void
  nudgeDeckPlaybackRate: (deckId: DeckId, delta: number) => void
  syncDeckBpm: (deckId: DeckId) => void
  launchSetlistInDjBooth: (
    tracks: TrackRecord[],
    options?: { playlistId?: number | null }
  ) => Promise<void>
  setDeckCuePoint: (deckId: DeckId, sec?: number) => void
  jumpToDeckCue: (deckId: DeckId) => void
  setDeckHotCue: (
    deckId: DeckId,
    slot: HotCueIndex,
    options?: { timeSec?: number; label?: string | null; color?: string | null }
  ) => Promise<TrackRecord | null>
  jumpDeckHotCue: (deckId: DeckId, slot: HotCueIndex) => Promise<void>
  clearDeckHotCue: (deckId: DeckId, slot: HotCueIndex) => Promise<TrackRecord | null>
  setDeckBeatgridOffset: (
    deckId: DeckId,
    offsetSec: number | null
  ) => Promise<TrackRecord | null>
  nudgeDeckBeatgrid: (deckId: DeckId, deltaSec: number) => Promise<TrackRecord | null>
  setBeatgridToCurrentTime: (deckId: DeckId) => Promise<TrackRecord | null>
  setDeckPfl: (deckId: DeckId, enabled: boolean) => void
  setOutputDevice: (deviceId: string) => Promise<boolean>
  setCueOutputDevice: (deviceId: string) => Promise<boolean>
  setCueVolume: (volume: number) => void
  refreshAudioOutputs: () => Promise<AudioOutputDeviceInfo[]>
  toggleDeckLoop: (deckId: DeckId, beats?: LoopBeats) => void
  setDeckLoopBeats: (deckId: DeckId, beats: LoopBeats) => void
  setDeckChannelGain: (deckId: DeckId, gain: number) => void
  setDeckFilter: (deckId: DeckId, value: number) => void
  toggleDeckEqKill: (deckId: DeckId, band: keyof DeckEqState) => void
  resetDeckEq: (deckId: DeckId) => void
  setCrossfader: (position: number, options?: { commit?: boolean }) => void

  setSidebarCollapsed: (collapsed: boolean) => void
  setAutoCheckUpdates: (enabled: boolean) => void
  checkForUpdates: () => Promise<void>
  downloadUpdate: () => Promise<void>
  installUpdate: () => Promise<void>
  openUpdateReleasePage: () => Promise<void>
  setNowPlayingOpen: (open: boolean, tab?: NowPlayingTab) => void
  setNowPlayingTab: (tab: NowPlayingTab) => void
  setMiniPlayer: (enabled: boolean) => Promise<void>
  minimizeWindow: () => void
  toggleMaximizeWindow: () => void
  closeWindow: () => void

  pushToast: (toast: Omit<ToastMessage, 'id'>) => void
  dismissToast: (id: string) => void
  getFrequencyData: (target?: Uint8Array) => Uint8Array
}

export const usePlayerStore = create<PlayerState>((set, get) => {
  const applyHydratedPeaksToState = (trackId: number, peaks: number[]) => {
    set((state) => {
      let changed = false
      let nextActive = state.activeTrack
      if (nextActive && nextActive.id === trackId && nextActive.waveformPeaks === null) {
        nextActive = { ...nextActive, waveformPeaks: peaks }
        changed = true
      }

      let nextDeckA = state.telemetry.decks.A
      if (
        nextDeckA.track &&
        nextDeckA.track.id === trackId &&
        nextDeckA.track.waveformPeaks === null
      ) {
        nextDeckA = { ...nextDeckA, track: { ...nextDeckA.track, waveformPeaks: peaks } }
        changed = true
      }

      let nextDeckB = state.telemetry.decks.B
      if (
        nextDeckB.track &&
        nextDeckB.track.id === trackId &&
        nextDeckB.track.waveformPeaks === null
      ) {
        nextDeckB = { ...nextDeckB, track: { ...nextDeckB.track, waveformPeaks: peaks } }
        changed = true
      }

      if (!changed) return state
      return {
        activeTrack: nextActive,
        telemetry: {
          ...state.telemetry,
          decks: {
            A: nextDeckA,
            B: nextDeckB
          }
        }
      }
    })
  }

  const requestWaveformPeaks = (trackId: number): Promise<number[] | null> => {
    const cached = getCachedWaveformPeaks(trackId)
    if (cached !== undefined) {
      return Promise.resolve(cached)
    }

    const existing = waveformPeaksInFlight.get(trackId)
    if (existing) return existing

    if (typeof window === 'undefined' || !window.api?.tracks?.getById) {
      return Promise.resolve(null)
    }

    const req = window.api.tracks
      .getById(trackId)
      .then((fullTrack) => {
        const peaks = fullTrack?.waveformPeaks ?? null
        if (peaks !== null) {
          setCachedWaveformPeaks(trackId, peaks)
          applyHydratedPeaksToState(trackId, peaks)
        }
        return peaks
      })
      .catch(() => null)
      .finally(() => {
        waveformPeaksInFlight.delete(trackId)
      })

    waveformPeaksInFlight.set(trackId, req)
    return req
  }

  const hydrateTrackPeaks = (track: TrackRecord | null): TrackRecord | null => {
    if (!track) return null
    if (track.waveformPeaks !== null) {
      const canonical = setCachedWaveformPeaks(track.id, track.waveformPeaks)
      return canonical === track.waveformPeaks ? track : { ...track, waveformPeaks: canonical }
    }
    const cached = getCachedWaveformPeaks(track.id)
    if (cached !== undefined) {
      return { ...track, waveformPeaks: cached }
    }
    if (track.analysisStatus === 'done') {
      void requestWaveformPeaks(track.id)
    }
    return track
  }

  const mergeTrackPreservingPeaks = (
    prev: TrackRecord | null | undefined,
    next: TrackRecord
  ): TrackRecord => {
    const hydrated = hydrateTrackPeaks(next) ?? next
    if (hydrated.waveformPeaks === null && prev && prev.id === hydrated.id && prev.waveformPeaks !== null) {
      const canonical = setCachedWaveformPeaks(hydrated.id, prev.waveformPeaks)
      return { ...hydrated, waveformPeaks: canonical }
    }
    return hydrated
  }

  const stopTelemetryLoop = () => {
    if (rafId !== null) {
      cancelAnimationFrame(rafId)
      rafId = null
    }
    lastTelemetryCommitMs = 0
  }

  const syncTelemetryOnce = (force = true): boolean => {
    if (!engine) return false
    const snap = engine.getTelemetry()
    const isRunningStatus = (status: DeckTelemetry['status']): boolean =>
      status === 'playing' ||
      status === 'fading-in' ||
      status === 'fading-out' ||
      status === 'loading'
    const isPlayingStatus = (status: DeckTelemetry['status']): boolean =>
      status === 'playing' || status === 'fading-in' || status === 'fading-out'

    const deckA = snap.decks.A
    const deckB = snap.decks.B
    const anyDeckRunning =
      isRunningStatus(deckA.status) || isRunningStatus(deckB.status) || snap.transition.active
    const anyDeckPlaying = isPlayingStatus(deckA.status) || isPlayingStatus(deckB.status)
    const anyDeckLoading = deckA.status === 'loading' || deckB.status === 'loading'

    const prevState = get()
    const nextIsPlaying = anyDeckPlaying
      ? true
      : anyDeckLoading
        ? prevState.isPlaying
        : false

    const hydratedDeckATrack = hydrateTrackPeaks(deckA.track)
    const hydratedDeckBTrack = hydrateTrackPeaks(deckB.track)
    const hydratedActiveDeckTrack =
      snap.activeDeckId === 'A' ? hydratedDeckATrack : hydratedDeckBTrack
    const nextActiveTrack =
      hydratedActiveDeckTrack !== null
        ? hydratedActiveDeckTrack
        : deckA.track === null && deckB.track === null
          ? null
          : hydrateTrackPeaks(prevState.activeTrack)

    const isHidden = typeof document !== 'undefined' && document.hidden
    const returnedFromHidden = wasTelemetryHidden && !isHidden
    wasTelemetryHidden = isHidden

    const prevSnap = prevState.telemetry
    const importantChanged =
      force ||
      returnedFromHidden ||
      nextIsPlaying !== prevState.isPlaying ||
      snap.activeDeckId !== prevSnap.activeDeckId ||
      snap.transition.active !== prevSnap.transition.active ||
      deckA.status !== prevSnap.decks.A.status ||
      deckB.status !== prevSnap.decks.B.status ||
      (hydratedDeckATrack?.id ?? null) !== (prevSnap.decks.A.track?.id ?? null) ||
      (hydratedDeckBTrack?.id ?? null) !== (prevSnap.decks.B.track?.id ?? null) ||
      (nextActiveTrack?.id ?? null) !== (prevState.activeTrack?.id ?? null) ||
      (hydratedDeckATrack?.waveformPeaks !== null) !==
        (prevSnap.decks.A.track?.waveformPeaks !== null) ||
      (hydratedDeckBTrack?.waveformPeaks !== null) !==
        (prevSnap.decks.B.track?.waveformPeaks !== null) ||
      deckA.pflEnabled !== prevSnap.decks.A.pflEnabled ||
      deckB.pflEnabled !== prevSnap.decks.B.pflEnabled

    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now()
    const minIntervalMs =
      isHidden && !snap.transition.active ? 500 : snap.transition.active ? 40 : 66

    if (importantChanged || nowMs - lastTelemetryCommitMs >= minIntervalMs) {
      lastTelemetryCommitMs = nowMs
      const hydratedSnap: EngineTelemetrySnapshot = {
        ...snap,
        decks: {
          A:
            hydratedDeckATrack === deckA.track
              ? deckA
              : { ...deckA, track: hydratedDeckATrack },
          B:
            hydratedDeckBTrack === deckB.track
              ? deckB
              : { ...deckB, track: hydratedDeckBTrack }
        }
      }
      set({
        telemetry: hydratedSnap,
        isPlaying: nextIsPlaying,
        activeTrack: nextActiveTrack
      })
    }

    return anyDeckRunning
  }

  const ensureTelemetryLoop = () => {
    if (rafId !== null) return
    const tick = () => {
      rafId = null
      const keepGoing = syncTelemetryOnce(false)
      if (keepGoing) {
        rafId = requestAnimationFrame(tick)
      }
    }
    rafId = requestAnimationFrame(tick)
  }

  const syncTrackToLibraryStore = (updated: TrackRecord) => {
    if (typeof useLibraryStore?.setState !== 'function') return
    const listUpdated =
      updated.waveformPeaks !== null ? { ...updated, waveformPeaks: null } : updated
    useLibraryStore.setState((state) => {
      const hasInTracks = state.tracks.some((t) => t.id === updated.id)
      const hasInAll = state.allTracks.some((t) => t.id === updated.id)
      const hasInCrate =
        Array.isArray(state.crateTracks) && state.crateTracks.some((t) => t.id === updated.id)
      const hasInEditing = state.editingTrack?.id === updated.id
      if (!hasInTracks && !hasInAll && !hasInCrate && !hasInEditing) return state
      return {
        ...(hasInTracks
          ? { tracks: state.tracks.map((t) => (t.id === updated.id ? listUpdated : t)) }
          : {}),
        ...(hasInAll
          ? { allTracks: state.allTracks.map((t) => (t.id === updated.id ? listUpdated : t)) }
          : {}),
        ...(hasInCrate
          ? { crateTracks: state.crateTracks.map((t) => (t.id === updated.id ? listUpdated : t)) }
          : {}),
        ...(hasInEditing ? { editingTrack: updated } : {})
      }
    })
  }

  const computePflNotice = (
    cueOutputDeviceId: string,
    snap?: EngineTelemetrySnapshot
  ): string | null => {
    const currentSnap = snap ?? engine?.getTelemetry() ?? get().telemetry
    const anyPfl = currentSnap.decks.A.pflEnabled || currentSnap.decks.B.pflEnabled
    if (!anyPfl || cueOutputDeviceId.trim().length > 0) {
      return null
    }
    return 'Single-device preview: select a Headphone / Cue Output Device in Settings → Audio to hear Pre-Fade Listen separately.'
  }

  return {
    activeTrack: null,
    activeSource: 'manual',
    isPlaying: false,
    telemetry: EMPTY_TELEMETRY,
    autoDjQueue: [],
    autoDjConfig: { ...DEFAULT_AUTO_DJ_CONFIG },
    analysisProgress: { ...EMPTY_ANALYSIS },
    volume: DEFAULT_APP_SETTINGS.volume,
    muted: DEFAULT_APP_SETTINGS.muted,
    shuffle: DEFAULT_APP_SETTINGS.shuffle,
    repeatMode: DEFAULT_APP_SETTINGS.repeatMode,
    audioSettings: { ...DEFAULT_AUDIO_SETTINGS },
    appearanceSettings: { ...DEFAULT_APPEARANCE_SETTINGS },
    librarySettings: { ...DEFAULT_LIBRARY_SETTINGS },
    sidebarCollapsed: DEFAULT_APP_SETTINGS.sidebarCollapsed,
    autoCheckUpdates: DEFAULT_APP_SETTINGS.autoCheckUpdates,
    updateState: null,
    isMaximized: false,
    isMiniPlayer: false,
    nowPlayingOpen: false,
    nowPlayingTab: 'visualizer',
    toasts: [],
    libraryTracks: [],
    availableAudioOutputs: [],
    isSinkIdSupported: isAudioSinkIdSupported(),
    pflNotice: null,

    init: async () => {
      // Tear down any stale instances (handles React StrictMode cleanly)
      stopTelemetryLoop()
      scheduler?.dispose()
      analysisManager?.dispose()
      engine?.dispose()

      let settings = DEFAULT_APP_SETTINGS
      try {
        settings = await window.api.settings.getAll()
      } catch {
        // Fallback to defaults if settings cannot be loaded
      }

      const mergedAudioSettings: AudioSettings = {
        ...DEFAULT_AUDIO_SETTINGS,
        ...settings.audio
      }

      const nextEngine = new DualDeckEngine()
      nextEngine.setMasterVolume(settings.volume)
      nextEngine.setMuted(settings.muted)
      nextEngine.setReplayGainEnabled(mergedAudioSettings.replayGainEnabled)
      nextEngine.setLimiterEnabled(mergedAudioSettings.limiterEnabled)
      nextEngine.setCueVolume(mergedAudioSettings.cueVolume)
      if (mergedAudioSettings.outputDeviceId) {
        void nextEngine.setOutputDevice(mergedAudioSettings.outputDeviceId)
      }
      if (mergedAudioSettings.cueOutputDeviceId) {
        void nextEngine.setCueOutputDevice(mergedAudioSettings.cueOutputDeviceId)
      }

      const nextScheduler = new TransitionScheduler(nextEngine, settings.autoDj)
      nextScheduler.setShuffle(settings.shuffle)
      nextScheduler.setRepeatMode(settings.repeatMode)
      nextScheduler.setAudioOptions({
        manualCrossfadeSec: mergedAudioSettings.manualCrossfadeSec,
        earlySkipThresholdSec: settings.library.earlySkipThresholdSec
      })

      const nextAnalyzer = new AnalysisManager()

      engine = nextEngine
      scheduler = nextScheduler
      analysisManager = nextAnalyzer

      set({
        volume: settings.volume,
        muted: settings.muted,
        shuffle: settings.shuffle,
        repeatMode: settings.repeatMode,
        autoDjConfig: settings.autoDj,
        audioSettings: mergedAudioSettings,
        appearanceSettings: settings.appearance,
        librarySettings: settings.library,
        sidebarCollapsed: settings.sidebarCollapsed,
        autoCheckUpdates: settings.autoCheckUpdates,
        isSinkIdSupported: nextEngine.isSinkIdSupported(),
        pflNotice: null
      })

      void get().refreshAudioOutputs()

      const handleDeviceChange = () => {
        void get().refreshAudioOutputs()
      }
      const mediaDevices =
        typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined
      if (mediaDevices && typeof mediaDevices.addEventListener === 'function') {
        mediaDevices.addEventListener('devicechange', handleDeviceChange)
      }

      const cachedTracks = get().libraryTracks
      if (cachedTracks.length > 0) {
        nextScheduler.setCandidates(cachedTracks)
      }
      if (settings.library.autoAnalyzeEnabled) {
        nextAnalyzer.scheduleCheck(300)
      } else {
        nextAnalyzer.pause()
      }

      const unsubErr = nextEngine.onError((err) => {
        get().pushToast({
          type: 'error',
          title: err.code === 'MISSING_FILE' ? 'Track Unavailable' : 'Playback Error',
          message: err.message
        })
        syncTelemetryOnce()
      })

      const unsubEnded = nextEngine.onTrackEnded(() => {
        setTimeout(() => {
          syncTelemetryOnce()
          if (get().isPlaying) {
            ensureTelemetryLoop()
          }
        }, 40)
      })

      const unsubTransition = nextEngine.onTransitionEnded(() => {
        syncTelemetryOnce()
      })

      const unsubQueue = nextScheduler.onQueueChange((autoDjQueue) => {
        set({ autoDjQueue })
      })

      const unsubConfig = nextScheduler.onConfigChange((autoDjConfig) => {
        set({ autoDjConfig })
      })

      const unsubActive = nextScheduler.onActiveTrackChange((activeTrack, activeSource) => {
        const merged = activeTrack
          ? mergeTrackPreservingPeaks(get().activeTrack, activeTrack)
          : null
        if (merged) {
          nextEngine.updateLoadedTrack(merged)
        }
        set({ activeTrack: merged, activeSource })
        syncTelemetryOnce()
        ensureTelemetryLoop()
      })

      const unsubAnalysis = nextAnalyzer.onProgress((analysisProgress) => {
        set({ analysisProgress })
      })

      window.api.window
        .isMaximized()
        .then((isMaximized) => set({ isMaximized }))
        .catch(() => {})

      const unsubWin = window.api.events.onWindowStateChanged((winState) => {
        set({
          isMaximized: winState.isMaximized,
          isMiniPlayer: winState.isMiniPlayer
        })
      })

      window.api.updater
        .getState()
        .then((updateState) => set({ updateState }))
        .catch(() => {})

      const unsubUpdater = window.api.events.onUpdateState((nextUpdate) => {
        const prevStatus = get().updateState?.status
        set({ updateState: nextUpdate })

        if (nextUpdate.status === 'available' && prevStatus !== 'available') {
          get().pushToast({
            type: 'info',
            title: `Update Available (v${nextUpdate.latestVersion ?? ''})`,
            message: 'Click to open Settings and download the latest PulseDeck release.',
            action: 'open-settings',
            durationMs: 8000
          })
        } else if (nextUpdate.status === 'downloaded' && prevStatus !== 'downloaded') {
          get().pushToast({
            type: 'info',
            title: 'Update Ready to Install',
            message: `PulseDeck v${nextUpdate.latestVersion ?? ''} downloaded. Click to open Settings and restart.`,
            action: 'open-settings',
            durationMs: 8000
          })
        }
      })

      return () => {
        stopTelemetryLoop()
        waveformPeaksInFlight.clear()
        wasTelemetryHidden = false
        if (volumePersistTimer) {
          clearTimeout(volumePersistTimer)
          volumePersistTimer = null
        }
        if (cueVolumePersistTimer) {
          clearTimeout(cueVolumePersistTimer)
          cueVolumePersistTimer = null
        }
        if (mediaDevices && typeof mediaDevices.removeEventListener === 'function') {
          mediaDevices.removeEventListener('devicechange', handleDeviceChange)
        }
        unsubErr()
        unsubEnded()
        unsubTransition()
        unsubQueue()
        unsubConfig()
        unsubActive()
        unsubAnalysis()
        unsubWin()
        unsubUpdater()
        if (scheduler === nextScheduler) {
          nextScheduler.dispose()
          scheduler = null
        }
        if (analysisManager === nextAnalyzer) {
          nextAnalyzer.dispose()
          analysisManager = null
        }
        if (engine === nextEngine) {
          nextEngine.dispose()
          engine = null
        }
      }
    },

    syncLibraryTracks: (tracks) => {
      const prevState = get()
      const byId = new Map(tracks.map((t) => [t.id, t]))

      let nextDeckA = prevState.telemetry.decks.A
      if (nextDeckA.track) {
        const refreshedDeckA = byId.get(nextDeckA.track.id)
        if (refreshedDeckA) {
          const mergedDeckA = mergeTrackPreservingPeaks(nextDeckA.track, refreshedDeckA)
          engine?.updateLoadedTrack(mergedDeckA)
          if (!isSameTrackSnapshot(nextDeckA.track, mergedDeckA)) {
            nextDeckA = { ...nextDeckA, track: mergedDeckA }
          }
        }
      }

      let nextDeckB = prevState.telemetry.decks.B
      if (nextDeckB.track) {
        const refreshedDeckB = byId.get(nextDeckB.track.id)
        if (refreshedDeckB) {
          const mergedDeckB = mergeTrackPreservingPeaks(nextDeckB.track, refreshedDeckB)
          engine?.updateLoadedTrack(mergedDeckB)
          if (!isSameTrackSnapshot(nextDeckB.track, mergedDeckB)) {
            nextDeckB = { ...nextDeckB, track: mergedDeckB }
          }
        }
      }

      let nextActiveTrack = prevState.activeTrack
      if (nextActiveTrack) {
        const refreshedActive = byId.get(nextActiveTrack.id)
        if (refreshedActive) {
          const mergedActive = mergeTrackPreservingPeaks(nextActiveTrack, refreshedActive)
          engine?.updateLoadedTrack(mergedActive)
          if (!isSameTrackSnapshot(nextActiveTrack, mergedActive)) {
            nextActiveTrack = mergedActive
          }
        }
      }

      const decksChanged =
        nextDeckA !== prevState.telemetry.decks.A || nextDeckB !== prevState.telemetry.decks.B

      set({
        libraryTracks: tracks,
        ...(nextActiveTrack !== prevState.activeTrack ? { activeTrack: nextActiveTrack } : {}),
        ...(decksChanged
          ? {
              telemetry: {
                ...prevState.telemetry,
                decks: {
                  A: nextDeckA,
                  B: nextDeckB
                }
              }
            }
          : {})
      })

      scheduler?.setCandidates(tracks)
      if (get().librarySettings.autoAnalyzeEnabled) {
        analysisManager?.scheduleCheck(250)
      }
    },

    refreshActiveTrack: (track) => {
      if (track.waveformPeaks !== null) {
        setCachedWaveformPeaks(track.id, track.waveformPeaks)
      }

      const prevState = get()
      const fallbackPrev =
        (prevState.activeTrack?.id === track.id ? prevState.activeTrack : null) ??
        (prevState.telemetry.decks.A.track?.id === track.id ? prevState.telemetry.decks.A.track : null) ??
        (prevState.telemetry.decks.B.track?.id === track.id ? prevState.telemetry.decks.B.track : null)

      const merged = mergeTrackPreservingPeaks(fallbackPrev, track)
      engine?.updateLoadedTrack(merged)

      const listTrack = track.waveformPeaks !== null ? { ...track, waveformPeaks: null } : track

      set((state) => {
        const hasTrack = state.libraryTracks.some((t) => t.id === track.id)
        const nextLibraryTracks = hasTrack
          ? state.libraryTracks.map((t) => (t.id === track.id ? listTrack : t))
          : state.libraryTracks

        const nextActiveTrack =
          state.activeTrack?.id === merged.id
            ? mergeTrackPreservingPeaks(state.activeTrack, merged)
            : state.activeTrack

        const prevDeckA = state.telemetry.decks.A
        const nextDeckA =
          prevDeckA.track?.id === merged.id
            ? { ...prevDeckA, track: mergeTrackPreservingPeaks(prevDeckA.track, merged) }
            : prevDeckA

        const prevDeckB = state.telemetry.decks.B
        const nextDeckB =
          prevDeckB.track?.id === merged.id
            ? { ...prevDeckB, track: mergeTrackPreservingPeaks(prevDeckB.track, merged) }
            : prevDeckB

        const decksChanged = nextDeckA !== prevDeckA || nextDeckB !== prevDeckB

        return {
          libraryTracks: nextLibraryTracks,
          activeTrack: nextActiveTrack,
          ...(decksChanged
            ? {
                telemetry: {
                  ...state.telemetry,
                  decks: {
                    A: nextDeckA,
                    B: nextDeckB
                  }
                }
              }
            : {})
        }
      })

      scheduler?.setCandidates(get().libraryTracks)
    },

    scheduleAnalysisCheck: (delayMs = 250) => {
      if (get().librarySettings.autoAnalyzeEnabled) {
        analysisManager?.scheduleCheck(delayMs)
      }
    },

    playTrack: async (track, contextTracks) => {
      if (!scheduler) return
      const hydratedTrack = hydrateTrackPeaks(track) ?? track
      set({ isPlaying: true })
      const ok = await scheduler.onManualTrackSelect(hydratedTrack, contextTracks)
      if (!ok) {
        syncTelemetryOnce()
        return
      }
      set({ isPlaying: true })
      syncTelemetryOnce()
      ensureTelemetryLoop()
    },

    crossfadeToTrack: async (track, contextTracks) => {
      if (!scheduler) return
      const hydratedTrack = hydrateTrackPeaks(track) ?? track
      set({ isPlaying: true })
      const ok = await scheduler.crossfadeToManualTrack(hydratedTrack, contextTracks)
      if (!ok) {
        syncTelemetryOnce()
        return
      }
      set({ isPlaying: true })
      syncTelemetryOnce()
      ensureTelemetryLoop()
    },

    togglePlayPause: async () => {
      if (!engine || !scheduler) return
      const snap = engine.getTelemetry()
      const activeDeck = snap.decks[snap.activeDeckId]

      if (get().isPlaying && (activeDeck.status === 'playing' || activeDeck.status === 'fading-in')) {
        await engine.pause()
        const stillRunning = syncTelemetryOnce()
        if (!stillRunning) {
          set({ isPlaying: false })
          stopTelemetryLoop()
        }
        return
      }

      if (activeDeck.track && (activeDeck.status === 'paused' || activeDeck.status === 'idle' || snap.transition.active)) {
        await engine.resume()
        set({ isPlaying: true })
        syncTelemetryOnce()
        ensureTelemetryLoop()
        return
      }

      // Idle: start from active playback list or Auto-DJ queue depending on mode
      const target = scheduler.getInitialTrackForPlay() ?? get().libraryTracks[0]
      if (target) {
        await get().playTrack(target)
      }
    },

    pausePlayback: async () => {
      if (!engine) return
      await engine.pause()
      const stillRunning = syncTelemetryOnce()
      if (!stillRunning) {
        set({ isPlaying: false })
        stopTelemetryLoop()
      }
    },

    stopPlayback: async () => {
      if (!engine) return
      await engine.pause()
      engine.seek(0)
      const stillRunning = syncTelemetryOnce()
      if (!stillRunning) {
        set({ isPlaying: false })
        stopTelemetryLoop()
      }
    },

    skipNext: async () => {
      if (!scheduler) return
      const ok = await scheduler.onSkipNext()
      if (!ok) {
        syncTelemetryOnce()
        return
      }
      set({ isPlaying: true })
      syncTelemetryOnce()
      ensureTelemetryLoop()
    },

    previousTrack: async () => {
      if (!scheduler) return
      const ok = await scheduler.onPreviousTrack()
      syncTelemetryOnce()
      if (ok) {
        set({ isPlaying: true })
        ensureTelemetryLoop()
      }
    },

    seek: (positionSec) => {
      if (!engine) return
      engine.seek(positionSec)
      syncTelemetryOnce()
    },

    triggerManualCrossfade: async () => {
      if (!scheduler) return
      set({ isPlaying: true })
      const ok = await scheduler.triggerManualCrossfadeNow()
      if (!ok) {
        get().pushToast({
          type: 'info',
          title: 'No Next Track Available',
          message: 'Add more tracks or adjust your Auto-DJ scope to mix next.'
        })
        syncTelemetryOnce()
        return
      }
      set({ isPlaying: true })
      syncTelemetryOnce()
      ensureTelemetryLoop()
    },

    setVolume: (volume) => {
      const clamped = Math.max(0, Math.min(1, volume))
      engine?.setMasterVolume(clamped)
      set({ volume: clamped })

      if (volumePersistTimer) clearTimeout(volumePersistTimer)
      volumePersistTimer = setTimeout(() => {
        volumePersistTimer = null
        void window.api.settings.set('volume', clamped).catch(() => {})
      }, 200)
    },

    toggleMute: () => {
      const nextMuted = !get().muted
      engine?.setMuted(nextMuted)
      set({ muted: nextMuted })
      void window.api.settings.set('muted', nextMuted).catch(() => {})
    },

    setShuffle: (enabled) => {
      scheduler?.setShuffle(enabled)
      set({ shuffle: enabled })
      void window.api.settings.set('shuffle', enabled).catch(() => {})
    },

    toggleShuffle: () => {
      get().setShuffle(!get().shuffle)
    },

    setRepeatMode: (mode) => {
      scheduler?.setRepeatMode(mode)
      set({ repeatMode: mode })
      void window.api.settings.set('repeatMode', mode).catch(() => {})
    },

    cycleRepeatMode: () => {
      const current = get().repeatMode
      const next: RepeatMode =
        current === 'off' ? 'all' : current === 'all' ? 'one' : 'off'
      get().setRepeatMode(next)
    },

    toggleAutoDj: () => {
      const current = get().autoDjConfig
      get().updateAutoDjConfig({ enabled: !current.enabled })
    },

    updateAutoDjConfig: (partial) => {
      const nextConfig: AutoDjConfig = {
        ...get().autoDjConfig,
        ...partial
      }
      scheduler?.setConfig(partial)
      set({ autoDjConfig: nextConfig })
      void window.api.settings.set('autoDj', nextConfig).catch(() => {})
    },

    updateAudioSettings: (partial) => {
      const next: AudioSettings = {
        ...get().audioSettings,
        ...partial
      }
      if (partial.replayGainEnabled !== undefined) {
        engine?.setReplayGainEnabled(next.replayGainEnabled)
      }
      if (partial.limiterEnabled !== undefined) {
        engine?.setLimiterEnabled(next.limiterEnabled)
      }
      if (partial.manualCrossfadeSec !== undefined) {
        scheduler?.setAudioOptions({ manualCrossfadeSec: next.manualCrossfadeSec })
      }
      if (partial.outputDeviceId !== undefined) {
        void engine?.setOutputDevice(next.outputDeviceId)
      }
      if (partial.cueOutputDeviceId !== undefined) {
        void engine?.setCueOutputDevice(next.cueOutputDeviceId)
      }
      if (partial.cueVolume !== undefined) {
        engine?.setCueVolume(next.cueVolume)
      }
      set({
        audioSettings: next,
        pflNotice: computePflNotice(next.cueOutputDeviceId)
      })
      syncTelemetryOnce()
      void window.api.settings.set('audio', next).catch(() => {})
    },

    updateAppearanceSettings: (partial) => {
      const next: AppearanceSettings = {
        ...get().appearanceSettings,
        ...partial
      }
      set({ appearanceSettings: next })
      void window.api.settings.set('appearance', next).catch(() => {})
    },

    updateLibrarySettings: (partial) => {
      const next: LibrarySettings = {
        ...get().librarySettings,
        ...partial
      }
      if (partial.autoAnalyzeEnabled !== undefined) {
        if (next.autoAnalyzeEnabled) {
          analysisManager?.resume()
        } else {
          analysisManager?.pause()
        }
      }
      if (partial.earlySkipThresholdSec !== undefined) {
        scheduler?.setAudioOptions({ earlySkipThresholdSec: next.earlySkipThresholdSec })
      }
      set({ librarySettings: next })
      void window.api.settings.set('library', next).catch(() => {})
    },

    pauseAnalysis: () => {
      analysisManager?.pause()
    },

    resumeAnalysis: () => {
      analysisManager?.resume()
    },

    resetAllDeckEq: () => {
      engine?.resetAllDeckEq()
      syncTelemetryOnce()
    },

    resetAllSettings: async () => {
      const defaults = DEFAULT_APP_SETTINGS
      engine?.setMasterVolume(defaults.volume)
      engine?.setMuted(defaults.muted)
      engine?.setReplayGainEnabled(defaults.audio.replayGainEnabled)
      engine?.setLimiterEnabled(defaults.audio.limiterEnabled)
      engine?.setCueVolume(defaults.audio.cueVolume)
      engine?.setDeckPfl('A', false)
      engine?.setDeckPfl('B', false)
      void engine?.setOutputDevice(defaults.audio.outputDeviceId)
      void engine?.setCueOutputDevice(defaults.audio.cueOutputDeviceId)
      engine?.resetAllDeckEq()

      scheduler?.setShuffle(defaults.shuffle)
      scheduler?.setRepeatMode(defaults.repeatMode)
      scheduler?.setConfig(defaults.autoDj)
      scheduler?.setAudioOptions({
        manualCrossfadeSec: defaults.audio.manualCrossfadeSec,
        earlySkipThresholdSec: defaults.library.earlySkipThresholdSec
      })

      if (defaults.library.autoAnalyzeEnabled) {
        analysisManager?.resume()
      } else {
        analysisManager?.pause()
      }

      set({
        volume: defaults.volume,
        muted: defaults.muted,
        shuffle: defaults.shuffle,
        repeatMode: defaults.repeatMode,
        autoDjConfig: { ...defaults.autoDj },
        audioSettings: { ...defaults.audio },
        appearanceSettings: { ...defaults.appearance },
        librarySettings: { ...defaults.library },
        sidebarCollapsed: defaults.sidebarCollapsed,
        autoCheckUpdates: defaults.autoCheckUpdates,
        pflNotice: null
      })
      syncTelemetryOnce()

      await Promise.all([
        window.api.settings.set('volume', defaults.volume),
        window.api.settings.set('muted', defaults.muted),
        window.api.settings.set('shuffle', defaults.shuffle),
        window.api.settings.set('repeatMode', defaults.repeatMode),
        window.api.settings.set('autoDj', defaults.autoDj),
        window.api.settings.set('audio', defaults.audio),
        window.api.settings.set('appearance', defaults.appearance),
        window.api.settings.set('library', defaults.library),
        window.api.settings.set('sidebarCollapsed', defaults.sidebarCollapsed),
        window.api.settings.set('autoCheckUpdates', defaults.autoCheckUpdates)
      ]).catch(() => {})
    },

    toggleQueueLock: (index) => {
      scheduler?.toggleLock(index)
    },

    reorderQueue: (fromIndex, toIndex) => {
      scheduler?.reorderQueue(fromIndex, toIndex)
    },

    removeFromQueue: (index) => {
      scheduler?.removeFromQueue(index)
    },

    rerollQueue: () => {
      scheduler?.rerollQueue()
    },

    addTrackToAutoDjQueue: (track) => {
      if (!scheduler) return
      const hydratedTrack = hydrateTrackPeaks(track) ?? track
      scheduler.addTrackToQueue(hydratedTrack)
    },

    reorderPartyQueueByVotes: (votesByTrackId) => {
      scheduler?.reorderLockedByVotes(votesByTrackId)
    },

    setDeckEq: (deckId, band, gainDb) => {
      engine?.setDeckEq(deckId, band, gainDb)
      syncTelemetryOnce()
    },

    loadTrackToDeck: async (deckId, track, options) => {
      if (!engine) return
      const hydratedTrack = hydrateTrackPeaks(track) ?? track
      // Push immediate loading state into telemetry and start RAF loop if needed
      const ok = await engine.loadTrackToDeck(deckId, hydratedTrack, options)
      const keepRunning = syncTelemetryOnce()
      if (ok) {
        const snap = engine.getTelemetry()
        const activeDeckTrack = snap.decks[snap.activeDeckId].track
        if (activeDeckTrack) {
          scheduler?.syncManualActiveTrack(activeDeckTrack)
        }
      }
      if (keepRunning) {
        ensureTelemetryLoop()
      }
    },

    unloadDeck: (deckId) => {
      if (!engine) return
      engine.unloadDeck(deckId)
      const keepRunning = syncTelemetryOnce()
      const snap = engine.getTelemetry()
      scheduler?.syncManualActiveTrack(snap.decks[snap.activeDeckId].track)
      if (!keepRunning) {
        stopTelemetryLoop()
      }
    },

    toggleDeckPlayPause: async (deckId) => {
      if (!engine) return
      await engine.toggleDeckPlayPause(deckId)
      const keepRunning = syncTelemetryOnce()
      const snap = engine.getTelemetry()
      const activeDeckTrack = snap.decks[snap.activeDeckId].track
      if (activeDeckTrack) {
        scheduler?.syncManualActiveTrack(activeDeckTrack)
      }
      if (keepRunning) {
        ensureTelemetryLoop()
      } else {
        stopTelemetryLoop()
      }
    },

    seekDeck: (deckId, timeSec) => {
      if (!engine) return
      engine.seekDeck(deckId, timeSec)
      syncTelemetryOnce()
    },

    startDeckScratch: (deckId) => {
      if (!engine) return
      engine.startDeckScratch(deckId)
      syncTelemetryOnce()
    },

    scratchDeck: (deckId, deltaSec, velocityRatio = 1) => {
      if (!engine) return
      engine.scratchDeck(deckId, deltaSec, velocityRatio)
      syncTelemetryOnce()
    },

    endDeckScratch: (deckId) => {
      if (!engine) return
      engine.endDeckScratch(deckId)
      const keepRunning = syncTelemetryOnce()
      if (keepRunning) {
        ensureTelemetryLoop()
      } else {
        stopTelemetryLoop()
      }
    },

    setDeckPlaybackRate: (deckId, rate) => {
      if (!engine) return
      engine.setDeckPlaybackRate(deckId, rate)
      syncTelemetryOnce()
    },

    nudgeDeckPlaybackRate: (deckId, delta) => {
      if (!engine) return
      engine.nudgeDeckPlaybackRate(deckId, delta)
      syncTelemetryOnce()
    },

    syncDeckBpm: (deckId) => {
      if (!engine) return
      engine.syncDeckBpm(deckId)
      syncTelemetryOnce()
    },

    launchSetlistInDjBooth: async (tracks, options) => {
      const playable = tracks.filter((t) => !t.isMissing)
      if (playable.length === 0) return

      scheduler?.setPlaybackContext(playable)
      if (options?.playlistId != null) {
        get().updateAutoDjConfig({
          scope: { type: 'playlist', playlistId: options.playlistId }
        })
      }

      await get().loadTrackToDeck('A', playable[0], { autoplay: false })
      if (playable[1]) {
        await get().loadTrackToDeck('B', playable[1], { autoplay: false })
      }
      useLibraryStore.getState().setWorkspaceMode('dj')
    },

    setDeckCuePoint: (deckId, sec) => {
      if (!engine) return
      engine.setDeckCuePoint(deckId, sec)
      syncTelemetryOnce()
    },

    jumpToDeckCue: (deckId) => {
      if (!engine) return
      engine.jumpToDeckCue(deckId)
      syncTelemetryOnce()
    },

    setDeckHotCue: async (deckId, slot, options) => {
      const deck = engine?.getTelemetry().decks[deckId] ?? get().telemetry.decks[deckId]
      const track = deck?.track
      if (!track) return null

      const maxDur = deck.duration > 0 ? deck.duration : track.duration
      const rawTime =
        options?.timeSec !== undefined && Number.isFinite(options.timeSec)
          ? options.timeSec
          : deck.currentTime
      const clampedTime = Number(
        Math.max(0, Math.min(Math.max(0, maxDur - 0.05), Number.isFinite(rawTime) ? rawTime : 0)).toFixed(3)
      )

      const existing = (track.hotCues ?? []).find((c) => c.slot === slot)
      const cue: TrackHotCue = {
        slot,
        timeSec: clampedTime,
        label: options?.label !== undefined ? options.label : (existing?.label ?? null),
        color:
          options?.color !== undefined
            ? options.color
            : (existing?.color ?? DEFAULT_HOT_CUE_COLORS[slot])
      }

      const nextHotCues = [...(track.hotCues ?? []).filter((c) => c.slot !== slot), cue].sort(
        (a, b) => a.slot - b.slot
      )
      const optimisticTrack: TrackRecord = {
        ...track,
        hotCues: nextHotCues
      }

      get().refreshActiveTrack(optimisticTrack)
      syncTrackToLibraryStore(optimisticTrack)
      syncTelemetryOnce()

      if (typeof window === 'undefined' || !window.api?.tracks?.setHotCue) {
        return optimisticTrack
      }

      try {
        const updated = await window.api.tracks.setHotCue(track.id, cue)
        if (updated) {
          get().refreshActiveTrack(updated)
          syncTrackToLibraryStore(updated)
          syncTelemetryOnce()
          return updated
        }
        return optimisticTrack
      } catch (err) {
        get().refreshActiveTrack(track)
        syncTrackToLibraryStore(track)
        syncTelemetryOnce()
        get().pushToast({
          type: 'error',
          title: 'Hot Cue Save Failed',
          message: err instanceof Error ? err.message : 'Unable to save hot cue.'
        })
        return null
      }
    },

    jumpDeckHotCue: async (deckId, slot) => {
      const deck = engine?.getTelemetry().decks[deckId] ?? get().telemetry.decks[deckId]
      const track = deck?.track
      if (!track) return

      const existing = (track.hotCues ?? []).find((c) => c.slot === slot)
      if (existing) {
        get().seekDeck(deckId, existing.timeSec)
      } else {
        await get().setDeckHotCue(deckId, slot)
      }
    },

    clearDeckHotCue: async (deckId, slot) => {
      const deck = engine?.getTelemetry().decks[deckId] ?? get().telemetry.decks[deckId]
      const track = deck?.track
      if (!track) return null

      const nextHotCues = (track.hotCues ?? []).filter((c) => c.slot !== slot)
      const optimisticTrack: TrackRecord = {
        ...track,
        hotCues: nextHotCues
      }

      get().refreshActiveTrack(optimisticTrack)
      syncTrackToLibraryStore(optimisticTrack)
      syncTelemetryOnce()

      if (typeof window === 'undefined' || !window.api?.tracks?.clearHotCue) {
        return optimisticTrack
      }

      try {
        const updated = await window.api.tracks.clearHotCue(track.id, slot)
        if (updated) {
          get().refreshActiveTrack(updated)
          syncTrackToLibraryStore(updated)
          syncTelemetryOnce()
          return updated
        }
        return optimisticTrack
      } catch (err) {
        get().refreshActiveTrack(track)
        syncTrackToLibraryStore(track)
        syncTelemetryOnce()
        get().pushToast({
          type: 'error',
          title: 'Hot Cue Clear Failed',
          message: err instanceof Error ? err.message : 'Unable to clear hot cue.'
        })
        return null
      }
    },

    setDeckBeatgridOffset: async (deckId, offsetSec) => {
      const deck = engine?.getTelemetry().decks[deckId] ?? get().telemetry.decks[deckId]
      const track = deck?.track
      if (!track) return null

      const normalized =
        offsetSec === null || !Number.isFinite(offsetSec)
          ? null
          : Number(offsetSec.toFixed(4))

      const optimisticTrack: TrackRecord = {
        ...track,
        beatgridOffsetSec: normalized
      }

      get().refreshActiveTrack(optimisticTrack)
      syncTrackToLibraryStore(optimisticTrack)
      syncTelemetryOnce()

      if (typeof window === 'undefined' || !window.api?.tracks?.setBeatgridOffset) {
        return optimisticTrack
      }

      try {
        const updated = await window.api.tracks.setBeatgridOffset(track.id, normalized)
        if (updated) {
          get().refreshActiveTrack(updated)
          syncTrackToLibraryStore(updated)
          syncTelemetryOnce()
          return updated
        }
        return optimisticTrack
      } catch (err) {
        get().refreshActiveTrack(track)
        syncTrackToLibraryStore(track)
        syncTelemetryOnce()
        get().pushToast({
          type: 'error',
          title: 'Beatgrid Save Failed',
          message: err instanceof Error ? err.message : 'Unable to save beatgrid offset.'
        })
        return null
      }
    },

    nudgeDeckBeatgrid: async (deckId, deltaSec) => {
      if (!Number.isFinite(deltaSec)) return null
      const deck = engine?.getTelemetry().decks[deckId] ?? get().telemetry.decks[deckId]
      const track = deck?.track
      if (!track) return null
      const nextOffset = computeNudgedBeatgridOffset(
        track.beatgridOffsetSec ?? null,
        deltaSec,
        track.bpm
      )
      return get().setDeckBeatgridOffset(deckId, nextOffset)
    },

    setBeatgridToCurrentTime: async (deckId) => {
      const deck = engine?.getTelemetry().decks[deckId] ?? get().telemetry.decks[deckId]
      const track = deck?.track
      if (!track) return null
      const nextOffset = computeAlignedBeatgridOffset(deck.currentTime, track.bpm)
      return get().setDeckBeatgridOffset(deckId, nextOffset)
    },

    setDeckPfl: (deckId, enabled) => {
      const nextEnabled = Boolean(enabled)
      engine?.setDeckPfl(deckId, nextEnabled)
      syncTelemetryOnce()

      const cueOutputDeviceId = get().audioSettings.cueOutputDeviceId
      const notice = computePflNotice(cueOutputDeviceId)
      const prevNotice = get().pflNotice
      set({ pflNotice: notice })

      if (nextEnabled && !cueOutputDeviceId && !prevNotice) {
        get().pushToast({
          type: 'info',
          title: 'Headphone Cue (Single-Device Mode)',
          message:
            'Select a dedicated Headphone / Cue Output Device in Settings → Audio to hear Pre-Fade Listen separately.'
        })
      }
    },

    setOutputDevice: async (deviceId) => {
      const normalized = typeof deviceId === 'string' ? deviceId.trim() : ''
      const ok = engine ? await engine.setOutputDevice(normalized) : normalized === ''
      const effectiveId = ok ? normalized : (engine?.getOutputDeviceId() ?? '')
      const next: AudioSettings = {
        ...get().audioSettings,
        outputDeviceId: effectiveId
      }
      set({ audioSettings: next })
      if (typeof window !== 'undefined' && window.api?.settings?.set) {
        void window.api.settings.set('audio', next).catch(() => {})
      }
      if (!ok && normalized !== '') {
        get().pushToast({
          type: 'error',
          title: 'Audio Output Unavailable',
          message: 'Could not switch to the selected output device. Using System Default instead.'
        })
      }
      return ok
    },

    setCueOutputDevice: async (deviceId) => {
      const normalized = typeof deviceId === 'string' ? deviceId.trim() : ''
      const ok = engine ? await engine.setCueOutputDevice(normalized) : normalized === ''
      const effectiveId = ok ? normalized : (engine?.getCueOutputDeviceId() ?? '')
      const next: AudioSettings = {
        ...get().audioSettings,
        cueOutputDeviceId: effectiveId
      }
      set({
        audioSettings: next,
        pflNotice: computePflNotice(effectiveId)
      })
      if (typeof window !== 'undefined' && window.api?.settings?.set) {
        void window.api.settings.set('audio', next).catch(() => {})
      }
      if (!ok && normalized !== '') {
        get().pushToast({
          type: 'error',
          title: 'Headphone Cue Device Unavailable',
          message: 'Could not route Pre-Fade Listen to the selected audio device.'
        })
      }
      return ok
    },

    setCueVolume: (volume) => {
      const clamped = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 0.85))
      engine?.setCueVolume(clamped)
      const next: AudioSettings = {
        ...get().audioSettings,
        cueVolume: clamped
      }
      set({ audioSettings: next })

      if (cueVolumePersistTimer) clearTimeout(cueVolumePersistTimer)
      cueVolumePersistTimer = setTimeout(() => {
        cueVolumePersistTimer = null
        if (typeof window !== 'undefined' && window.api?.settings?.set) {
          void window.api.settings.set('audio', get().audioSettings).catch(() => {})
        }
      }, 200)
    },

    refreshAudioOutputs: async () => {
      const sinkSupported = engine?.isSinkIdSupported() ?? isAudioSinkIdSupported()
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.enumerateDevices !== 'function'
      ) {
        set({ availableAudioOutputs: [], isSinkIdSupported: sinkSupported })
        return []
      }

      try {
        const devices = await navigator.mediaDevices.enumerateDevices()
        const seen = new Set<string>()
        const outputs: AudioOutputDeviceInfo[] = []
        let fallbackIdx = 1

        for (const device of devices) {
          if (device.kind !== 'audiooutput') continue
          const id = (device.deviceId ?? '').trim()
          if (!id || id === 'default' || seen.has(id)) continue
          seen.add(id)
          const label = device.label?.trim() || `Audio Output ${fallbackIdx}`
          fallbackIdx++
          outputs.push({
            deviceId: id,
            label,
            groupId: device.groupId ?? ''
          })
        }

        set({ availableAudioOutputs: outputs, isSinkIdSupported: sinkSupported })
        return outputs
      } catch {
        set({ isSinkIdSupported: sinkSupported })
        return get().availableAudioOutputs
      }
    },

    toggleDeckLoop: (deckId, beats) => {
      if (!engine) return
      const current = engine.getTelemetry().decks[deckId]
      const nextEnabled =
        beats !== undefined && current.loopEnabled && current.loopBeats !== beats
          ? true
          : !current.loopEnabled
      engine.setDeckLoop(deckId, nextEnabled, beats)
      syncTelemetryOnce()
    },

    setDeckLoopBeats: (deckId, beats) => {
      if (!engine) return
      engine.setDeckLoopBeats(deckId, beats)
      syncTelemetryOnce()
    },

    setDeckChannelGain: (deckId, gain) => {
      if (!engine) return
      engine.setDeckChannelGain(deckId, gain)
      syncTelemetryOnce()
    },

    setDeckFilter: (deckId, value) => {
      if (!engine) return
      engine.setDeckFilter(deckId, value)
      syncTelemetryOnce()
    },

    toggleDeckEqKill: (deckId, band) => {
      if (!engine) return
      const current = engine.getTelemetry().decks[deckId]
      engine.setDeckEqKill(deckId, band, !current.eqKill[band])
      syncTelemetryOnce()
    },

    resetDeckEq: (deckId) => {
      if (!engine) return
      engine.resetDeckEq(deckId)
      syncTelemetryOnce()
    },

    setCrossfader: (position, options) => {
      if (!engine) return
      const commit = options?.commit ?? true
      const prevTelemetry = get().telemetry
      const prevActiveDeckId = prevTelemetry.activeDeckId
      const prevActiveTrackId = prevTelemetry.decks[prevActiveDeckId].track?.id ?? null
      const wasTransitionActive = prevTelemetry.transition.active

      engine.setManualCrossfader(position)
      const snap = engine.getTelemetry()
      const activeDeckChanged = snap.activeDeckId !== prevActiveDeckId
      const activeDeckTrack = snap.decks[snap.activeDeckId].track
      const activeTrackChanged = (activeDeckTrack?.id ?? null) !== prevActiveTrackId
      const transitionCanceled = wasTransitionActive && !snap.transition.active

      if (activeDeckTrack && (activeDeckChanged || activeTrackChanged || transitionCanceled)) {
        scheduler?.syncManualActiveTrack(activeDeckTrack)
      }

      if (commit || activeDeckChanged || transitionCanceled) {
        const keepRunning = syncTelemetryOnce(true)
        if (keepRunning) {
          ensureTelemetryLoop()
        }
      }
    },

    setSidebarCollapsed: (collapsed) => {
      set({ sidebarCollapsed: collapsed })
      void window.api.settings.set('sidebarCollapsed', collapsed).catch(() => {})
    },

    setAutoCheckUpdates: (enabled) => {
      set({ autoCheckUpdates: enabled })
      void window.api.settings.set('autoCheckUpdates', enabled).catch(() => {})
    },

    checkForUpdates: async () => {
      try {
        const next = await window.api.updater.checkForUpdates()
        set({ updateState: next })
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to check for updates.'
        get().pushToast({
          type: 'error',
          title: 'Update Check Failed',
          message
        })
      }
    },

    downloadUpdate: async () => {
      try {
        const next = await window.api.updater.downloadUpdate()
        set({ updateState: next })
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to download update.'
        get().pushToast({
          type: 'error',
          title: 'Update Download Failed',
          message
        })
      }
    },

    installUpdate: async () => {
      try {
        await window.api.updater.quitAndInstall()
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to install update.'
        get().pushToast({
          type: 'error',
          title: 'Update Install Failed',
          message
        })
      }
    },

    openUpdateReleasePage: async () => {
      try {
        await window.api.updater.openReleasePage()
      } catch {
        // Ignore external browser errors
      }
    },

    setNowPlayingOpen: (open, tab) => {
      set((state) => ({
        nowPlayingOpen: open,
        nowPlayingTab: tab ?? state.nowPlayingTab
      }))
    },

    setNowPlayingTab: (tab) => {
      set({ nowPlayingTab: tab })
    },

    setMiniPlayer: async (enabled) => {
      set({ isMiniPlayer: enabled })
      try {
        await window.api.window.setMiniPlayer(enabled)
      } catch {
        // Ignore window IPC error
      }
    },

    minimizeWindow: () => {
      void window.api.window.minimize().catch(() => {})
    },

    toggleMaximizeWindow: () => {
      void window.api.window
        .maximizeToggle()
        .then((isMaximized) => set({ isMaximized }))
        .catch(() => {})
    },

    closeWindow: () => {
      void window.api.window.close().catch(() => {})
    },

    pushToast: (toast) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
      set((state) => ({
        toasts: [...state.toasts.slice(-3), { ...toast, id }]
      }))
      setTimeout(() => {
        get().dismissToast(id)
      }, toast.durationMs ?? 4500)
    },

    dismissToast: (id) => {
      set((state) => ({
        toasts: state.toasts.filter((t) => t.id !== id)
      }))
    },

    getFrequencyData: (target) => {
      if (!engine) return target ?? new Uint8Array(1024)
      return engine.getFrequencyData(target)
    }
  }
})
