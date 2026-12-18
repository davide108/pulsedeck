import { getCamelotCompatibility } from '../../../shared/camelot'
import {
  computeEqualPowerCrossfadeGains,
  computeLoopWindow,
  computeSyncRate,
  mapFilterValueToBiquad,
  type DeckEqKillState,
  type DeckEqState,
  type DeckId,
  type DeckTelemetry,
  type LoopBeats,
  type MixStyle,
  type TrackRecord,
  type TransitionTelemetry
} from '../../../shared/types'

export {
  computeEqualPowerCrossfadeGains,
  computeLoopWindow,
  computeSyncRate,
  mapFilterValueToBiquad
}

type SinkAudioContext = AudioContext & {
  sinkId?: string
  setSinkId?: (sinkId: string) => Promise<void>
}

type SinkAudioElement = HTMLAudioElement & {
  sinkId?: string
  setSinkId?: (sinkId: string) => Promise<void>
}

function isMainSinkIdSupported(): boolean {
  return (
    typeof AudioContext !== 'undefined' &&
    typeof (AudioContext.prototype as SinkAudioContext | undefined)?.setSinkId === 'function'
  )
}

function isCueSinkIdSupported(): boolean {
  return (
    typeof HTMLMediaElement !== 'undefined' &&
    typeof (HTMLMediaElement.prototype as SinkAudioElement | undefined)?.setSinkId === 'function'
  )
}

export function isAudioSinkIdSupported(): boolean {
  return isMainSinkIdSupported() || isCueSinkIdSupported()
}

function isDeviceNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const name = 'name' in err ? String((err as { name?: unknown }).name ?? '') : ''
  return name === 'NotFoundError' || name === 'OverconstrainedError'
}

export interface CrossfadeOptions {
  style: MixStyle
  durationSec: number
  tempoMatchEnabled?: boolean
  tempoMatchMaxPct?: number
  startOffsetSec?: number
}

export interface EngineError {
  track: TrackRecord | null
  deckId: DeckId
  code: 'MISSING_FILE' | 'LOAD_ERROR' | 'DECODE_ERROR' | 'PLAYBACK_ERROR'
  message: string
}

export interface EngineTelemetrySnapshot {
  activeDeckId: DeckId
  crossfader: number
  decks: Record<DeckId, DeckTelemetry>
  transition: TransitionTelemetry
}

interface RateRampState {
  startTime: number
  endTime: number
  startRate: number
  endRate: number
}

interface InternalDeckState {
  deckId: DeckId
  track: TrackRecord | null
  buffer: AudioBuffer | null
  source: AudioBufferSourceNode | null
  status: DeckTelemetry['status']
  duration: number
  playheadPosSec: number
  lastSyncAudioTime: number
  playbackRate: number
  rateRamp: RateRampState | null
  crossfadeTargetGain: number
  normalizationGain: number
  channelGain: number
  eq: DeckEqState
  eqKill: DeckEqKillState
  filterValue: number
  cuePointSec: number
  loopEnabled: boolean
  loopBeats: LoopBeats
  loopStartSec: number | null
  loopEndSec: number | null
  pflEnabled: boolean
  lowEq: BiquadFilterNode
  midEq: BiquadFilterNode
  highEq: BiquadFilterNode
  colorFilter: BiquadFilterNode
  normGain: GainNode
  channelGainNode: GainNode
  crossfadeGain: GainNode
  pflGain: GainNode
  loadController: AbortController | null
  loadSeq: number
  isScratching: boolean
  scratchWasPlaying: boolean
  scratchSource: AudioBufferSourceNode | null
  scratchGain: GainNode | null
  lastScratchGrainMs: number
}

interface ActiveTransitionState {
  active: boolean
  style: MixStyle
  startTime: number
  durationSec: number
  fromDeck: DeckId
  toDeck: DeckId
  bpmDeltaPct: number | null
  tempoMatched: boolean
  keyCompatibilityLabel: string | null
  fromInitialLowEq: number
  timerId: ReturnType<typeof setTimeout> | null
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function dbToLinear(db: number): number {
  return Math.pow(10, db / 20)
}

function resetAudioParam(param: AudioParam, now: number, value?: number): void {
  if (typeof param.cancelAndHoldAtTime === 'function') {
    param.cancelAndHoldAtTime(now)
  }
  param.cancelScheduledValues(now)
  if (value !== undefined) {
    param.setValueAtTime(value, now)
  }
}

function buildEqualPowerCurves(points = 64): { outCurve: Float32Array; inCurve: Float32Array } {
  const outCurve = new Float32Array(points)
  const inCurve = new Float32Array(points)
  const denom = points - 1
  for (let i = 0; i < points; i++) {
    const t = i / denom
    outCurve[i] = Math.cos(t * Math.PI * 0.5)
    inCurve[i] = Math.sin(t * Math.PI * 0.5)
  }
  return { outCurve, inCurve }
}

const EQUAL_POWER_CURVES = buildEqualPowerCurves(64)

function integrateRateOverInterval(
  t0: number,
  t1: number,
  baseRate: number,
  ramp: RateRampState | null
): { deltaTrackSec: number; endRate: number } {
  if (t1 <= t0) {
    return { deltaTrackSec: 0, endRate: baseRate }
  }
  if (!ramp) {
    return { deltaTrackSec: (t1 - t0) * baseRate, endRate: baseRate }
  }

  const rateAt = (t: number): number => {
    if (t <= ramp.startTime) return ramp.startRate
    if (t >= ramp.endTime || ramp.endTime <= ramp.startTime) return ramp.endRate
    const alpha = (t - ramp.startTime) / (ramp.endTime - ramp.startTime)
    return ramp.startRate + (ramp.endRate - ramp.startRate) * alpha
  }

  let delta = 0
  const points = [t0]
  if (ramp.startTime > t0 && ramp.startTime < t1) points.push(ramp.startTime)
  if (ramp.endTime > t0 && ramp.endTime < t1) points.push(ramp.endTime)
  points.push(t1)

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]
    const b = points[i + 1]
    const rA = rateAt(a)
    const rB = rateAt(b)
    delta += ((rA + rB) * 0.5) * (b - a)
  }

  return { deltaTrackSec: delta, endRate: rateAt(t1) }
}

function computeTempoMatchRate(
  fromBpm: number | null,
  toBpm: number | null,
  maxPct: number
): { rate: number; bpmDeltaPct: number | null; tempoMatched: boolean } {
  if (!fromBpm || !toBpm || fromBpm <= 0 || toBpm <= 0 || maxPct <= 0) {
    return { rate: 1, bpmDeltaPct: null, tempoMatched: false }
  }

  const multiples = [1, 0.5, 2]
  let bestRate = 1
  let bestAbsDiff = Infinity

  for (const mult of multiples) {
    const effectiveTo = toBpm * mult
    const candidateRate = fromBpm / effectiveTo
    const diff = Math.abs(candidateRate - 1)
    if (diff < bestAbsDiff) {
      bestAbsDiff = diff
      bestRate = candidateRate
    }
  }

  const maxFraction = clamp(maxPct, 0, 8) / 100
  if (bestAbsDiff <= maxFraction && bestAbsDiff > 0.0005) {
    return {
      rate: Number(bestRate.toFixed(4)),
      bpmDeltaPct: Number(((bestRate - 1) * 100).toFixed(2)),
      tempoMatched: true
    }
  }

  if (bestAbsDiff <= 0.0005) {
    return { rate: 1, bpmDeltaPct: 0, tempoMatched: true }
  }

  return {
    rate: 1,
    bpmDeltaPct: Number(((bestRate - 1) * 100).toFixed(2)),
    tempoMatched: false
  }
}

export class DualDeckEngine {
  private ctx: AudioContext | null = null
  private masterGain: GainNode | null = null
  private limiter: DynamicsCompressorNode | null = null
  private analyser: AnalyserNode | null = null
  private cueMasterGain: GainNode | null = null
  private cueStreamDest: MediaStreamAudioDestinationNode | null = null
  private cueAudioEl: SinkAudioElement | null = null
  private decks: Record<DeckId, InternalDeckState> | null = null

  private activeDeckId: DeckId = 'A'
  private crossfaderPosition = 0
  private masterVolume = 0.85
  private muted = false
  private replayGainEnabled = true
  private limiterEnabled = true
  private outputDeviceId = ''
  private cueOutputDeviceId = ''
  private cueVolume = 0.85
  private deckPfl: Record<DeckId, boolean> = { A: false, B: false }
  private cueSyncSeq = 0
  private disposed = false
  private transition: ActiveTransitionState | null = null
  private frequencyScratch: Uint8Array | null = null

  private trackEndedListeners = new Set<(track: TrackRecord, deckId: DeckId) => void>()
  private errorListeners = new Set<(error: EngineError) => void>()
  private transitionEndedListeners = new Set<(toDeck: DeckId, track: TrackRecord | null) => void>()

  onTrackEnded(listener: (track: TrackRecord, deckId: DeckId) => void): () => void {
    this.trackEndedListeners.add(listener)
    return () => {
      this.trackEndedListeners.delete(listener)
    }
  }

  onError(listener: (error: EngineError) => void): () => void {
    this.errorListeners.add(listener)
    return () => {
      this.errorListeners.delete(listener)
    }
  }

  onTransitionEnded(listener: (toDeck: DeckId, track: TrackRecord | null) => void): () => void {
    this.transitionEndedListeners.add(listener)
    return () => {
      this.transitionEndedListeners.delete(listener)
    }
  }

  private emitError(error: EngineError): void {
    for (const listener of this.errorListeners) {
      try {
        listener(error)
      } catch {
        // Ignore subscriber error
      }
    }
  }

  private emitTrackEnded(track: TrackRecord, deckId: DeckId): void {
    for (const listener of this.trackEndedListeners) {
      try {
        listener(track, deckId)
      } catch {
        // Ignore subscriber error
      }
    }
  }

  private emitTransitionEnded(toDeck: DeckId, track: TrackRecord | null): void {
    for (const listener of this.transitionEndedListeners) {
      try {
        listener(toDeck, track)
      } catch {
        // Ignore subscriber error
      }
    }
  }

  private ensureAudioGraph(): {
    ctx: AudioContext
    decks: Record<DeckId, InternalDeckState>
    masterGain: GainNode
    analyser: AnalyserNode
  } {
    if (this.disposed) {
      throw new Error('DualDeckEngine has been disposed')
    }
    if (this.ctx && this.decks && this.masterGain && this.analyser) {
      return {
        ctx: this.ctx,
        decks: this.decks,
        masterGain: this.masterGain,
        analyser: this.analyser
      }
    }

    const ctx = new AudioContext()
    const masterGain = ctx.createGain()
    masterGain.gain.setValueAtTime(this.muted ? 0 : this.masterVolume, ctx.currentTime)

    const limiter = ctx.createDynamicsCompressor()
    limiter.threshold.setValueAtTime(this.limiterEnabled ? -1 : 0, ctx.currentTime)
    limiter.knee.setValueAtTime(this.limiterEnabled ? 6 : 0, ctx.currentTime)
    limiter.ratio.setValueAtTime(this.limiterEnabled ? 12 : 1, ctx.currentTime)
    limiter.attack.setValueAtTime(0.003, ctx.currentTime)
    limiter.release.setValueAtTime(0.1, ctx.currentTime)

    const analyser = ctx.createAnalyser()
    analyser.fftSize = 2048
    analyser.smoothingTimeConstant = 0.8

    masterGain.connect(limiter)
    limiter.connect(analyser)
    analyser.connect(ctx.destination)

    const cueMasterGain = ctx.createGain()
    cueMasterGain.gain.setValueAtTime(this.cueVolume, ctx.currentTime)
    const cueStreamDest =
      typeof ctx.createMediaStreamDestination === 'function'
        ? ctx.createMediaStreamDestination()
        : null
    if (cueStreamDest) {
      cueMasterGain.connect(cueStreamDest)
    }

    const createDeck = (deckId: DeckId, initialGain: number): InternalDeckState => {
      const lowEq = ctx.createBiquadFilter()
      lowEq.type = 'lowshelf'
      lowEq.frequency.setValueAtTime(250, ctx.currentTime)
      lowEq.gain.setValueAtTime(0, ctx.currentTime)

      const midEq = ctx.createBiquadFilter()
      midEq.type = 'peaking'
      midEq.frequency.setValueAtTime(1000, ctx.currentTime)
      midEq.Q.setValueAtTime(1.0, ctx.currentTime)
      midEq.gain.setValueAtTime(0, ctx.currentTime)

      const highEq = ctx.createBiquadFilter()
      highEq.type = 'highshelf'
      highEq.frequency.setValueAtTime(4000, ctx.currentTime)
      highEq.gain.setValueAtTime(0, ctx.currentTime)

      const colorFilter = ctx.createBiquadFilter()
      colorFilter.type = 'allpass'
      colorFilter.frequency.setValueAtTime(1000, ctx.currentTime)
      colorFilter.Q.setValueAtTime(0.707, ctx.currentTime)

      const normGain = ctx.createGain()
      normGain.gain.setValueAtTime(1, ctx.currentTime)

      const channelGainNode = ctx.createGain()
      channelGainNode.gain.setValueAtTime(1, ctx.currentTime)

      const crossfadeGain = ctx.createGain()
      crossfadeGain.gain.setValueAtTime(initialGain, ctx.currentTime)

      const pflEnabled = this.deckPfl[deckId]
      const pflGain = ctx.createGain()
      pflGain.gain.setValueAtTime(pflEnabled ? 1 : 0, ctx.currentTime)

      lowEq.connect(midEq)
      midEq.connect(highEq)
      highEq.connect(colorFilter)
      colorFilter.connect(normGain)
      normGain.connect(channelGainNode)
      channelGainNode.connect(crossfadeGain)
      crossfadeGain.connect(masterGain)
      // Pre-Fade Listen (PFL) tap: post-EQ, post-filter, post-ReplayGain, pre-fader & pre-crossfader
      normGain.connect(pflGain)
      pflGain.connect(cueMasterGain)

      return {
        deckId,
        track: null,
        buffer: null,
        source: null,
        status: 'idle',
        duration: 0,
        playheadPosSec: 0,
        lastSyncAudioTime: ctx.currentTime,
        playbackRate: 1,
        rateRamp: null,
        crossfadeTargetGain: initialGain,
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
        pflEnabled,
        lowEq,
        midEq,
        highEq,
        colorFilter,
        normGain,
        channelGainNode,
        crossfadeGain,
        pflGain,
        loadController: null,
        loadSeq: 0,
        isScratching: false,
        scratchWasPlaying: false,
        scratchSource: null,
        scratchGain: null,
        lastScratchGrainMs: 0
      }
    }

    const initialGains = computeEqualPowerCrossfadeGains(this.crossfaderPosition)
    const decks: Record<DeckId, InternalDeckState> = {
      A: createDeck('A', initialGains.gainA),
      B: createDeck('B', initialGains.gainB)
    }

    this.ctx = ctx
    this.masterGain = masterGain
    this.limiter = limiter
    this.analyser = analyser
    this.cueMasterGain = cueMasterGain
    this.cueStreamDest = cueStreamDest
    this.decks = decks
    this.frequencyScratch = new Uint8Array(analyser.frequencyBinCount)

    if (this.outputDeviceId) {
      void this.applyMainOutputDevice(ctx, this.outputDeviceId)
    }
    if (this.cueOutputDeviceId && (this.deckPfl.A || this.deckPfl.B)) {
      void this.syncCueAudioElement()
    }

    return { ctx, decks, masterGain, analyser }
  }

  private async ensureRunningContext(): Promise<AudioContext> {
    const { ctx } = this.ensureAudioGraph()
    if (ctx.state === 'suspended') {
      await ctx.resume()
    }
    if (this.cueOutputDeviceId && (this.deckPfl.A || this.deckPfl.B)) {
      void this.syncCueAudioElement()
    }
    return ctx
  }

  private async applyMainOutputDevice(
    ctx: AudioContext,
    targetDeviceId: string,
    fallbackDeviceId = ''
  ): Promise<boolean> {
    const sinkCtx = ctx as SinkAudioContext
    if (typeof sinkCtx.setSinkId !== 'function') {
      if (targetDeviceId === '') {
        this.outputDeviceId = ''
        return true
      }
      this.outputDeviceId = fallbackDeviceId
      return false
    }
    try {
      await sinkCtx.setSinkId(targetDeviceId)
      this.outputDeviceId = targetDeviceId
      return true
    } catch (err) {
      if (isDeviceNotFoundError(err) && targetDeviceId !== '') {
        this.outputDeviceId = ''
        try {
          await sinkCtx.setSinkId('')
        } catch {
          // Ignore fallback sink errors
        }
      } else {
        this.outputDeviceId = fallbackDeviceId
      }
      return false
    }
  }

  private detachCueAudioElement(): void {
    if (!this.cueAudioEl) return
    try {
      this.cueAudioEl.pause()
    } catch {
      // Ignore pause errors
    }
    try {
      this.cueAudioEl.srcObject = null
    } catch {
      // Ignore detach errors
    }
  }

  private async syncCueAudioElement(fallbackDeviceId = ''): Promise<boolean> {
    const seq = ++this.cueSyncSeq
    const anyPflActive = this.deckPfl.A || this.deckPfl.B
    const shouldRun =
      !this.disposed &&
      anyPflActive &&
      this.cueOutputDeviceId.length > 0 &&
      this.cueStreamDest !== null

    if (!shouldRun) {
      this.detachCueAudioElement()
      return !anyPflActive || this.cueOutputDeviceId.length === 0
    }

    if (!this.cueAudioEl) {
      const el =
        typeof document !== 'undefined' && typeof document.createElement === 'function'
          ? (document.createElement('audio') as SinkAudioElement)
          : typeof Audio !== 'undefined'
            ? (new Audio() as SinkAudioElement)
            : null
      if (!el) {
        this.cueOutputDeviceId = fallbackDeviceId
        return false
      }
      el.muted = false
      el.volume = 1
      this.cueAudioEl = el
    }

    const audioEl = this.cueAudioEl
    if (typeof audioEl.setSinkId !== 'function') {
      this.cueOutputDeviceId = fallbackDeviceId
      this.detachCueAudioElement()
      return false
    }

    const targetSinkId = this.cueOutputDeviceId
    if (audioEl.srcObject !== this.cueStreamDest!.stream) {
      audioEl.srcObject = this.cueStreamDest!.stream
    }

    if (audioEl.sinkId !== targetSinkId) {
      try {
        await audioEl.setSinkId(targetSinkId)
      } catch (err) {
        if (seq !== this.cueSyncSeq || this.disposed) return false
        if (isDeviceNotFoundError(err)) {
          this.cueOutputDeviceId = ''
          this.detachCueAudioElement()
        } else {
          this.cueOutputDeviceId = fallbackDeviceId
          if (!fallbackDeviceId || audioEl.sinkId !== fallbackDeviceId) {
            this.detachCueAudioElement()
          }
        }
        return false
      }
    }

    if (seq !== this.cueSyncSeq || this.disposed) return false

    if (audioEl.paused) {
      try {
        await audioEl.play()
      } catch {
        // Ignore autoplay / transient play errors
      }
    }

    return seq === this.cueSyncSeq && !this.disposed
  }

  private stopScratchGrain(deck: InternalDeckState): void {
    const src = deck.scratchSource
    const gain = deck.scratchGain
    deck.scratchSource = null
    deck.scratchGain = null
    if (gain && this.ctx) {
      try {
        const now = this.ctx.currentTime
        gain.gain.cancelScheduledValues(now)
        gain.gain.setValueAtTime(gain.gain.value, now)
        gain.gain.linearRampToValueAtTime(0, now + 0.008)
      } catch {
        // Ignore ramp errors
      }
    }
    if (src) {
      src.onended = null
      try {
        src.stop(this.ctx ? this.ctx.currentTime + 0.01 : undefined)
      } catch {
        // Ignore already stopped
      }
      setTimeout(() => {
        try {
          src.disconnect()
        } catch {
          // Ignore disconnect errors
        }
        try {
          gain?.disconnect()
        } catch {
          // Ignore disconnect errors
        }
      }, 24)
    } else if (gain) {
      try {
        gain.disconnect()
      } catch {
        // Ignore disconnect errors
      }
    }
  }

  private stopAndDisconnectSource(deck: InternalDeckState): void {
    this.stopScratchGrain(deck)
    const src = deck.source
    if (!src) return
    deck.source = null
    src.onended = null
    try {
      src.stop()
    } catch {
      // Source may already be stopped
    }
    try {
      src.disconnect()
    } catch {
      // Ignore disconnect errors
    }
  }

  private applyDeckEqBand(
    deck: InternalDeckState,
    band: keyof DeckEqState,
    rampSec = 0.015
  ): void {
    if (!this.ctx) return
    const now = this.ctx.currentTime
    const node = band === 'low' ? deck.lowEq : band === 'mid' ? deck.midEq : deck.highEq
    const targetDb = deck.eqKill[band] ? -24 : deck.eq[band]
    if (rampSec <= 0) {
      resetAudioParam(node.gain, now, targetDb)
    } else {
      node.gain.setTargetAtTime(targetDb, now, rampSec)
    }
  }

  private applyDeckFilter(deck: InternalDeckState, rampSec = 0.015): void {
    if (!this.ctx) return
    const now = this.ctx.currentTime
    const spec = mapFilterValueToBiquad(deck.filterValue)
    if (deck.colorFilter.type !== spec.type) {
      deck.colorFilter.type = spec.type
    }
    if (rampSec <= 0) {
      resetAudioParam(deck.colorFilter.frequency, now, spec.frequency)
      resetAudioParam(deck.colorFilter.Q, now, spec.q)
    } else {
      deck.colorFilter.frequency.setTargetAtTime(spec.frequency, now, rampSec)
      deck.colorFilter.Q.setTargetAtTime(spec.q, now, rampSec)
    }
  }

  private applyCrossfaderPosition(position: number, now: number, smooth: boolean): void {
    if (!this.decks) return
    const clamped = Number(clamp(Number.isFinite(position) ? position : 0.5, 0, 1).toFixed(4))
    this.crossfaderPosition = clamped
    const { gainA, gainB } = computeEqualPowerCrossfadeGains(clamped)
    this.decks.A.crossfadeTargetGain = gainA
    this.decks.B.crossfadeTargetGain = gainB

    if (smooth) {
      resetAudioParam(this.decks.A.crossfadeGain.gain, now)
      resetAudioParam(this.decks.B.crossfadeGain.gain, now)
      this.decks.A.crossfadeGain.gain.setTargetAtTime(gainA, now, 0.012)
      this.decks.B.crossfadeGain.gain.setTargetAtTime(gainB, now, 0.012)
    } else {
      resetAudioParam(this.decks.A.crossfadeGain.gain, now, gainA)
      resetAudioParam(this.decks.B.crossfadeGain.gain, now, gainB)
    }
  }

  private resetDeckControlsForNewTrack(deck: InternalDeckState, track: TrackRecord): void {
    const maxDur = deck.duration > 0 ? deck.duration : track.duration
    const introCue =
      track.introCueSec !== null && Number.isFinite(track.introCueSec) && track.introCueSec > 0
        ? clamp(track.introCueSec, 0, Math.max(0, maxDur - 0.1))
        : 0
    deck.cuePointSec = Number(introCue.toFixed(3))
    deck.playbackRate = 1
    deck.rateRamp = null
    deck.loopEnabled = false
    deck.loopStartSec = null
    deck.loopEndSec = null
    deck.filterValue = 0
    deck.eqKill = { low: false, mid: false, high: false }
    this.applyDeckFilter(deck, 0)
    this.applyDeckEqBand(deck, 'low', 0)
    this.applyDeckEqBand(deck, 'mid', 0)
    this.applyDeckEqBand(deck, 'high', 0)
  }

  private cancelTransitionKeepBothDecks(): void {
    if (!this.transition || !this.decks || !this.ctx) return
    const tr = this.transition
    this.transition = null
    if (tr.timerId) {
      clearTimeout(tr.timerId)
    }

    const now = this.ctx.currentTime
    const progress =
      tr.durationSec > 0 ? clamp((now - tr.startTime) / tr.durationSec, 0, 1) : 1
    const livePos = tr.fromDeck === 'A' ? progress : 1 - progress
    this.applyCrossfaderPosition(livePos, now, true)

    for (const deck of [this.decks.A, this.decks.B]) {
      if (deck.status === 'fading-in' || deck.status === 'fading-out') {
        deck.status = deck.source ? 'playing' : deck.track ? 'paused' : 'idle'
      }
      if (tr.style === 'bass-swap') {
        if (deck.deckId === tr.toDeck && deck.eq.low < 0) {
          deck.eq.low = 0
        }
        this.applyDeckEqBand(deck, 'low', 0.02)
      }
    }
  }

  private releaseDeckBuffer(deck: InternalDeckState): void {
    this.stopAndDisconnectSource(deck)
    deck.buffer = null
    deck.track = null
    deck.duration = 0
    deck.playheadPosSec = 0
    deck.playbackRate = 1
    deck.rateRamp = null
    deck.status = 'idle'
    deck.eq = { low: 0, mid: 0, high: 0 }
    deck.eqKill = { low: false, mid: false, high: false }
    deck.filterValue = 0
    deck.cuePointSec = 0
    deck.loopEnabled = false
    deck.loopStartSec = null
    deck.loopEndSec = null
    if (this.ctx) {
      const now = this.ctx.currentTime
      resetAudioParam(deck.lowEq.gain, now, 0)
      resetAudioParam(deck.midEq.gain, now, 0)
      resetAudioParam(deck.highEq.gain, now, 0)
      this.applyDeckFilter(deck, 0)
    }
  }

  private cancelDeckLoad(deck: InternalDeckState): void {
    deck.loadSeq++
    if (deck.loadController) {
      deck.loadController.abort()
      deck.loadController = null
    }
  }

  private async loadTrackIntoDeck(
    deck: InternalDeckState,
    track: TrackRecord,
    setLoadingStatus: boolean
  ): Promise<boolean> {
    const { ctx } = this.ensureAudioGraph()
    this.cancelDeckLoad(deck)

    const seq = deck.loadSeq
    const controller = new AbortController()
    deck.loadController = controller

    if (setLoadingStatus) {
      deck.track = track
      deck.status = 'loading'
    }

    try {
      const res = await fetch(`media://track/${track.id}`, { signal: controller.signal })
      if (controller.signal.aborted || seq !== deck.loadSeq || this.disposed) {
        return false
      }

      if (res.status === 404) {
        if (typeof window !== 'undefined' && window.api?.tracks) {
          void window.api.tracks.markMissing(track.id, true).catch(() => {})
        }
        this.emitError({
          track,
          deckId: deck.deckId,
          code: 'MISSING_FILE',
          message: `Audio file missing: ${track.title}`
        })
        if (setLoadingStatus && seq === deck.loadSeq) {
          this.releaseDeckBuffer(deck)
        }
        return false
      }

      if (!res.ok) {
        this.emitError({
          track,
          deckId: deck.deckId,
          code: 'LOAD_ERROR',
          message: `Failed to load ${track.title} (HTTP ${res.status})`
        })
        if (setLoadingStatus && seq === deck.loadSeq) {
          this.releaseDeckBuffer(deck)
        }
        return false
      }

      const arrayBuffer = await res.arrayBuffer()
      if (controller.signal.aborted || seq !== deck.loadSeq || this.disposed) {
        return false
      }

      let decoded: AudioBuffer | null = await ctx.decodeAudioData(arrayBuffer)
      if (controller.signal.aborted || seq !== deck.loadSeq || this.disposed) {
        decoded = null
        return false
      }

      this.stopAndDisconnectSource(deck)
      deck.buffer = decoded
      deck.track = track
      deck.duration = decoded.duration || track.duration
      deck.playheadPosSec = 0
      deck.lastSyncAudioTime = ctx.currentTime
      deck.playbackRate = 1
      deck.rateRamp = null

      const rgDb = clamp(track.replaygainDb ?? 0, -12, 12)
      const norm = this.replayGainEnabled ? clamp(dbToLinear(rgDb), 0.25, 4.0) : 1
      deck.normalizationGain = Number(norm.toFixed(4))
      resetAudioParam(deck.normGain.gain, ctx.currentTime, norm)

      return true
    } catch (err) {
      if (controller.signal.aborted || seq !== deck.loadSeq || this.disposed) {
        return false
      }
      this.emitError({
        track,
        deckId: deck.deckId,
        code: 'DECODE_ERROR',
        message: err instanceof Error ? err.message : `Failed to decode ${track.title}`
      })
      if (setLoadingStatus && seq === deck.loadSeq) {
        this.releaseDeckBuffer(deck)
      }
      return false
    } finally {
      if (deck.loadController === controller) {
        deck.loadController = null
      }
    }
  }

  private startDeckSource(
    deck: InternalDeckState,
    offsetSec: number,
    playbackRate = 1,
    rateRamp: RateRampState | null = null
  ): void {
    if (!this.ctx || !deck.buffer || !deck.track) return

    this.stopAndDisconnectSource(deck)

    const ctx = this.ctx
    const now = ctx.currentTime
    const clampedOffset = clamp(offsetSec, 0, Math.max(0, deck.duration - 0.01))

    const source = ctx.createBufferSource()
    source.buffer = deck.buffer
    source.playbackRate.setValueAtTime(playbackRate, now)
    if (rateRamp) {
      source.playbackRate.setValueAtTime(rateRamp.startRate, rateRamp.startTime)
      source.playbackRate.linearRampToValueAtTime(rateRamp.endRate, rateRamp.endTime)
    }

    if (
      deck.loopEnabled &&
      deck.loopStartSec !== null &&
      deck.loopEndSec !== null &&
      deck.loopEndSec > deck.loopStartSec
    ) {
      source.loop = true
      source.loopStart = deck.loopStartSec
      source.loopEnd = deck.loopEndSec
    }

    source.connect(deck.lowEq)

    const startedTrack = deck.track
    source.onended = () => {
      if (deck.source !== source) return
      this.stopAndDisconnectSource(deck)
      deck.playheadPosSec = deck.duration
      deck.rateRamp = null
      deck.playbackRate = 1
      deck.status = 'idle'
      deck.buffer = null
      if (!this.disposed) {
        this.emitTrackEnded(startedTrack, deck.deckId)
      }
    }

    deck.source = source
    deck.playheadPosSec = clampedOffset
    deck.lastSyncAudioTime = now
    deck.playbackRate = playbackRate
    deck.rateRamp = rateRamp

    source.start(now, clampedOffset)
  }

  private syncDeckPlayhead(deck: InternalDeckState): void {
    if (!this.ctx) return
    if (
      deck.status !== 'playing' &&
      deck.status !== 'fading-in' &&
      deck.status !== 'fading-out'
    ) {
      return
    }
    if (this.ctx.state !== 'running') {
      deck.lastSyncAudioTime = this.ctx.currentTime
      return
    }

    const now = this.ctx.currentTime
    const { deltaTrackSec, endRate } = integrateRateOverInterval(
      deck.lastSyncAudioTime,
      now,
      deck.playbackRate,
      deck.rateRamp
    )

    let nextPos = deck.playheadPosSec + deltaTrackSec
    if (
      deck.loopEnabled &&
      deck.loopStartSec !== null &&
      deck.loopEndSec !== null &&
      deck.loopEndSec > deck.loopStartSec &&
      nextPos >= deck.loopEndSec
    ) {
      const loopLen = deck.loopEndSec - deck.loopStartSec
      nextPos = deck.loopStartSec + ((nextPos - deck.loopStartSec) % loopLen)
    }

    deck.playheadPosSec = clamp(nextPos, 0, deck.duration)
    deck.lastSyncAudioTime = now
    deck.playbackRate = endRate

    if (deck.rateRamp && now >= deck.rateRamp.endTime) {
      deck.rateRamp = null
      deck.playbackRate = 1
    }
  }

  private finalizeTransition(): void {
    if (!this.transition || !this.decks || !this.ctx) return
    const tr = this.transition
    this.transition = null
    if (tr.timerId) {
      clearTimeout(tr.timerId)
    }

    const fromDeck = this.decks[tr.fromDeck]
    const toDeck = this.decks[tr.toDeck]
    const now = this.ctx.currentTime

    // Release outgoing deck source & AudioBuffer immediately
    resetAudioParam(fromDeck.crossfadeGain.gain, now, 0)
    fromDeck.crossfadeTargetGain = 0
    this.releaseDeckBuffer(fromDeck)

    // Ensure incoming deck is cleanly settled at full gain and nominal EQ
    resetAudioParam(toDeck.crossfadeGain.gain, now, 1)
    toDeck.crossfadeTargetGain = 1
    this.crossfaderPosition = tr.toDeck === 'A' ? 0 : 1

    if (tr.style === 'bass-swap') {
      toDeck.eq.low = 0
      toDeck.eqKill.low = false
      resetAudioParam(toDeck.lowEq.gain, now, 0)
    }

    if (toDeck.status === 'fading-in') {
      toDeck.status = 'playing'
    }

    this.emitTransitionEnded(tr.toDeck, toDeck.track)
  }

  private syncTransition(): void {
    if (!this.transition || !this.ctx) return
    if (this.ctx.currentTime >= this.transition.startTime + this.transition.durationSec) {
      this.finalizeTransition()
    }
  }

  async playTrackImmediate(track: TrackRecord, offsetSec = 0): Promise<boolean> {
    if (this.disposed) return false
    const ctx = await this.ensureRunningContext()
    const decks = this.decks!

    // Cancel any active transition immediately
    if (this.transition) {
      this.finalizeTransition()
    }

    const targetDeckId = this.activeDeckId
    const standbyDeckId: DeckId = targetDeckId === 'A' ? 'B' : 'A'
    const targetDeck = decks[targetDeckId]
    const standbyDeck = decks[standbyDeckId]

    // Ensure standby is completely quiet and released if it had an old buffer
    this.cancelDeckLoad(standbyDeck)
    resetAudioParam(standbyDeck.crossfadeGain.gain, ctx.currentTime, 0)
    standbyDeck.crossfadeTargetGain = 0
    if (standbyDeck.source || standbyDeck.buffer) {
      this.releaseDeckBuffer(standbyDeck)
    }

    // Reuse already-decoded buffer if playing the exact same track on targetDeck
    const alreadyLoaded = targetDeck.track?.id === track.id && targetDeck.buffer !== null
    if (!alreadyLoaded) {
      const ok = await this.loadTrackIntoDeck(targetDeck, track, true)
      if (!ok) return false
      this.resetDeckControlsForNewTrack(targetDeck, track)
    }

    const now = ctx.currentTime
    this.applyCrossfaderPosition(targetDeckId === 'A' ? 0 : 1, now, false)
    this.applyDeckEqBand(targetDeck, 'low', 0)
    this.applyDeckEqBand(targetDeck, 'mid', 0)
    this.applyDeckEqBand(targetDeck, 'high', 0)
    this.applyDeckFilter(targetDeck, 0)

    targetDeck.status = 'playing'
    this.startDeckSource(targetDeck, offsetSec, 1, null)
    return true
  }

  async preloadStandby(track: TrackRecord): Promise<boolean> {
    if (this.disposed) return false
    const { decks } = this.ensureAudioGraph()
    const standbyId: DeckId = this.activeDeckId === 'A' ? 'B' : 'A'
    const standbyDeck = decks[standbyId]

    if (standbyDeck.track?.id === track.id && standbyDeck.buffer !== null) {
      return true
    }
    if (
      standbyDeck.status === 'playing' ||
      standbyDeck.status === 'fading-out' ||
      standbyDeck.status === 'fading-in'
    ) {
      return false
    }

    const ok = await this.loadTrackIntoDeck(standbyDeck, track, false)
    if (ok) {
      this.resetDeckControlsForNewTrack(standbyDeck, track)
      standbyDeck.status = 'idle'
    }
    return ok
  }

  async crossfadeTo(targetTrack: TrackRecord, options: CrossfadeOptions): Promise<boolean> {
    if (this.disposed) return false
    const ctx = await this.ensureRunningContext()
    const decks = this.decks!

    const currentActive = decks[this.activeDeckId]
    this.syncDeckPlayhead(currentActive)

    // If nothing is currently loaded/playing, start immediately
    if (!currentActive.track || !currentActive.buffer || currentActive.status === 'idle') {
      return this.playTrackImmediate(targetTrack, options.startOffsetSec ?? 0)
    }

    // If a previous transition is still running, finish it first so decks swap cleanly
    if (this.transition) {
      this.finalizeTransition()
    }

    const fromDeckId = this.activeDeckId
    const toDeckId: DeckId = fromDeckId === 'A' ? 'B' : 'A'
    const fromDeck = decks[fromDeckId]
    const toDeck = decks[toDeckId]

    const alreadyPreloaded = toDeck.track?.id === targetTrack.id && toDeck.buffer !== null
    if (!alreadyPreloaded) {
      const ok = await this.loadTrackIntoDeck(toDeck, targetTrack, true)
      if (!ok) {
        return false
      }
    }
    this.resetDeckControlsForNewTrack(toDeck, targetTrack)

    // Resume fromDeck if it was paused so crossfade actually mixes out smoothly
    if (fromDeck.status === 'paused' && fromDeck.buffer) {
      this.startDeckSource(fromDeck, fromDeck.playheadPosSec, fromDeck.playbackRate, fromDeck.rateRamp)
    }

    this.syncDeckPlayhead(fromDeck)
    const now = ctx.currentTime
    const startOffset = clamp(options.startOffsetSec ?? 0, 0, Math.max(0, toDeck.duration - 0.5))

    let mixDuration = options.style === 'quick-cut' ? 0.5 : Math.max(0.5, options.durationSec)
    const incomingAvailable = Math.max(0.25, toDeck.duration - startOffset)
    const outgoingRemaining = Math.max(0.25, fromDeck.duration - fromDeck.playheadPosSec)
    mixDuration = Math.min(mixDuration, incomingAvailable, outgoingRemaining)
    mixDuration = Math.max(0.2, mixDuration)

    // Tempo match during overlap + 6s post-mix glide back to 1.0
    const tempoMatchEnabled = options.tempoMatchEnabled ?? true
    const maxPct = options.tempoMatchMaxPct ?? 8
    const tempoInfo = tempoMatchEnabled
      ? computeTempoMatchRate(fromDeck.track?.bpm ?? null, targetTrack.bpm, maxPct)
      : { rate: 1, bpmDeltaPct: null, tempoMatched: false }

    const initialToRate = tempoInfo.tempoMatched ? tempoInfo.rate : 1
    let rateRamp: RateRampState | null = null
    if (tempoInfo.tempoMatched && Math.abs(initialToRate - 1) > 0.0005) {
      const glideStart = now + mixDuration
      const glideEnd = glideStart + 6.0
      rateRamp = {
        startTime: glideStart,
        endTime: glideEnd,
        startRate: initialToRate,
        endRate: 1.0
      }
    }

    // Schedule crossfade gains (64-pt Equal-Power curve)
    resetAudioParam(fromDeck.crossfadeGain.gain, now)
    fromDeck.crossfadeGain.gain.setValueCurveAtTime(EQUAL_POWER_CURVES.outCurve, now, mixDuration)
    fromDeck.crossfadeTargetGain = 0

    resetAudioParam(toDeck.crossfadeGain.gain, now)
    toDeck.crossfadeGain.gain.setValueCurveAtTime(EQUAL_POWER_CURVES.inCurve, now, mixDuration)
    toDeck.crossfadeTargetGain = 1

    const fromInitialLow = fromDeck.eqKill.low ? -24 : fromDeck.eq.low
    resetAudioParam(toDeck.midEq.gain, now, 0)
    resetAudioParam(toDeck.highEq.gain, now, 0)
    toDeck.eq = { low: 0, mid: 0, high: 0 }
    toDeck.eqKill = { low: false, mid: false, high: false }

    if (options.style === 'bass-swap') {
      const t40 = now + mixDuration * 0.4
      const t60 = now + mixDuration * 0.6

      resetAudioParam(fromDeck.lowEq.gain, now, fromInitialLow)
      fromDeck.lowEq.gain.setValueAtTime(fromInitialLow, t40)
      fromDeck.lowEq.gain.linearRampToValueAtTime(-24, t60)

      resetAudioParam(toDeck.lowEq.gain, now, -24)
      toDeck.lowEq.gain.setValueAtTime(-24, t40)
      toDeck.lowEq.gain.linearRampToValueAtTime(0, t60)
      toDeck.eq.low = -24
    } else {
      resetAudioParam(toDeck.lowEq.gain, now, 0)
    }

    fromDeck.status = 'fading-out'
    toDeck.status = 'fading-in'
    this.activeDeckId = toDeckId

    this.startDeckSource(toDeck, startOffset, initialToRate, rateRamp)

    const harm = getCamelotCompatibility(fromDeck.track?.camelotKey ?? null, targetTrack.camelotKey)
    const keyLabel =
      fromDeck.track?.camelotKey && targetTrack.camelotKey
        ? `${fromDeck.track.camelotKey} → ${targetTrack.camelotKey} (${harm.relation})`
        : targetTrack.camelotKey ?? null

    const timerId = setTimeout(() => {
      if (!this.disposed) {
        this.finalizeTransition()
      }
    }, Math.ceil((mixDuration + 0.05) * 1000))

    this.transition = {
      active: true,
      style: options.style,
      startTime: now,
      durationSec: mixDuration,
      fromDeck: fromDeckId,
      toDeck: toDeckId,
      bpmDeltaPct: tempoInfo.bpmDeltaPct,
      tempoMatched: tempoInfo.tempoMatched,
      keyCompatibilityLabel: keyLabel,
      fromInitialLowEq: fromInitialLow,
      timerId
    }

    return true
  }

  async loadTrackToDeck(
    deckId: DeckId,
    track: TrackRecord,
    options?: { autoplay?: boolean }
  ): Promise<boolean> {
    if (this.disposed) return false
    const { ctx, decks } = this.ensureAudioGraph()
    const deck = decks[deckId]
    const otherDeckId: DeckId = deckId === 'A' ? 'B' : 'A'
    const otherDeck = decks[otherDeckId]

    // Cancel any active automated transition without stopping the opposite deck
    if (
      this.transition &&
      (this.transition.fromDeck === deckId || this.transition.toDeck === deckId)
    ) {
      this.cancelTransitionKeepBothDecks()
    }

    const otherWasActive =
      otherDeck.status === 'playing' ||
      otherDeck.status === 'fading-in' ||
      otherDeck.status === 'fading-out'
    const bothWereIdle = !otherWasActive && !otherDeck.track && !deck.track

    const ok = await this.loadTrackIntoDeck(deck, track, true)
    if (!ok) return false

    this.resetDeckControlsForNewTrack(deck, track)

    const autoplay = Boolean(options?.autoplay)
    const otherStillActive =
      otherDeck.status === 'playing' ||
      otherDeck.status === 'fading-in' ||
      otherDeck.status === 'fading-out'

    if ((autoplay && !otherStillActive) || (!otherStillActive && bothWereIdle)) {
      this.applyCrossfaderPosition(deckId === 'A' ? 0 : 1, ctx.currentTime, false)
      this.activeDeckId = deckId
    }

    if (autoplay) {
      await this.ensureRunningContext()
      deck.status = 'playing'
      this.startDeckSource(deck, 0, deck.playbackRate, null)
    } else {
      deck.status = 'idle'
    }

    return true
  }

  unloadDeck(deckId: DeckId): void {
    if (this.disposed || !this.decks) return
    const deck = this.decks[deckId]

    if (
      this.transition &&
      (this.transition.fromDeck === deckId || this.transition.toDeck === deckId)
    ) {
      this.cancelTransitionKeepBothDecks()
    }

    this.cancelDeckLoad(deck)
    this.releaseDeckBuffer(deck)

    const otherDeckId: DeckId = deckId === 'A' ? 'B' : 'A'
    if (this.activeDeckId === deckId && this.decks[otherDeckId].track) {
      this.activeDeckId = otherDeckId
    }
  }

  async toggleDeckPlayPause(deckId: DeckId): Promise<boolean> {
    if (this.disposed) return false
    const ctx = await this.ensureRunningContext()
    const decks = this.decks!
    const deck = decks[deckId]

    if (
      this.transition &&
      (this.transition.fromDeck === deckId || this.transition.toDeck === deckId)
    ) {
      this.cancelTransitionKeepBothDecks()
    }

    if (
      deck.status === 'playing' ||
      deck.status === 'fading-in' ||
      deck.status === 'fading-out'
    ) {
      this.syncDeckPlayhead(deck)
      this.stopAndDisconnectSource(deck)
      deck.status = 'paused'
      return false
    }

    if (!deck.track) return false

    if (!deck.buffer) {
      const ok = await this.loadTrackIntoDeck(deck, deck.track, true)
      if (!ok) return false
    }

    const maxDur = deck.duration > 0 ? deck.duration : deck.track.duration
    const startOffset =
      deck.playheadPosSec >= Math.max(0, maxDur - 0.05) ? 0 : deck.playheadPosSec

    const otherDeckId: DeckId = deckId === 'A' ? 'B' : 'A'
    const otherDeck = decks[otherDeckId]
    const otherActive =
      otherDeck.status === 'playing' ||
      otherDeck.status === 'fading-in' ||
      otherDeck.status === 'fading-out'

    if (!otherActive && !otherDeck.track) {
      this.applyCrossfaderPosition(deckId === 'A' ? 0 : 1, ctx.currentTime, false)
      this.activeDeckId = deckId
    }

    deck.status = 'playing'
    this.startDeckSource(deck, startOffset, deck.playbackRate, deck.rateRamp)
    return true
  }

  seekDeck(deckId: DeckId, timeSec: number): void {
    if (this.disposed || !this.decks) return
    const deck = this.decks[deckId]
    if (!deck.track) return

    if (
      this.transition &&
      (this.transition.fromDeck === deckId || this.transition.toDeck === deckId)
    ) {
      this.cancelTransitionKeepBothDecks()
    }

    const maxDur = deck.duration > 0 ? deck.duration : deck.track.duration
    const clamped = clamp(Number.isFinite(timeSec) ? timeSec : 0, 0, Math.max(0, maxDur - 0.05))
    deck.playheadPosSec = clamped
    if (this.ctx) {
      deck.lastSyncAudioTime = this.ctx.currentTime
    }

    // If loop is enabled and user seeks past the current loop end, shift the loop window to the new spot
    if (deck.loopEnabled && deck.loopEndSec !== null && clamped >= deck.loopEndSec) {
      const win = computeLoopWindow(clamped, deck.track.bpm, deck.loopBeats, maxDur)
      if (win.endSec > win.startSec) {
        deck.loopStartSec = win.startSec
        deck.loopEndSec = win.endSec
      }
    }

    if (
      deck.buffer &&
      (deck.status === 'playing' ||
        deck.status === 'fading-in' ||
        deck.status === 'fading-out')
    ) {
      deck.status = 'playing'
      this.startDeckSource(deck, clamped, deck.playbackRate, deck.rateRamp)
    }
  }

  startDeckScratch(deckId: DeckId): void {
    if (this.disposed || !this.decks) return
    const deck = this.decks[deckId]
    if (!deck.track) return

    void this.ensureRunningContext()

    if (
      this.transition &&
      (this.transition.fromDeck === deckId || this.transition.toDeck === deckId)
    ) {
      this.cancelTransitionKeepBothDecks()
    }

    const wasPlaying =
      deck.status === 'playing' ||
      deck.status === 'fading-in' ||
      deck.status === 'fading-out'

    if (wasPlaying) {
      this.syncDeckPlayhead(deck)
    }
    this.stopAndDisconnectSource(deck)

    deck.isScratching = true
    deck.scratchWasPlaying = wasPlaying
    deck.status = 'paused'
    if (this.ctx) {
      deck.lastSyncAudioTime = this.ctx.currentTime
    }
  }

  scratchDeck(deckId: DeckId, deltaSec: number, velocityRatio = 1): void {
    if (this.disposed || !this.decks) return
    const deck = this.decks[deckId]
    if (!deck.track || !Number.isFinite(deltaSec)) return

    if (!deck.isScratching) {
      this.startDeckScratch(deckId)
    }

    const maxDur = deck.duration > 0 ? deck.duration : deck.track.duration
    if (maxDur <= 0) return

    const prevPos = deck.playheadPosSec
    const nextPos = clamp(prevPos + deltaSec, 0, Math.max(0, maxDur - 0.02))
    deck.playheadPosSec = nextPos
    if (this.ctx) {
      deck.lastSyncAudioTime = this.ctx.currentTime
    }

    // Play a short click-free forward or reversed vinyl scratch grain from the decoded AudioBuffer
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now()
    if (
      !deck.buffer ||
      !this.ctx ||
      this.ctx.state !== 'running' ||
      Math.abs(deltaSec) < 0.0015 ||
      nowMs - deck.lastScratchGrainMs < 24
    ) {
      return
    }
    deck.lastScratchGrainMs = nowMs

    const ctx = this.ctx
    const buffer = deck.buffer
    const sampleRate = buffer.sampleRate
    const isReverse = deltaSec < 0
    const grainSec = clamp(Math.max(0.05, Math.abs(deltaSec) * 1.4), 0.045, 0.095)
    const grainFrames = Math.max(128, Math.floor(grainSec * sampleRate))
    const totalFrames = buffer.length
    if (totalFrames <= 128) return

    const startFrame = clamp(
      isReverse
        ? Math.floor(nextPos * sampleRate)
        : Math.floor(prevPos * sampleRate),
      0,
      Math.max(0, totalFrames - grainFrames)
    )
    const actualFrames = Math.min(grainFrames, totalFrames - startFrame)
    if (actualFrames < 64) return

    try {
      const grainBuffer = ctx.createBuffer(buffer.numberOfChannels, actualFrames, sampleRate)
      const fadeFrames = Math.min(Math.floor(sampleRate * 0.004), Math.floor(actualFrames / 4))

      for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
        const srcData = buffer.getChannelData(ch)
        const dstData = grainBuffer.getChannelData(ch)
        if (isReverse) {
          for (let i = 0; i < actualFrames; i++) {
            dstData[i] = srcData[startFrame + actualFrames - 1 - i]
          }
        } else {
          dstData.set(srcData.subarray(startFrame, startFrame + actualFrames))
        }
        // Smooth short edge fade to prevent clicks/pops
        for (let i = 0; i < fadeFrames; i++) {
          const env = i / fadeFrames
          dstData[i] *= env
          dstData[actualFrames - 1 - i] *= env
        }
      }

      this.stopScratchGrain(deck)

      const grainSrc = ctx.createBufferSource()
      grainSrc.buffer = grainBuffer
      const absVel = Number.isFinite(velocityRatio) ? Math.abs(velocityRatio) : 1
      grainSrc.playbackRate.setValueAtTime(clamp(absVel, 0.35, 2.6), ctx.currentTime)

      const grainGain = ctx.createGain()
      grainGain.gain.setValueAtTime(0.92, ctx.currentTime)

      grainSrc.connect(grainGain)
      grainGain.connect(deck.lowEq)

      grainSrc.onended = () => {
        if (deck.scratchSource === grainSrc) {
          deck.scratchSource = null
          deck.scratchGain = null
        }
        try {
          grainSrc.disconnect()
          grainGain.disconnect()
        } catch {
          // Ignore cleanup errors
        }
      }

      deck.scratchSource = grainSrc
      deck.scratchGain = grainGain
      grainSrc.start(ctx.currentTime)
    } catch {
      // Ignore transient Web Audio grain errors
    }
  }

  endDeckScratch(deckId: DeckId): void {
    if (this.disposed || !this.decks) return
    const deck = this.decks[deckId]
    if (!deck.isScratching) return

    this.stopScratchGrain(deck)
    const shouldResume = deck.scratchWasPlaying
    deck.isScratching = false
    deck.scratchWasPlaying = false

    if (shouldResume && deck.track && deck.buffer) {
      const maxDur = deck.duration > 0 ? deck.duration : deck.track.duration
      const resumeOffset = clamp(deck.playheadPosSec, 0, Math.max(0, maxDur - 0.05))
      deck.status = 'playing'
      this.startDeckSource(deck, resumeOffset, deck.playbackRate, deck.rateRamp)
    } else {
      deck.status = deck.track ? 'paused' : 'idle'
    }
  }

  setDeckPlaybackRate(deckId: DeckId, rate: number): void {
    if (this.disposed) return
    const clampedRate = Number(clamp(Number.isFinite(rate) ? rate : 1, 0.88, 1.12).toFixed(4))
    const { ctx, decks } = this.ensureAudioGraph()
    const deck = decks[deckId]
    this.syncDeckPlayhead(deck)
    deck.rateRamp = null
    deck.playbackRate = clampedRate
    if (deck.source) {
      resetAudioParam(deck.source.playbackRate, ctx.currentTime, clampedRate)
    }
  }

  nudgeDeckPlaybackRate(deckId: DeckId, delta: number): void {
    if (this.disposed || !Number.isFinite(delta)) return
    const { decks } = this.ensureAudioGraph()
    const deck = decks[deckId]
    this.syncDeckPlayhead(deck)
    this.setDeckPlaybackRate(deckId, deck.playbackRate + delta)
  }

  syncDeckBpm(deckId: DeckId): void {
    if (this.disposed || !this.decks) return
    const deck = this.decks[deckId]
    const other = this.decks[deckId === 'A' ? 'B' : 'A']
    const sourceBpm = deck.track?.bpm ?? null
    const otherBpm = other.track?.bpm ?? null
    if (!sourceBpm || !otherBpm || sourceBpm <= 0 || otherBpm <= 0) return
    this.syncDeckPlayhead(other)
    const targetEffectiveBpm = otherBpm * other.playbackRate
    const syncedRate = computeSyncRate(sourceBpm, targetEffectiveBpm, 12)
    this.setDeckPlaybackRate(deckId, syncedRate)
  }

  setDeckCuePoint(deckId: DeckId, sec?: number): void {
    if (this.disposed || !this.decks) return
    const deck = this.decks[deckId]
    if (!deck.track) return
    this.syncDeckPlayhead(deck)
    const raw = sec !== undefined && Number.isFinite(sec) ? sec : deck.playheadPosSec
    const maxDur = deck.duration > 0 ? deck.duration : deck.track.duration
    deck.cuePointSec = Number(clamp(raw, 0, Math.max(0, maxDur - 0.05)).toFixed(3))
  }

  jumpToDeckCue(deckId: DeckId): void {
    if (this.disposed || !this.decks) return
    const deck = this.decks[deckId]
    if (!deck.track) return
    this.seekDeck(deckId, deck.cuePointSec)
  }

  setDeckLoop(deckId: DeckId, enabled: boolean, beats?: LoopBeats): void {
    if (this.disposed) return
    const { decks } = this.ensureAudioGraph()
    const deck = decks[deckId]
    this.syncDeckPlayhead(deck)

    if (beats !== undefined) {
      deck.loopBeats = beats
    }

    if (!enabled || !deck.track) {
      deck.loopEnabled = false
      deck.loopStartSec = null
      deck.loopEndSec = null
      if (deck.source) {
        deck.source.loop = false
        deck.source.loopStart = 0
        deck.source.loopEnd = 0
      }
      return
    }

    const maxDur = deck.duration > 0 ? deck.duration : deck.track.duration
    if (maxDur <= 0.1) return

    const win = computeLoopWindow(deck.playheadPosSec, deck.track.bpm, deck.loopBeats, maxDur)
    if (win.endSec <= win.startSec) return

    deck.loopEnabled = true
    deck.loopStartSec = win.startSec
    deck.loopEndSec = win.endSec

    if (deck.source) {
      deck.source.loop = true
      deck.source.loopStart = win.startSec
      deck.source.loopEnd = win.endSec
      if (deck.playheadPosSec >= win.endSec - 0.02 || deck.playheadPosSec < win.startSec - 0.02) {
        this.startDeckSource(deck, win.startSec, deck.playbackRate, deck.rateRamp)
      }
    }
  }

  setDeckLoopBeats(deckId: DeckId, beats: LoopBeats): void {
    if (this.disposed) return
    const { decks } = this.ensureAudioGraph()
    const deck = decks[deckId]
    deck.loopBeats = beats

    if (!deck.loopEnabled || !deck.track) return

    this.syncDeckPlayhead(deck)
    const maxDur = deck.duration > 0 ? deck.duration : deck.track.duration
    if (maxDur <= 0.1) return

    const anchor = deck.loopStartSec ?? deck.playheadPosSec
    const win = computeLoopWindow(anchor, deck.track.bpm, beats, maxDur)
    if (win.endSec <= win.startSec) return

    deck.loopStartSec = win.startSec
    deck.loopEndSec = win.endSec

    if (deck.source) {
      deck.source.loop = true
      deck.source.loopStart = win.startSec
      deck.source.loopEnd = win.endSec
      if (deck.playheadPosSec >= win.endSec - 0.02) {
        this.startDeckSource(deck, win.startSec, deck.playbackRate, deck.rateRamp)
      }
    }
  }

  setDeckChannelGain(deckId: DeckId, gain: number): void {
    if (this.disposed) return
    const clamped = Number(clamp(Number.isFinite(gain) ? gain : 1, 0, 1).toFixed(4))
    const { ctx, decks } = this.ensureAudioGraph()
    const deck = decks[deckId]
    deck.channelGain = clamped
    deck.channelGainNode.gain.setTargetAtTime(clamped, ctx.currentTime, 0.015)
  }

  setDeckFilter(deckId: DeckId, value: number): void {
    if (this.disposed) return
    const clamped = Number(clamp(Number.isFinite(value) ? value : 0, -1, 1).toFixed(3))
    const { decks } = this.ensureAudioGraph()
    const deck = decks[deckId]
    deck.filterValue = clamped
    this.applyDeckFilter(deck, 0.015)
  }

  setDeckEqKill(deckId: DeckId, band: keyof DeckEqState, killed: boolean): void {
    if (this.disposed) return
    const { decks } = this.ensureAudioGraph()
    const deck = decks[deckId]
    deck.eqKill[band] = killed
    this.applyDeckEqBand(deck, band, 0.01)
  }

  resetDeckEq(deckId: DeckId): void {
    if (this.disposed) return
    const { decks } = this.ensureAudioGraph()
    const deck = decks[deckId]
    deck.eq = { low: 0, mid: 0, high: 0 }
    deck.eqKill = { low: false, mid: false, high: false }
    this.applyDeckEqBand(deck, 'low', 0.015)
    this.applyDeckEqBand(deck, 'mid', 0.015)
    this.applyDeckEqBand(deck, 'high', 0.015)
  }

  setManualCrossfader(position: number): void {
    if (this.disposed) return
    const clamped = clamp(Number.isFinite(position) ? position : 0.5, 0, 1)
    const { ctx, decks } = this.ensureAudioGraph()

    if (this.transition) {
      this.cancelTransitionKeepBothDecks()
    }

    this.applyCrossfaderPosition(clamped, ctx.currentTime, true)

    const preferredDeck: DeckId = clamped >= 0.5 ? 'B' : 'A'
    if (decks[preferredDeck].track !== null) {
      this.activeDeckId = preferredDeck
    }
  }

  async pause(): Promise<void> {
    if (this.disposed || !this.ctx || !this.decks) return

    if (this.transition) {
      this.syncDeckPlayhead(this.decks.A)
      this.syncDeckPlayhead(this.decks.B)
      if (this.transition.timerId) {
        clearTimeout(this.transition.timerId)
        this.transition.timerId = null
      }
      if (this.ctx.state === 'running') {
        await this.ctx.suspend()
      }
      return
    }

    const active = this.decks[this.activeDeckId]
    const other = this.decks[this.activeDeckId === 'A' ? 'B' : 'A']
    if (active.status === 'playing') {
      this.syncDeckPlayhead(active)
      this.stopAndDisconnectSource(active)
      active.status = 'paused'
    } else if (other.status === 'playing') {
      this.syncDeckPlayhead(other)
      this.stopAndDisconnectSource(other)
      other.status = 'paused'
    }
  }

  async resume(): Promise<void> {
    if (this.disposed || !this.ctx || !this.decks) return

    if (this.transition) {
      if (this.ctx.state === 'suspended') {
        await this.ctx.resume()
      }
      const remainingMs = Math.max(
        20,
        (this.transition.startTime + this.transition.durationSec - this.ctx.currentTime) * 1000 + 30
      )
      this.decks.A.lastSyncAudioTime = this.ctx.currentTime
      this.decks.B.lastSyncAudioTime = this.ctx.currentTime
      this.transition.timerId = setTimeout(() => {
        if (!this.disposed) {
          this.finalizeTransition()
        }
      }, remainingMs)
      return
    }

    await this.ensureRunningContext()
    const active = this.decks[this.activeDeckId]
    if ((active.status === 'paused' || active.status === 'idle') && active.buffer && active.track) {
      active.status = 'playing'
      this.startDeckSource(active, active.playheadPosSec, active.playbackRate, active.rateRamp)
    }
  }

  seek(positionSec: number): void {
    if (this.disposed || !this.decks) return
    const active = this.decks[this.activeDeckId]
    if (!active.buffer || !active.track) return

    const wasPausedDuringTransition = Boolean(this.transition && this.ctx?.state === 'suspended')
    if (this.transition) {
      this.finalizeTransition()
      if (this.ctx?.state === 'suspended') {
        void this.ctx.resume()
      }
      if (wasPausedDuringTransition) {
        active.status = 'paused'
      }
    }

    const clamped = clamp(positionSec, 0, Math.max(0, active.duration - 0.05))
    active.playheadPosSec = clamped

    if (active.status === 'playing' || active.status === 'fading-in') {
      active.status = 'playing'
      this.startDeckSource(active, clamped, active.playbackRate, active.rateRamp)
    }
  }

  setMasterVolume(volume: number): void {
    this.masterVolume = clamp(volume, 0, 1)
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.masterVolume, now, 0.015)
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.masterVolume, now, 0.015)
    }
  }

  setDeckEq(deckId: DeckId, band: keyof DeckEqState, gainDb: number): void {
    if (this.disposed) return
    const clampedDb = clamp(gainDb, -24, 12)
    const { decks } = this.ensureAudioGraph()
    const deck = decks[deckId]
    deck.eq[band] = clampedDb
    this.applyDeckEqBand(deck, band, 0.015)
  }

  resetAllDeckEq(): void {
    if (this.disposed || !this.decks) return
    this.resetDeckEq('A')
    this.resetDeckEq('B')
  }

  setReplayGainEnabled(enabled: boolean): void {
    this.replayGainEnabled = enabled
    if (!this.ctx || !this.decks) return
    const now = this.ctx.currentTime
    for (const deck of [this.decks.A, this.decks.B]) {
      const rgDb = clamp(deck.track?.replaygainDb ?? 0, -12, 12)
      const norm =
        enabled && deck.track ? clamp(dbToLinear(rgDb), 0.25, 4.0) : 1
      deck.normalizationGain = Number(norm.toFixed(4))
      deck.normGain.gain.setTargetAtTime(norm, now, 0.02)
    }
  }

  setLimiterEnabled(enabled: boolean): void {
    this.limiterEnabled = enabled
    if (!this.ctx || !this.limiter) return
    const now = this.ctx.currentTime
    this.limiter.threshold.setTargetAtTime(enabled ? -1 : 0, now, 0.015)
    this.limiter.knee.setTargetAtTime(enabled ? 6 : 0, now, 0.015)
    this.limiter.ratio.setTargetAtTime(enabled ? 12 : 1, now, 0.015)
  }

  isSinkIdSupported(): boolean {
    if (this.ctx && typeof (this.ctx as SinkAudioContext).setSinkId === 'function') {
      return true
    }
    if (this.cueAudioEl && typeof this.cueAudioEl.setSinkId === 'function') {
      return true
    }
    return isAudioSinkIdSupported()
  }

  getOutputDeviceId(): string {
    return this.outputDeviceId
  }

  getCueOutputDeviceId(): string {
    return this.cueOutputDeviceId
  }

  getCueVolume(): number {
    return this.cueVolume
  }

  async setOutputDevice(deviceId: string): Promise<boolean> {
    if (this.disposed) return false
    const prevId = this.outputDeviceId
    const nextId = typeof deviceId === 'string' ? deviceId.trim() : ''

    if (!this.ctx) {
      if (nextId === '') {
        this.outputDeviceId = ''
        return true
      }
      if (!isMainSinkIdSupported()) {
        this.outputDeviceId = prevId
        return false
      }
      this.outputDeviceId = nextId
      return true
    }

    this.outputDeviceId = nextId
    return this.applyMainOutputDevice(this.ctx, nextId, prevId)
  }

  setDeckPfl(deckId: DeckId, enabled: boolean): void {
    if (this.disposed) return
    const nextEnabled = Boolean(enabled)
    this.deckPfl[deckId] = nextEnabled

    if (this.decks && this.ctx) {
      const deck = this.decks[deckId]
      deck.pflEnabled = nextEnabled
      deck.pflGain.gain.setTargetAtTime(nextEnabled ? 1 : 0, this.ctx.currentTime, 0.012)
      void this.syncCueAudioElement()
    }
  }

  async setCueOutputDevice(deviceId: string): Promise<boolean> {
    if (this.disposed) return false
    const prevId = this.cueOutputDeviceId
    const nextId = typeof deviceId === 'string' ? deviceId.trim() : ''

    if (nextId === '') {
      this.cueOutputDeviceId = ''
      await this.syncCueAudioElement('')
      return true
    }

    if (this.cueStreamDest && (this.deckPfl.A || this.deckPfl.B)) {
      this.cueOutputDeviceId = nextId
      return this.syncCueAudioElement(prevId)
    }

    if (!isCueSinkIdSupported()) {
      this.cueOutputDeviceId = prevId
      return false
    }

    this.cueOutputDeviceId = nextId
    return true
  }

  setCueVolume(volume: number): void {
    const clamped = clamp(Number.isFinite(volume) ? volume : 0.85, 0, 1)
    this.cueVolume = clamped
    if (this.ctx && this.cueMasterGain) {
      this.cueMasterGain.gain.setTargetAtTime(clamped, this.ctx.currentTime, 0.015)
    }
  }

  getActiveDeckId(): DeckId {
    return this.activeDeckId
  }

  getActiveTrack(): TrackRecord | null {
    if (!this.decks) return null
    return this.decks[this.activeDeckId].track
  }

  updateLoadedTrack(updated: TrackRecord): void {
    if (!this.decks) return
    for (const deckId of ['A', 'B'] as const) {
      const deck = this.decks[deckId]
      if (deck.track && deck.track.id === updated.id) {
        const preservedPeaks =
          updated.waveformPeaks !== null
            ? updated.waveformPeaks
            : deck.track.waveformPeaks
        deck.track = {
          ...updated,
          waveformPeaks: preservedPeaks
        }
      }
    }
  }

  getFrequencyData(target?: Uint8Array): Uint8Array {
    if (!this.analyser) {
      return target ?? new Uint8Array(1024)
    }
    const out =
      target && target.length >= this.analyser.frequencyBinCount
        ? target
        : (this.frequencyScratch ?? new Uint8Array(this.analyser.frequencyBinCount))
    this.analyser.getByteFrequencyData(
      out as unknown as Parameters<AnalyserNode['getByteFrequencyData']>[0]
    )
    return out
  }

  getTelemetry(): EngineTelemetrySnapshot {
    if (!this.decks || !this.ctx) {
      const gains = computeEqualPowerCrossfadeGains(this.crossfaderPosition)
      const emptyDeck = (deckId: DeckId, gain: number): DeckTelemetry => ({
        deckId,
        track: null,
        status: 'idle',
        currentTime: 0,
        duration: 0,
        playbackRate: 1,
        crossfadeGain: Number(gain.toFixed(3)),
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
        pflEnabled: this.deckPfl[deckId]
      })
      return {
        activeDeckId: this.activeDeckId,
        crossfader: Number(this.crossfaderPosition.toFixed(3)),
        decks: {
          A: emptyDeck('A', gains.gainA),
          B: emptyDeck('B', gains.gainB)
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
    }

    this.syncDeckPlayhead(this.decks.A)
    this.syncDeckPlayhead(this.decks.B)
    this.syncTransition()

    const now = this.ctx.currentTime
    const tr = this.transition
    const progress =
      tr && tr.durationSec > 0 ? clamp((now - tr.startTime) / tr.durationSec, 0, 1) : 0
    const liveCrossfader = tr
      ? tr.fromDeck === 'A'
        ? progress
        : 1 - progress
      : this.crossfaderPosition

    const computeDeckTelemetry = (deck: InternalDeckState): DeckTelemetry => {
      let cfGain = deck.crossfadeTargetGain
      const eq: DeckEqState = { ...deck.eq }

      if (tr) {
        if (deck.deckId === tr.fromDeck) {
          cfGain = Math.cos(progress * Math.PI * 0.5)
          if (tr.style === 'bass-swap') {
            if (progress < 0.4) eq.low = tr.fromInitialLowEq
            else if (progress >= 0.6) eq.low = -24
            else {
              const alpha = (progress - 0.4) / 0.2
              eq.low = tr.fromInitialLowEq + (-24 - tr.fromInitialLowEq) * alpha
            }
          }
        } else if (deck.deckId === tr.toDeck) {
          cfGain = Math.sin(progress * Math.PI * 0.5)
          if (tr.style === 'bass-swap') {
            if (progress < 0.4) eq.low = -24
            else if (progress >= 0.6) eq.low = 0
            else {
              const alpha = (progress - 0.4) / 0.2
              eq.low = -24 + 24 * alpha
            }
          }
        }
      }

      return {
        deckId: deck.deckId,
        track: deck.track,
        status: deck.status,
        currentTime: Number(deck.playheadPosSec.toFixed(3)),
        duration: Number(deck.duration.toFixed(3)),
        playbackRate: Number(deck.playbackRate.toFixed(4)),
        crossfadeGain: Number(cfGain.toFixed(3)),
        normalizationGain: deck.normalizationGain,
        channelGain: Number(deck.channelGain.toFixed(3)),
        eq: {
          low: Number(eq.low.toFixed(2)),
          mid: Number(eq.mid.toFixed(2)),
          high: Number(eq.high.toFixed(2))
        },
        eqKill: { ...deck.eqKill },
        filterValue: Number(deck.filterValue.toFixed(3)),
        cuePointSec: Number(deck.cuePointSec.toFixed(3)),
        loopEnabled: deck.loopEnabled,
        loopBeats: deck.loopBeats,
        loopStartSec: deck.loopStartSec !== null ? Number(deck.loopStartSec.toFixed(3)) : null,
        loopEndSec: deck.loopEndSec !== null ? Number(deck.loopEndSec.toFixed(3)) : null,
        pflEnabled: deck.pflEnabled
      }
    }

    return {
      activeDeckId: this.activeDeckId,
      crossfader: Number(liveCrossfader.toFixed(3)),
      decks: {
        A: computeDeckTelemetry(this.decks.A),
        B: computeDeckTelemetry(this.decks.B)
      },
      transition: tr
        ? {
            active: true,
            style: tr.style,
            progress: Number(progress.toFixed(3)),
            durationSec: Number(tr.durationSec.toFixed(2)),
            fromDeck: tr.fromDeck,
            toDeck: tr.toDeck,
            bpmDeltaPct: tr.bpmDeltaPct,
            tempoMatched: tr.tempoMatched,
            keyCompatibilityLabel: tr.keyCompatibilityLabel
          }
        : {
            active: false,
            style: 'equal-power',
            progress: 0,
            durationSec: 0,
            fromDeck: this.activeDeckId,
            toDeck: this.activeDeckId === 'A' ? 'B' : 'A',
            bpmDeltaPct: null,
            tempoMatched: false,
            keyCompatibilityLabel: null
          }
    }
  }

  dispose(): void {
    this.disposed = true
    if (this.transition?.timerId) {
      clearTimeout(this.transition.timerId)
      this.transition = null
    }
    if (this.decks) {
      this.cancelDeckLoad(this.decks.A)
      this.cancelDeckLoad(this.decks.B)
      this.releaseDeckBuffer(this.decks.A)
      this.releaseDeckBuffer(this.decks.B)
      for (const deck of [this.decks.A, this.decks.B]) {
        try {
          deck.lowEq.disconnect()
          deck.midEq.disconnect()
          deck.highEq.disconnect()
          deck.colorFilter.disconnect()
          deck.normGain.disconnect()
          deck.channelGainNode.disconnect()
          deck.crossfadeGain.disconnect()
          deck.pflGain.disconnect()
        } catch {
          // Ignore disconnect errors
        }
      }
      this.decks = null
    }
    this.cueSyncSeq++
    this.detachCueAudioElement()
    this.cueAudioEl = null
    try {
      this.masterGain?.disconnect()
      this.limiter?.disconnect()
      this.analyser?.disconnect()
      this.cueMasterGain?.disconnect()
      this.cueStreamDest?.disconnect()
    } catch {
      // Ignore disconnect errors
    }
    this.masterGain = null
    this.limiter = null
    this.analyser = null
    this.cueMasterGain = null
    this.cueStreamDest = null
    if (this.ctx) {
      void this.ctx.close().catch(() => {})
      this.ctx = null
    }
    this.trackEndedListeners.clear()
    this.errorListeners.clear()
    this.transitionEndedListeners.clear()
  }
}
