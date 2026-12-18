import { memo, useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import {
  Activity,
  ArrowUpFromLine,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Disc3,
  Gauge,
  Grid3X3,
  Headphones,
  Link2,
  Minus,
  Pause,
  Play,
  Plus,
  Repeat,
  RotateCcw,
  Shuffle,
  Sliders,
  Tv,
  X
} from 'lucide-react'
import { getCamelotCompatibility } from '@shared/camelot'
import { computeEqualPowerCrossfadeGains } from '@/audio/DualDeckEngine'
import {
  DEFAULT_HOT_CUE_COLORS,
  type DeckEqState,
  type DeckId,
  type DeckTelemetry,
  type HotCueIndex,
  type MixStyle,
  type TrackRecord
} from '@shared/types'
import { ArtworkCover } from '@/components/common/ArtworkCover'
import { EnergyMeter } from '@/components/common/EnergyMeter'
import { KeyBadge } from '@/components/common/KeyBadge'
import { RotaryKnob } from '@/components/player/RotaryKnob'
import { StackedDualWaveform } from '@/components/player/StackedDualWaveform'
import { VinylPlatter } from '@/components/player/VinylPlatter'
import { useLibraryStore } from '@/store/useLibraryStore'
import { usePartyStore } from '@/store/usePartyStore'
import { usePlayerStore } from '@/store/usePlayerStore'
import { getDraggedTrackId, hasTrackDragData } from '@/utils/deckDrag'
import { formatBpm, formatPitchShift, formatDuration } from '@/utils/format'

const MIX_STYLES: Array<{ id: MixStyle; label: string; hint: string }> = [
  { id: 'equal-power', label: 'Equal-Power', hint: 'Smooth cosine/sine blend' },
  { id: 'bass-swap', label: 'Bass-Swap', hint: 'EQ low-end swap at 40–60%' },
  { id: 'quick-cut', label: 'Quick Cut', hint: 'Crisp 0.5s DJ cut' }
]

const BAR_OPTIONS: Array<4 | 8 | 16> = [4, 8, 16]
const LOOP_BEAT_OPTIONS: Array<4 | 8 | 16> = [4, 8, 16]
const HOT_CUE_SLOTS: HotCueIndex[] = [0, 1, 2, 3]
const PITCH_NUDGE_STEP = 0.005
const BEATGRID_NUDGE_STEP_SEC = 0.01
const VU_SEGMENT_COUNT = 14

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'

function isDeckPlayingStatus(status: DeckTelemetry['status']): boolean {
  return status === 'playing' || status === 'fading-in' || status === 'fading-out'
}

function formatEqDb(db: number): string {
  if (Math.abs(db) < 0.05) return '0.0'
  return db > 0 ? `+${db.toFixed(1)}` : db.toFixed(1)
}

function formatFilterReadout(value: number): string {
  if (value < -0.02) return `LPF ${Math.round(Math.abs(value) * 100)}%`
  if (value > 0.02) return `HPF ${Math.round(value * 100)}%`
  return 'FLAT'
}

function getSegmentColor(segIndex: number, totalSegments: number): string {
  const ratio = segIndex / Math.max(1, totalSegments - 1)
  if (ratio >= 0.85) return 'rgb(244, 63, 94)' // rose peak
  if (ratio >= 0.62) return 'rgb(245, 158, 11)' // amber hot
  return 'rgb(16, 185, 129)' // emerald nominal
}

const StereoVuMeter = memo(function StereoVuMeter({
  deckA,
  deckB
}: {
  deckA: DeckTelemetry
  deckB: DeckTelemetry
}) {
  const reducedEffects = usePlayerStore((s) => s.appearanceSettings.reducedEffects)
  const leftSegmentsRef = useRef<Array<HTMLDivElement | null>>([])
  const rightSegmentsRef = useRef<Array<HTMLDivElement | null>>([])

  const deckAPlaying = isDeckPlayingStatus(deckA.status)
  const deckBPlaying = isDeckPlayingStatus(deckB.status)
  const deckALevelScale = deckAPlaying ? Math.max(0.1, deckA.channelGain * deckA.crossfadeGain) : 0
  const deckBLevelScale = deckBPlaying ? Math.max(0.1, deckB.channelGain * deckB.crossfadeGain) : 0

  useEffect(() => {
    const paintChannel = (refs: Array<HTMLDivElement | null>, normLevel: number) => {
      const litCount = Math.round(Math.max(0, Math.min(1, normLevel)) * VU_SEGMENT_COUNT)
      for (let i = 0; i < VU_SEGMENT_COUNT; i++) {
        const el = refs[i]
        if (!el) continue
        if (i < litCount) {
          el.style.backgroundColor = getSegmentColor(i, VU_SEGMENT_COUNT)
          el.style.opacity = '1'
        } else {
          el.style.backgroundColor = 'rgba(255, 255, 255, 0.08)'
          el.style.opacity = '0.6'
        }
      }
    }

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches

    if (reducedEffects || prefersReducedMotion || (!deckAPlaying && !deckBPlaying)) {
      paintChannel(leftSegmentsRef.current, deckALevelScale * 0.55)
      paintChannel(rightSegmentsRef.current, deckBLevelScale * 0.55)
      return
    }

    const freqScratch = new Uint8Array(64)
    let rafHandle: number | null = null
    let cancelled = false
    let peakL = 0
    let peakR = 0

    const sampleAndPaint = () => {
      if (cancelled) return
      if (typeof document !== 'undefined' && document.hidden) {
        rafHandle = null
        return
      }

      const data = usePlayerStore.getState().getFrequencyData(freqScratch)
      let lowMidSum = 0
      let highMidSum = 0
      const len = Math.min(data.length, 48)
      const half = Math.max(1, Math.floor(len / 2))
      for (let i = 0; i < len; i++) {
        if (i < half) lowMidSum += data[i]
        else highMidSum += data[i]
      }
      const avgLow = len > 0 ? lowMidSum / (half * 255) : 0
      const avgHigh = len > half ? highMidSum / ((len - half) * 255) : avgLow
      const energy = Math.min(1, avgLow * 0.75 + avgHigh * 0.45)

      const targetL = deckAPlaying ? Math.min(1, Math.max(0.18, energy * 1.15) * deckALevelScale) : 0
      const targetR = deckBPlaying ? Math.min(1, Math.max(0.18, (avgHigh * 0.7 + avgLow * 0.45) * 1.15) * deckBLevelScale) : 0

      peakL = targetL >= peakL ? targetL : peakL * 0.86 + targetL * 0.14
      peakR = targetR >= peakR ? targetR : peakR * 0.86 + targetR * 0.14

      paintChannel(leftSegmentsRef.current, peakL)
      paintChannel(rightSegmentsRef.current, peakR)

      rafHandle = requestAnimationFrame(sampleAndPaint)
    }

    const handleVisibilityChange = () => {
      if (typeof document === 'undefined') return
      if (!document.hidden && rafHandle === null && !cancelled) {
        rafHandle = requestAnimationFrame(sampleAndPaint)
      }
    }

    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', handleVisibilityChange)
    }

    rafHandle = requestAnimationFrame(sampleAndPaint)

    return () => {
      cancelled = true
      if (rafHandle !== null) {
        cancelAnimationFrame(rafHandle)
      }
      if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
        document.removeEventListener('visibilitychange', handleVisibilityChange)
      }
    }
  }, [deckALevelScale, deckAPlaying, deckBLevelScale, deckBPlaying, reducedEffects])

  const renderColumn = (
    channelLabel: string,
    refs: { current: Array<HTMLDivElement | null> },
    labelClass: string
  ) => (
    <div className="flex flex-col items-center gap-1">
      <div
        className="flex flex-col-reverse gap-[2px] rounded-md border border-white/[0.08] bg-surfaceInset p-1"
        aria-hidden="true"
      >
        {Array.from({ length: VU_SEGMENT_COUNT }, (_, idx) => (
          <div
            key={idx}
            ref={(el) => {
              refs.current[idx] = el
            }}
            data-vu-segment={idx}
            className="h-[4px] w-3 rounded-[1px]"
            style={{
              backgroundColor: 'rgba(255, 255, 255, 0.08)',
              opacity: 0.6
            }}
          />
        ))}
      </div>
      <span className={`font-mono text-[11px] font-bold ${labelClass}`}>{channelLabel}</span>
    </div>
  )

  return (
    <div
      data-testid="mixer-vu-meters"
      aria-label="Stereo output level meters"
      className="flex items-end justify-center gap-1.5"
    >
      {renderColumn('L', leftSegmentsRef, 'text-deckA')}
      {renderColumn('R', rightSegmentsRef, 'text-deckB')}
    </div>
  )
})

const VerticalChannelFader = memo(function VerticalChannelFader({
  deckId,
  value,
  onChange
}: {
  deckId: DeckId
  value: number
  onChange: (gain: number) => void
}) {
  const isDeckA = deckId === 'A'
  const clampedVal = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 1))
  const pct = clampedVal * 100

  return (
    <div className="flex flex-col items-center gap-1">
      <div className="relative flex h-24 w-7 items-center justify-center rounded-md border border-white/[0.08] bg-surfaceInset focus-within:ring-2 focus-within:ring-accent">
        {/* Vertical rail */}
        <div className="pointer-events-none relative h-[76px] w-1.5 overflow-hidden rounded-sm bg-white/10">
          <div
            className={`absolute right-0 bottom-0 left-0 rounded-sm ${
              isDeckA ? 'bg-deckA' : 'bg-deckB'
            }`}
            style={{ height: `${pct}%` }}
          />
        </div>
        {/* Crisp hardware fader cap matching track corner geometry */}
        <div
          data-testid={`channel-fader-handle-${deckId}`}
          className={`pointer-events-none absolute left-1/2 flex h-3.5 w-5 -translate-x-1/2 translate-y-1/2 items-center justify-center rounded border bg-slate-100 shadow ${
            isDeckA ? 'border-deckA/90' : 'border-deckB/90'
          }`}
          style={{ bottom: `calc(11px + (100% - 22px) * ${clampedVal})` }}
        >
          <div className="h-0.5 w-2.5 rounded-full bg-surface0/70" />
        </div>
        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={clampedVal}
          onChange={(e) => onChange(Number(e.target.value))}
          onDoubleClick={() => onChange(1)}
          aria-label={`Deck ${deckId} channel volume`}
          className="h-7 w-24 -rotate-90 cursor-pointer opacity-0"
        />
      </div>
      <span className="font-mono text-[11px] tabular-nums text-slate-300">
        {Math.round(pct)}%
      </span>
    </div>
  )
})

interface DeckCardProps {
  deck: DeckTelemetry
  oppositeDeck: DeckTelemetry
  isActiveDeck: boolean
  onLoadTrack: (track: TrackRecord) => void
  onUnload: () => void
  onTogglePlayPause: () => void
  onSeek: (timeSec: number) => void
  onScratchStart: () => void
  onScratchMove: (deltaSec: number, velocityRatio: number) => void
  onScratchEnd: () => void
  onSetPlaybackRate: (rate: number) => void
  onNudgePlaybackRate: (delta: number) => void
  onSyncBpm: () => void
  onSetCuePoint: () => void
  onJumpToCue: () => void
  onJumpHotCue: (slot: HotCueIndex) => void
  onClearHotCue: (slot: HotCueIndex) => void
  onAlignBeatgrid: () => void
  onNudgeBeatgrid: (deltaSec: number) => void
  onResetBeatgrid: () => void
  onTogglePfl: () => void
  onToggleLoop: () => void
  onSetLoopBeats: (beats: 4 | 8 | 16) => void
}

const DeckCard = memo(function DeckCard({
  deck,
  oppositeDeck,
  isActiveDeck,
  onLoadTrack,
  onUnload,
  onTogglePlayPause,
  onSeek,
  onScratchStart,
  onScratchMove,
  onScratchEnd,
  onSetPlaybackRate,
  onNudgePlaybackRate,
  onSyncBpm,
  onSetCuePoint,
  onJumpToCue,
  onJumpHotCue,
  onClearHotCue,
  onAlignBeatgrid,
  onNudgeBeatgrid,
  onResetBeatgrid,
  onTogglePfl,
  onToggleLoop,
  onSetLoopBeats
}: DeckCardProps) {
  const [isDragOver, setIsDragOver] = useState(false)
  const [justDropped, setJustDropped] = useState(false)
  const [padsExpanded, setPadsExpanded] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1280 : false
  )
  const dragDepthRef = useRef(0)
  const dropFlashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (dropFlashTimerRef.current) {
        clearTimeout(dropFlashTimerRef.current)
      }
    }
  }, [])

  const isDeckA = deck.deckId === 'A'
  const track = deck.track
  const channelGain = deck.channelGain ?? 1
  const cuePointSec = deck.cuePointSec ?? 0
  const loopEnabled = deck.loopEnabled ?? false
  const loopBeats = deck.loopBeats ?? 8
  const isDeckPlaying = isDeckPlayingStatus(deck.status)
  const hasPitchShift = Math.abs(deck.playbackRate - 1) > 0.001

  const effectiveBpmValue =
    track?.bpm && track.bpm > 0 ? track.bpm * deck.playbackRate : null
  const oppositeEffectiveBpm =
    oppositeDeck.track?.bpm && oppositeDeck.track.bpm > 0
      ? oppositeDeck.track.bpm * oppositeDeck.playbackRate
      : null
  const canSyncBpm = Boolean(effectiveBpmValue && oppositeEffectiveBpm)
  const isBpmSynced =
    canSyncBpm &&
    effectiveBpmValue !== null &&
    oppositeEffectiveBpm !== null &&
    Math.abs(effectiveBpmValue - oppositeEffectiveBpm) < 0.2

  const statusBadge =
    deck.status === 'fading-in'
      ? { text: 'MIXING IN', cls: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40' }
      : deck.status === 'fading-out'
        ? { text: 'MIXING OUT', cls: 'bg-amber-500/20 text-amber-200 border-amber-400/40' }
        : deck.status === 'playing'
          ? isDeckA
            ? { text: 'ON AIR', cls: 'bg-deckA/20 text-deckA border-deckA/50' }
            : { text: 'ON AIR', cls: 'bg-deckB/20 text-deckB border-deckB/50' }
          : deck.status === 'paused'
            ? { text: 'PAUSED', cls: 'bg-white/10 text-slate-200 border-white/15' }
            : deck.status === 'loading'
              ? { text: 'LOADING', cls: 'bg-white/10 text-slate-200 border-white/20' }
              : track
                ? { text: 'CUED', cls: 'bg-white/10 text-slate-200 border-white/15' }
                : { text: 'IDLE', cls: 'bg-white/[0.04] text-slate-400 border-white/10' }

  const handleDragEnter = (e: DragEvent<HTMLDivElement>) => {
    if (!hasTrackDragData(e)) return
    e.preventDefault()
    dragDepthRef.current += 1
    setIsDragOver(true)
  }

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (!hasTrackDragData(e)) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
    if (!isDragOver) {
      setIsDragOver(true)
    }
  }

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (!hasTrackDragData(e) && dragDepthRef.current === 0) return
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
    if (dragDepthRef.current === 0) {
      setIsDragOver(false)
    }
  }

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    dragDepthRef.current = 0
    setIsDragOver(false)

    const trackId = getDraggedTrackId(e)
    if (trackId === null) return

    const libraryTracks = useLibraryStore.getState().allTracks
    const fallbackTracks = usePlayerStore.getState().libraryTracks
    const found =
      libraryTracks.find((t) => t.id === trackId) ??
      fallbackTracks.find((t) => t.id === trackId)

    if (!found) return

    onLoadTrack(found)
    setJustDropped(true)
    if (dropFlashTimerRef.current) clearTimeout(dropFlashTimerRef.current)
    dropFlashTimerRef.current = setTimeout(() => {
      setJustDropped(false)
      dropFlashTimerRef.current = null
    }, 800)
  }

  const pitchPctText =
    Math.abs(deck.playbackRate - 1) < 0.0005 ? '+0.0%' : formatPitchShift(deck.playbackRate)
  const pitchFillLeftPct =
    deck.playbackRate >= 1
      ? 50
      : Math.max(0, ((deck.playbackRate - 0.88) / 0.24) * 100)
  const pitchFillWidthPct = Math.min(50, (Math.abs(deck.playbackRate - 1) / 0.12) * 50)

  const hotCueCount = track?.hotCues?.length ?? 0

  const deckChassisClass = justDropped
    ? isDeckA
      ? 'border-deckA border-t-2 border-t-deckA'
      : 'border-deckB border-t-2 border-t-deckB'
    : isActiveDeck
      ? isDeckA
        ? 'border-deckA/45 border-t-2 border-t-deckA'
        : 'border-deckB/45 border-t-2 border-t-deckB'
      : isDeckA
        ? 'border-white/[0.08] border-t-2 border-t-deckA/70'
        : 'border-white/[0.08] border-t-2 border-t-deckB/70'

  return (
    <div
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      data-deck-id={deck.deckId}
      className={`relative flex flex-col gap-2.5 rounded-2xl border bg-surface2 p-3 transition-colors ${deckChassisClass}`}
    >
      {/* Drag & Drop Hardware Overlay */}
      {isDragOver && (
        <div
          className={`pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center rounded-2xl border-2 border-dashed bg-surfaceInset/90 transition-all ${
            isDeckA ? 'border-deckA' : 'border-deckB'
          }`}
        >
          <div
            className={`rounded-xl border px-4 py-2 text-xs font-bold tracking-wide shadow-2xl ${
              isDeckA
                ? 'border-deckA/65 bg-deckA/25 text-white'
                : 'border-deckB/65 bg-deckB/25 text-white'
            }`}
          >
            Drop track to load on Deck {deck.deckId}
          </div>
        </div>
      )}

      {/* Deck Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span
            className={`inline-flex h-5 items-center rounded-md border px-2 font-mono text-[11px] font-bold tracking-wide ${
              isDeckA
                ? 'border-deckA/45 bg-deckA/15 text-deckA'
                : 'border-deckB/45 bg-deckB/15 text-deckB'
            }`}
          >
            DECK {deck.deckId}
          </span>
          <span
            className={`rounded-full border px-2 py-px font-mono text-[11px] font-semibold tracking-wider ${statusBadge.cls}`}
          >
            {statusBadge.text}
          </span>
        </div>

        <div className="flex items-center gap-1.5 font-mono text-[11px] tabular-nums">
          <span className="text-slate-400">
            Out{' '}
            <strong className="text-slate-100">
              {Math.round(deck.crossfadeGain * channelGain * 100)}%
            </strong>
          </span>
          <button
            type="button"
            onClick={onTogglePfl}
            aria-pressed={deck.pflEnabled}
            aria-label={`Headphone Cue (PFL) Deck ${deck.deckId}`}
            title={
              deck.pflEnabled
                ? `Headphone Cue (PFL) ON for Deck ${deck.deckId}`
                : `Headphone Cue (PFL) OFF for Deck ${deck.deckId}`
            }
            className={`inline-flex h-6 items-center gap-1 rounded-md border px-2 font-mono text-[11px] font-bold transition-colors ${FOCUS_RING} ${
              deck.pflEnabled
                ? 'border-amber-400/75 bg-amber-400/20 text-amber-200'
                : 'border-white/10 bg-surfaceInset text-slate-400 hover:border-white/25 hover:text-slate-100'
            }`}
          >
            <Headphones className="h-3 w-3 shrink-0" />
            <span>PFL</span>
          </button>

          <button
            type="button"
            disabled={!track}
            onClick={onUnload}
            title={`Eject / clear Deck ${deck.deckId}`}
            aria-label={`Eject Deck ${deck.deckId}`}
            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-white/10 bg-surfaceInset text-slate-400 hover:border-rose-400/40 hover:bg-rose-500/15 hover:text-rose-200 transition-colors disabled:cursor-not-allowed disabled:opacity-35 ${FOCUS_RING}`}
          >
            <ArrowUpFromLine className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Track Info + Large BPM / Key / Energy */}
      <div className="flex items-center gap-3">
        <ArtworkCover
          artworkPath={track?.artworkPath}
          alt={track?.album || `Deck ${deck.deckId}`}
          className="h-12 w-12 shrink-0"
          iconClassName="h-5 w-5"
          roundedClassName="rounded-lg"
        />

        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold leading-tight text-white">
            {track?.title ?? `Deck ${deck.deckId} Empty`}
          </p>
          <p className="truncate text-xs text-slate-400">
            {track?.artist ?? 'Drag & drop a track or click Load A / B'}
          </p>

          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 font-mono text-base font-bold tabular-nums text-white">
              <Gauge className={`h-3.5 w-3.5 ${isDeckA ? 'text-deckA' : 'text-deckB'}`} />
              <span>
                {effectiveBpmValue
                  ? `${effectiveBpmValue.toFixed(1)}`
                  : formatBpm(track?.bpm)}
              </span>
              <span className="text-[11px] font-medium text-slate-400">BPM</span>
            </span>

            <KeyBadge camelotKey={track?.camelotKey ?? null} showMusicalName size="xs" />
            {track && <EnergyMeter energy={track.energy} showValue={false} />}
          </div>
        </div>
      </div>

      {/* Spinning Scratchable Vinyl Platter */}
      <VinylPlatter
        deckId={deck.deckId}
        track={track}
        isPlaying={isDeckPlaying}
        currentTime={deck.currentTime}
        duration={deck.duration}
        playbackRate={deck.playbackRate}
        onScratchStart={onScratchStart}
        onScratchMove={onScratchMove}
        onScratchEnd={onScratchEnd}
        onSeek={onSeek}
        onTogglePlayPause={onTogglePlayPause}
      />

      {/* Core Transport Row: PLAY/PAUSE, CUE, SYNC */}
      <div className="grid grid-cols-3 gap-1.5">
        <button
          type="button"
          disabled={!track}
          onClick={onTogglePlayPause}
          title={isDeckPlaying ? `Pause Deck ${deck.deckId}` : `Play Deck ${deck.deckId}`}
          aria-label={isDeckPlaying ? `Pause Deck ${deck.deckId}` : `Play Deck ${deck.deckId}`}
          className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-bold tracking-wide transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS_RING} ${
            isDeckPlaying
              ? isDeckA
                ? 'border-deckA/75 bg-deckA/25 text-white'
                : 'border-deckB/75 bg-deckB/25 text-white'
              : 'border-white/15 bg-surfaceInset text-white hover:bg-white/10'
          }`}
        >
          {isDeckPlaying ? (
            <>
              <Pause className={`h-3.5 w-3.5 shrink-0 ${isDeckA ? 'text-deckA' : 'text-deckB'}`} />
              <span>PAUSE</span>
            </>
          ) : (
            <>
              <Play className="h-3.5 w-3.5 shrink-0" />
              <span>PLAY</span>
            </>
          )}
        </button>

        <button
          type="button"
          disabled={!track}
          onClick={(e) => {
            if (e.shiftKey) {
              onSetCuePoint()
            } else {
              onJumpToCue()
            }
          }}
          title="Jump to Cue point (Shift+Click to set Cue here)"
          className={`inline-flex h-8 items-center justify-center rounded-lg border border-amber-400/35 bg-amber-500/15 px-2.5 text-xs font-bold tracking-wide text-amber-200 hover:bg-amber-500/25 transition-colors disabled:cursor-not-allowed disabled:opacity-35 ${FOCUS_RING}`}
        >
          CUE
        </button>

        <button
          type="button"
          disabled={!canSyncBpm}
          onClick={onSyncBpm}
          title={
            canSyncBpm
              ? `Sync Deck ${deck.deckId} BPM to Deck ${oppositeDeck.deckId}`
              : 'Load tracks with BPM on both decks to sync'
          }
          className={`inline-flex h-8 items-center justify-center gap-1 rounded-lg border px-2 text-xs font-bold tracking-wide transition-colors disabled:cursor-not-allowed disabled:opacity-35 ${FOCUS_RING} ${
            isBpmSynced
              ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200'
              : 'border-white/10 bg-surfaceInset text-slate-200 hover:bg-white/10 hover:text-white'
          }`}
        >
          <Link2 className="h-3.5 w-3.5 shrink-0" />
          <span>SYNC</span>
        </button>
      </div>

      {/* Always-Visible Tempo Pitch Fader (outside collapsible Performance Pads drawer) */}
      <div className="rounded-xl border border-white/[0.06] bg-surfaceInset px-2.5 py-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Tempo
            </span>
            <span
              className={`font-mono text-xs font-semibold tabular-nums ${
                hasPitchShift
                  ? isDeckA
                    ? 'text-deckA'
                    : 'text-deckB'
                  : 'text-slate-300'
              }`}
            >
              {pitchPctText}
            </span>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onNudgePlaybackRate(-PITCH_NUDGE_STEP)}
              title="Nudge tempo down (-0.5%)"
              aria-label={`Nudge Deck ${deck.deckId} tempo down`}
              className={`flex h-5 w-6 items-center justify-center rounded-md border border-white/10 bg-white/[0.04] text-slate-300 hover:bg-white/15 hover:text-white transition-colors ${FOCUS_RING}`}
            >
              <Minus className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => onSetPlaybackRate(1)}
              title="Reset tempo to 0%"
              className={`h-5 rounded-md border px-2 font-mono text-[11px] font-semibold tabular-nums transition-colors ${FOCUS_RING} ${
                hasPitchShift
                  ? 'border-white/25 bg-white/10 text-white hover:bg-white/20'
                  : 'border-white/10 bg-white/[0.03] text-slate-400 hover:text-slate-200'
              }`}
            >
              0%
            </button>
            <button
              type="button"
              onClick={() => onNudgePlaybackRate(PITCH_NUDGE_STEP)}
              title="Nudge tempo up (+0.5%)"
              aria-label={`Nudge Deck ${deck.deckId} tempo up`}
              className={`flex h-5 w-6 items-center justify-center rounded-md border border-white/10 bg-white/[0.04] text-slate-300 hover:bg-white/15 hover:text-white transition-colors ${FOCUS_RING}`}
            >
              <Plus className="h-3 w-3" />
            </button>
          </div>
        </div>

        <div className="mt-1.5 flex items-center gap-2">
          <span className="font-mono text-[11px] tabular-nums text-slate-400">-12%</span>
          <div className="relative flex h-4 flex-1 items-center rounded-full focus-within:ring-2 focus-within:ring-accent">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className={`h-full rounded-full ${isDeckA ? 'bg-deckA' : 'bg-deckB'}`}
                style={{
                  marginLeft: `${pitchFillLeftPct}%`,
                  width: `${pitchFillWidthPct}%`
                }}
              />
            </div>
            <div className="pointer-events-none absolute top-0.5 bottom-0.5 left-1/2 w-0.5 -translate-x-1/2 rounded-full bg-white/35" />
            <input
              type="range"
              min={0.88}
              max={1.12}
              step={0.002}
              value={deck.playbackRate}
              onChange={(e) => onSetPlaybackRate(Number(e.target.value))}
              onDoubleClick={() => onSetPlaybackRate(1)}
              aria-label={`Deck ${deck.deckId} tempo pitch`}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            />
            <div
              className={`pointer-events-none absolute top-1/2 h-3.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-sm border shadow ${
                isDeckA ? 'border-deckA/90 bg-slate-100' : 'border-deckB/90 bg-slate-100'
              }`}
              style={{
                left: `${Math.max(3, Math.min(97, ((deck.playbackRate - 0.88) / 0.24) * 100))}%`
              }}
            />
          </div>
          <span className="font-mono text-[11px] tabular-nums text-slate-400">+12%</span>
        </div>
      </div>

      {/* Collapsible Performance Pads Drawer (Loop, Hot Cues 1-4, Cue Set, Beatgrid) */}
      <div
        data-testid={`deck-${deck.deckId}-pads-drawer`}
        className="rounded-xl border border-white/[0.06] bg-surfaceInset"
      >
        <button
          type="button"
          onClick={() => setPadsExpanded((prev) => !prev)}
          aria-expanded={padsExpanded}
          className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left transition-colors hover:bg-white/[0.04] ${FOCUS_RING}`}
        >
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
            Performance Pads
          </span>
          <div className="flex items-center gap-2">
            {!padsExpanded && (
              <span
                data-testid={`deck-${deck.deckId}-pads-summary`}
                className="rounded-md border border-white/[0.08] bg-surface2 px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-slate-300"
              >
                Pads · {hotCueCount} cues · {loopEnabled ? `Loop ${loopBeats}B ON` : `Loop ${loopBeats}B`}
              </span>
            )}
            {padsExpanded ? (
              <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
            )}
          </div>
        </button>

        {padsExpanded && (
          <div className="space-y-2 border-t border-white/[0.06] px-2.5 py-2">
            {/* Loop Row + Cue Set */}
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={!track}
                  onClick={onToggleLoop}
                  aria-pressed={loopEnabled}
                  title={loopEnabled ? 'Disable beat loop' : `Enable ${loopBeats}-beat loop`}
                  className={`inline-flex h-6 items-center gap-1 rounded-md border px-2 text-[11px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-35 ${FOCUS_RING} ${
                    loopEnabled
                      ? 'border-emerald-400/60 bg-emerald-500/25 text-emerald-200'
                      : 'border-white/10 bg-surface2 text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Repeat className="h-3 w-3" />
                  <span>Loop</span>
                </button>

                <div className="inline-flex rounded-md border border-white/10 bg-surface0 p-0.5">
                  {LOOP_BEAT_OPTIONS.map((beats) => {
                    const active = loopBeats === beats
                    return (
                      <button
                        key={beats}
                        type="button"
                        disabled={!track}
                        onClick={() => onSetLoopBeats(beats)}
                        className={`rounded px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums transition-colors disabled:opacity-40 ${FOCUS_RING} ${
                          active
                            ? loopEnabled
                              ? 'bg-emerald-500/35 text-emerald-100'
                              : 'bg-white/15 text-white'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {beats}
                      </button>
                    )
                  })}
                </div>
              </div>

              <button
                type="button"
                disabled={!track}
                onClick={onSetCuePoint}
                title={`Set Cue point at ${formatDuration(deck.currentTime)} (current CUE: ${formatDuration(cuePointSec)})`}
                aria-label={`Set cue point on Deck ${deck.deckId}`}
                className={`inline-flex h-6 items-center gap-1 rounded-md border border-white/10 bg-surface2 px-2 text-[11px] font-semibold text-slate-300 hover:border-amber-400/40 hover:bg-amber-500/15 hover:text-amber-200 transition-colors disabled:cursor-not-allowed disabled:opacity-35 ${FOCUS_RING}`}
              >
                <Crosshair className="h-3 w-3 shrink-0" />
                <span>Set</span>
              </button>
            </div>

            {/* Hot Cues 1–4 */}
            <div className="grid grid-cols-4 gap-1">
              {HOT_CUE_SLOTS.map((slot) => {
                const cue = (track?.hotCues ?? []).find((c) => c.slot === slot) ?? null
                const color = cue?.color || DEFAULT_HOT_CUE_COLORS[slot]
                const slotNum = slot + 1
                return (
                  <div key={slot} className="group relative">
                    <button
                      type="button"
                      disabled={!track}
                      onClick={(e) => {
                        if (e.shiftKey && cue) {
                          onClearHotCue(slot)
                        } else {
                          onJumpHotCue(slot)
                        }
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault()
                        if (cue) {
                          onClearHotCue(slot)
                        }
                      }}
                      title={
                        cue
                          ? `Hot Cue ${slotNum} (${formatDuration(cue.timeSec)}) — Click to jump, Shift+Click or right-click to clear`
                          : `Hot Cue ${slotNum} empty — Click to set at current position`
                      }
                      aria-label={
                        cue
                          ? `Jump to Hot Cue ${slotNum} at ${formatDuration(cue.timeSec)} on Deck ${deck.deckId}`
                          : `Set Hot Cue ${slotNum} on Deck ${deck.deckId}`
                      }
                      style={
                        cue
                          ? {
                              borderColor: `${color}b3`,
                              backgroundColor: `${color}26`
                            }
                          : undefined
                      }
                      className={`flex h-7 w-full items-center justify-between gap-1 rounded-lg border px-1.5 font-mono text-[11px] transition-colors disabled:cursor-not-allowed disabled:opacity-35 ${FOCUS_RING} ${
                        cue
                          ? 'font-semibold text-white hover:brightness-125'
                          : 'border-dashed border-white/15 bg-surface2 text-slate-400 hover:border-white/30 hover:text-slate-100'
                      }`}
                    >
                      <span
                        className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-[11px] font-bold"
                        style={
                          cue
                            ? { backgroundColor: color, color: 'var(--surface-0)' }
                            : { backgroundColor: `${color}26`, color }
                        }
                      >
                        {slotNum}
                      </span>
                      <span className="min-w-0 flex-1 text-right text-[11px] tabular-nums tracking-tight">
                        {cue ? formatDuration(cue.timeSec) : 'SET'}
                      </span>
                    </button>

                    {cue && track && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          onClearHotCue(slot)
                        }}
                        title={`Clear Hot Cue ${slotNum}`}
                        aria-label={`Clear Hot Cue ${slotNum} on Deck ${deck.deckId}`}
                        className={`absolute top-1/2 right-0.5 flex h-4 w-4 -translate-y-1/2 items-center justify-center rounded bg-surfaceInset/95 text-slate-200 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 hover:bg-rose-500/80 hover:text-white transition-opacity ${FOCUS_RING}`}
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    )}
                  </div>
                )
              })}
            </div>

            {/* Beatgrid Controls */}
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5">
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <Grid3X3 className="h-3 w-3 text-slate-400" />
                  <span>Grid</span>
                </span>
                {track?.beatgridOffsetSec != null && (
                  <span className="font-mono text-[11px] tabular-nums text-accentGlow">
                    {Math.round(track.beatgridOffsetSec * 1000)}ms
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={!track}
                  onClick={onAlignBeatgrid}
                  title="Align beatgrid downbeat phase to current playhead position"
                  className={`h-6 rounded-md border border-white/10 bg-surface2 px-2 text-[11px] font-semibold text-slate-200 hover:border-accentGlow/40 hover:bg-accentGlow/15 hover:text-accentGlow transition-colors disabled:cursor-not-allowed disabled:opacity-35 ${FOCUS_RING}`}
                >
                  Align
                </button>
                <button
                  type="button"
                  disabled={!track}
                  onClick={() => onNudgeBeatgrid(-BEATGRID_NUDGE_STEP_SEC)}
                  title="Shift beatgrid earlier by 10ms"
                  className={`h-6 rounded-md border border-white/10 bg-surface2 px-1.5 font-mono text-[11px] font-medium tabular-nums text-slate-300 hover:bg-white/15 hover:text-white transition-colors disabled:cursor-not-allowed disabled:opacity-35 ${FOCUS_RING}`}
                >
                  -10ms
                </button>
                <button
                  type="button"
                  disabled={!track}
                  onClick={() => onNudgeBeatgrid(BEATGRID_NUDGE_STEP_SEC)}
                  title="Shift beatgrid later by 10ms"
                  className={`h-6 rounded-md border border-white/10 bg-surface2 px-1.5 font-mono text-[11px] font-medium tabular-nums text-slate-300 hover:bg-white/15 hover:text-white transition-colors disabled:cursor-not-allowed disabled:opacity-35 ${FOCUS_RING}`}
                >
                  +10ms
                </button>
                {track?.beatgridOffsetSec != null && (
                  <button
                    type="button"
                    onClick={onResetBeatgrid}
                    title="Reset saved beatgrid offset"
                    className={`h-6 rounded-md border border-white/10 bg-surface2 px-1.5 text-[11px] font-medium text-slate-400 hover:border-rose-400/40 hover:bg-rose-500/15 hover:text-rose-200 transition-colors ${FOCUS_RING}`}
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
})

export const CrossfaderControl = memo(function CrossfaderControl({
  telemetryCrossfader,
  deckAGain,
  deckBGain,
  onCrossfaderChange
}: {
  telemetryCrossfader: number
  deckAGain: number
  deckBGain: number
  onCrossfaderChange: (position: number, options?: { commit?: boolean }) => void
}) {
  const [dragPos, setDragPos] = useState<number | null>(null)
  const dragPosRef = useRef<number | null>(null)
  const isDragging = dragPos !== null

  const clampedTelemetryPos = Math.max(0, Math.min(1, telemetryCrossfader))
  const displayPos = dragPos ?? clampedTelemetryPos

  const liveGains = useMemo(
    () => (isDragging ? computeEqualPowerCrossfadeGains(displayPos) : null),
    [isDragging, displayPos]
  )
  const displayGainA = liveGains ? liveGains.gainA : deckAGain
  const displayGainB = liveGains ? liveGains.gainB : deckBGain

  const finishDrag = useCallback(() => {
    const finalPos = dragPosRef.current
    if (finalPos === null) return
    dragPosRef.current = null
    setDragPos(null)
    onCrossfaderChange(finalPos, { commit: true })
  }, [onCrossfaderChange])

  useEffect(() => {
    if (!isDragging) return
    window.addEventListener('pointerup', finishDrag)
    window.addEventListener('pointercancel', finishDrag)
    return () => {
      window.removeEventListener('pointerup', finishDrag)
      window.removeEventListener('pointercancel', finishDrag)
    }
  }, [isDragging, finishDrag])

  const handleSnap = (target: number) => {
    dragPosRef.current = null
    setDragPos(null)
    onCrossfaderChange(target, { commit: true })
  }

  return (
    <div className="space-y-1.5">
      {/* Interactive Crossfader Rail + Quick Snap Buttons */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => handleSnap(0)}
          title="Snap crossfader to Deck A"
          className={`h-7 min-w-[28px] rounded-lg border px-1.5 font-mono text-xs font-bold transition-colors ${FOCUS_RING} ${
            displayPos <= 0.03
              ? 'border-deckA/75 bg-deckA/25 text-white'
              : 'border-white/10 bg-surfaceInset text-deckA hover:border-deckA/45 hover:bg-deckA/15'
          }`}
        >
          A
        </button>

        <div className="relative flex h-8 flex-1 items-center rounded-xl bg-surfaceInset px-2.5 ring-1 ring-inset ring-white/[0.08] focus-within:ring-2 focus-within:ring-accent">
          <div
            className="h-1.5 w-full rounded-full"
            style={{
              background:
                'linear-gradient(90deg, rgb(var(--deck-a-rgb) / 0.75) 0%, rgba(255,255,255,0.16) 50%, rgb(var(--deck-b-rgb) / 0.75) 100%)'
            }}
          />
          <div className="pointer-events-none absolute top-1.5 bottom-1.5 left-1/2 w-0.5 -translate-x-1/2 rounded-full bg-white/35" />
          <div
            data-testid="crossfader-handle"
            className={`pointer-events-none absolute top-1/2 flex h-5 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-lg border border-white/40 bg-slate-100 shadow-lg ${
              isDragging ? '' : 'transition-[left] duration-75'
            }`}
            style={{ left: `calc(18px + (100% - 36px) * ${displayPos})` }}
          >
            <div className="h-2.5 w-0.5 rounded-full bg-surface0/70" />
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={displayPos}
            onPointerDown={() => {
              dragPosRef.current = displayPos
              setDragPos(displayPos)
            }}
            onChange={(e) => {
              const next = Number(e.target.value)
              if (dragPosRef.current !== null) {
                dragPosRef.current = next
                setDragPos(next)
                onCrossfaderChange(next, { commit: false })
              } else {
                onCrossfaderChange(next, { commit: true })
              }
            }}
            onPointerUp={finishDrag}
            onPointerCancel={finishDrag}
            onLostPointerCapture={finishDrag}
            aria-label="Deck A to Deck B crossfader"
            className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0"
          />
        </div>

        <button
          type="button"
          onClick={() => handleSnap(1)}
          title="Snap crossfader to Deck B"
          className={`h-7 min-w-[28px] rounded-lg border px-1.5 font-mono text-xs font-bold transition-colors ${FOCUS_RING} ${
            displayPos >= 0.97
              ? 'border-deckB/75 bg-deckB/25 text-white'
              : 'border-white/10 bg-surfaceInset text-deckB hover:border-deckB/45 hover:bg-deckB/15'
          }`}
        >
          B
        </button>
      </div>

      <div className="flex items-center justify-between px-0.5 font-mono text-[11px] tabular-nums">
        <span className="text-deckA">A {Math.round(displayGainA * 100)}%</span>
        <button
          type="button"
          onClick={() => handleSnap(0.5)}
          title="Center crossfader (50/50 blend)"
          className={`rounded-md border px-2 py-px text-[11px] font-semibold transition-colors ${FOCUS_RING} ${
            Math.abs(displayPos - 0.5) <= 0.03
              ? 'border-white/35 bg-white/15 text-white'
              : 'border-white/10 bg-surfaceInset text-slate-300 hover:bg-white/10 hover:text-white'
          }`}
        >
          50/50
        </button>
        <span className="text-deckB">B {Math.round(displayGainB * 100)}%</span>
      </div>
    </div>
  )
})

export function DualDeckView({ onOpenPartyTab: _onOpenPartyTab }: { onOpenPartyTab?: () => void }) {
  const telemetry = usePlayerStore((s) => s.telemetry)
  const autoDjConfig = usePlayerStore((s) => s.autoDjConfig)
  const autoDjQueue = usePlayerStore((s) => s.autoDjQueue)
  const showWaveformCues = usePlayerStore((s) => s.appearanceSettings.showWaveformCues)
  const updateAutoDjConfig = usePlayerStore((s) => s.updateAutoDjConfig)
  const triggerManualCrossfade = usePlayerStore((s) => s.triggerManualCrossfade)
  const partySession = usePartyStore((s) => s.session)
  const tvModeOpen = usePartyStore((s) => s.tvModeOpen)
  const setTvModeOpen = usePartyStore((s) => s.setTvModeOpen)
  const partyActive = partySession?.active ?? false

  const loadTrackToDeck = usePlayerStore((s) => s.loadTrackToDeck)
  const unloadDeck = usePlayerStore((s) => s.unloadDeck)
  const toggleDeckPlayPause = usePlayerStore((s) => s.toggleDeckPlayPause)
  const seekDeck = usePlayerStore((s) => s.seekDeck)
  const startDeckScratch = usePlayerStore((s) => s.startDeckScratch)
  const scratchDeck = usePlayerStore((s) => s.scratchDeck)
  const endDeckScratch = usePlayerStore((s) => s.endDeckScratch)
  const setDeckPlaybackRate = usePlayerStore((s) => s.setDeckPlaybackRate)
  const nudgeDeckPlaybackRate = usePlayerStore((s) => s.nudgeDeckPlaybackRate)
  const syncDeckBpm = usePlayerStore((s) => s.syncDeckBpm)
  const setDeckCuePoint = usePlayerStore((s) => s.setDeckCuePoint)
  const jumpToDeckCue = usePlayerStore((s) => s.jumpToDeckCue)
  const jumpDeckHotCue = usePlayerStore((s) => s.jumpDeckHotCue)
  const clearDeckHotCue = usePlayerStore((s) => s.clearDeckHotCue)
  const setBeatgridToCurrentTime = usePlayerStore((s) => s.setBeatgridToCurrentTime)
  const nudgeDeckBeatgrid = usePlayerStore((s) => s.nudgeDeckBeatgrid)
  const setDeckBeatgridOffset = usePlayerStore((s) => s.setDeckBeatgridOffset)
  const setDeckPfl = usePlayerStore((s) => s.setDeckPfl)
  const pflNotice = usePlayerStore((s) => s.pflNotice)
  const toggleDeckLoop = usePlayerStore((s) => s.toggleDeckLoop)
  const setDeckLoopBeats = usePlayerStore((s) => s.setDeckLoopBeats)
  const setDeckEq = usePlayerStore((s) => s.setDeckEq)
  const toggleDeckEqKill = usePlayerStore((s) => s.toggleDeckEqKill)
  const resetDeckEq = usePlayerStore((s) => s.resetDeckEq)
  const setDeckFilter = usePlayerStore((s) => s.setDeckFilter)
  const setDeckChannelGain = usePlayerStore((s) => s.setDeckChannelGain)
  const setCrossfader = usePlayerStore((s) => s.setCrossfader)
  const [pflNoticeDismissed, setPflNoticeDismissed] = useState(false)

  useEffect(() => {
    if (!pflNotice) {
      setPflNoticeDismissed(false)
    }
  }, [pflNotice])

  const deckA = telemetry.decks.A
  const deckB = telemetry.decks.B
  const tr = telemetry.transition

  const crossfaderPos = Math.max(0, Math.min(1, telemetry.crossfader ?? 0))

  const standbyTrack =
    telemetry.activeDeckId === 'A'
      ? deckB.track ?? autoDjQueue[0]?.track ?? null
      : deckA.track ?? autoDjQueue[0]?.track ?? null
  const primaryTrack = telemetry.decks[telemetry.activeDeckId].track

  const harmonicMatch = getCamelotCompatibility(
    primaryTrack?.camelotKey ?? null,
    standbyTrack?.camelotKey ?? null
  )
  const harmonicMatchPct = Math.round(harmonicMatch.score * 100)

  const makeDeckHandlers = useCallback(
    (deckId: DeckId) => ({
      onLoadTrack: (track: TrackRecord) => {
        void loadTrackToDeck(deckId, track, { autoplay: false })
      },
      onUnload: () => unloadDeck(deckId),
      onTogglePlayPause: () => {
        void toggleDeckPlayPause(deckId)
      },
      onSeek: (timeSec: number) => seekDeck(deckId, timeSec),
      onScratchStart: () => startDeckScratch(deckId),
      onScratchMove: (deltaSec: number, velocityRatio: number) =>
        scratchDeck(deckId, deltaSec, velocityRatio),
      onScratchEnd: () => endDeckScratch(deckId),
      onSetPlaybackRate: (rate: number) => setDeckPlaybackRate(deckId, rate),
      onNudgePlaybackRate: (delta: number) => nudgeDeckPlaybackRate(deckId, delta),
      onSyncBpm: () => syncDeckBpm(deckId),
      onSetCuePoint: () => setDeckCuePoint(deckId),
      onJumpToCue: () => jumpToDeckCue(deckId),
      onJumpHotCue: (slot: HotCueIndex) => {
        void jumpDeckHotCue(deckId, slot)
      },
      onClearHotCue: (slot: HotCueIndex) => {
        void clearDeckHotCue(deckId, slot)
      },
      onAlignBeatgrid: () => {
        void setBeatgridToCurrentTime(deckId)
      },
      onNudgeBeatgrid: (delta: number) => {
        void nudgeDeckBeatgrid(deckId, delta)
      },
      onResetBeatgrid: () => {
        void setDeckBeatgridOffset(deckId, null)
      },
      onTogglePfl: () => {
        const current = usePlayerStore.getState().telemetry.decks[deckId].pflEnabled
        setDeckPfl(deckId, !current)
      },
      onToggleLoop: () => toggleDeckLoop(deckId),
      onSetLoopBeats: (beats: 4 | 8 | 16) => setDeckLoopBeats(deckId, beats)
    }),
    [
      loadTrackToDeck,
      unloadDeck,
      toggleDeckPlayPause,
      seekDeck,
      startDeckScratch,
      scratchDeck,
      endDeckScratch,
      setDeckPlaybackRate,
      nudgeDeckPlaybackRate,
      syncDeckBpm,
      setDeckCuePoint,
      jumpToDeckCue,
      jumpDeckHotCue,
      clearDeckHotCue,
      setBeatgridToCurrentTime,
      nudgeDeckBeatgrid,
      setDeckBeatgridOffset,
      setDeckPfl,
      toggleDeckLoop,
      setDeckLoopBeats
    ]
  )

  const deckAHandlers = useMemo(() => makeDeckHandlers('A'), [makeDeckHandlers])
  const deckBHandlers = useMemo(() => makeDeckHandlers('B'), [makeDeckHandlers])

  const eqKillA = deckA.eqKill ?? { low: false, mid: false, high: false }
  const eqKillB = deckB.eqKill ?? { low: false, mid: false, high: false }
  const hasEqModA =
    Math.abs(deckA.eq.low) > 0.05 ||
    Math.abs(deckA.eq.mid) > 0.05 ||
    Math.abs(deckA.eq.high) > 0.05 ||
    eqKillA.low ||
    eqKillA.mid ||
    eqKillA.high
  const hasEqModB =
    Math.abs(deckB.eq.low) > 0.05 ||
    Math.abs(deckB.eq.mid) > 0.05 ||
    Math.abs(deckB.eq.high) > 0.05 ||
    eqKillB.low ||
    eqKillB.mid ||
    eqKillB.high

  const renderDeckKnobColumn = (
    deckId: DeckId,
    deck: DeckTelemetry,
    eqKill: { low: boolean; mid: boolean; high: boolean },
    hasEqMod: boolean
  ) => {
    const accentRgb = deckId === 'A' ? 'var(--deck-a-rgb)' : 'var(--deck-b-rgb)'
    return (
      <div className="flex flex-col items-center justify-between gap-2">
        <div className="flex flex-col items-center gap-2">
          <RotaryKnob
            label="HIGH"
            value={deck.eq.high}
            min={-24}
            max={12}
            step={0.5}
            defaultValue={0}
            accentRgb={accentRgb}
            killed={eqKill.high}
            showKill
            size={38}
            ariaLabel={`Deck ${deckId} High EQ`}
            formatValue={formatEqDb}
            onChange={(val) => setDeckEq(deckId, 'high', val)}
            onToggleKill={() => toggleDeckEqKill(deckId, 'high')}
          />
          <RotaryKnob
            label="MID"
            value={deck.eq.mid}
            min={-24}
            max={12}
            step={0.5}
            defaultValue={0}
            accentRgb={accentRgb}
            killed={eqKill.mid}
            showKill
            size={38}
            ariaLabel={`Deck ${deckId} Mid EQ`}
            formatValue={formatEqDb}
            onChange={(val) => setDeckEq(deckId, 'mid', val)}
            onToggleKill={() => toggleDeckEqKill(deckId, 'mid')}
          />
          <RotaryKnob
            label="LOW"
            value={deck.eq.low}
            min={-24}
            max={12}
            step={0.5}
            defaultValue={0}
            accentRgb={accentRgb}
            killed={eqKill.low}
            showKill
            size={38}
            ariaLabel={`Deck ${deckId} Low EQ`}
            formatValue={formatEqDb}
            onChange={(val) => setDeckEq(deckId, 'low', val)}
            onToggleKill={() => toggleDeckEqKill(deckId, 'low')}
          />
          <RotaryKnob
            label="FILTER"
            value={deck.filterValue ?? 0}
            min={-1}
            max={1}
            step={0.02}
            defaultValue={0}
            bipolar
            accentRgb={accentRgb}
            size={38}
            ariaLabel={`Deck ${deckId} color filter`}
            formatValue={formatFilterReadout}
            onChange={(val) => setDeckFilter(deckId, val)}
          />
        </div>

        <button
          type="button"
          onClick={() => resetDeckEq(deckId)}
          title={`Reset Deck ${deckId} 3-band EQ & kills to flat`}
          aria-label={`Reset Deck ${deckId} EQ`}
          className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${FOCUS_RING} ${
            hasEqMod
              ? 'border-white/25 bg-white/10 text-white hover:bg-white/20'
              : 'border-white/10 bg-surfaceInset text-slate-400 hover:text-slate-200'
          }`}
        >
          <RotateCcw className="h-3 w-3" />
          <span>Reset EQ</span>
        </button>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-2.5">
      {/* Compact Mix Style & Transition Header Bar */}
      <div className="rounded-2xl border border-white/[0.08] bg-surface1 px-2.5 py-1.5">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          {/* Mix Style */}
          <div className="flex items-center gap-1.5">
            <Sliders className="h-3.5 w-3.5 shrink-0 text-accentGlow" />
            <div className="inline-flex rounded-xl border border-white/10 bg-surfaceInset p-0.5">
              {MIX_STYLES.map((style) => {
                const active = autoDjConfig.mixStyle === style.id
                return (
                  <button
                    key={style.id}
                    type="button"
                    title={style.hint}
                    onClick={() => updateAutoDjConfig({ mixStyle: style.id })}
                    className={`whitespace-nowrap rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors ${FOCUS_RING} ${
                      active
                        ? 'bg-accent text-white shadow-glow'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {style.label}
                  </button>
                )
              })}
            </div>
          </div>

          {/* Duration Mode & Value */}
          <div className="flex items-center gap-1.5">
            <div className="inline-flex rounded-lg border border-white/10 bg-surfaceInset p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => updateAutoDjConfig({ durationMode: 'fixed' })}
                className={`rounded px-1.5 py-0.5 font-semibold transition-colors ${FOCUS_RING} ${
                  autoDjConfig.durationMode === 'fixed'
                    ? 'bg-white/15 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Sec
              </button>
              <button
                type="button"
                onClick={() => updateAutoDjConfig({ durationMode: 'bars' })}
                className={`rounded px-1.5 py-0.5 font-semibold transition-colors ${FOCUS_RING} ${
                  autoDjConfig.durationMode === 'bars'
                    ? 'bg-white/15 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Bars
              </button>
            </div>

            {autoDjConfig.durationMode === 'fixed' ? (
              <div className="flex items-center gap-1.5">
                <input
                  type="range"
                  min={4}
                  max={16}
                  step={1}
                  disabled={autoDjConfig.mixStyle === 'quick-cut'}
                  value={autoDjConfig.durationSec}
                  onChange={(e) => updateAutoDjConfig({ durationSec: Number(e.target.value) })}
                  aria-label="Transition duration in seconds"
                  className="studio-range w-14 disabled:opacity-40"
                />
                <span className="w-7 font-mono text-[11px] tabular-nums text-white">
                  {autoDjConfig.mixStyle === 'quick-cut' ? '0.5s' : `${autoDjConfig.durationSec}s`}
                </span>
              </div>
            ) : (
              <div className="inline-flex rounded-lg border border-white/10 bg-surfaceInset p-0.5">
                {BAR_OPTIONS.map((bars) => (
                  <button
                    key={bars}
                    type="button"
                    disabled={autoDjConfig.mixStyle === 'quick-cut'}
                    onClick={() => updateAutoDjConfig({ durationBars: bars })}
                    className={`rounded-md px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums transition-colors disabled:opacity-40 ${FOCUS_RING} ${
                      autoDjConfig.durationBars === bars
                        ? 'bg-accent/30 text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {bars}B
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Tempo Match, Manual Mix Trigger & Party TV Shortcut */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() =>
                updateAutoDjConfig({ tempoMatchEnabled: !autoDjConfig.tempoMatchEnabled })
              }
              className={`inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-lg border px-2 text-[11px] font-semibold transition-colors ${FOCUS_RING} ${
                autoDjConfig.tempoMatchEnabled
                  ? 'border-accentGlow/40 bg-accentGlow/15 text-accentGlow'
                  : 'border-white/10 bg-surfaceInset text-slate-400 hover:text-white'
              }`}
              title={`Pitch-sync tracks within ±${autoDjConfig.tempoMatchMaxPct}% during overlap`}
            >
              <Activity className="h-3 w-3 shrink-0" />
              <span className="font-mono tabular-nums">Tempo ±{autoDjConfig.tempoMatchMaxPct}%</span>
            </button>

            <button
              type="button"
              onClick={() => void triggerManualCrossfade()}
              className={`inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-lg bg-accent px-2.5 text-[11px] font-semibold text-white shadow-glow hover:brightness-110 transition-colors ${FOCUS_RING}`}
            >
              <Shuffle className="h-3 w-3 shrink-0" />
              <span>Mix Now</span>
            </button>

            {partyActive && (
              <button
                type="button"
                onClick={() => setTvModeOpen(true)}
                title={
                  tvModeOpen
                    ? 'Focus Party TV Window (separate window for TV / second monitor)'
                    : 'Open Party TV Display in a separate window'
                }
                aria-label="Open Party TV Display window"
                className={`inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-lg border px-2 text-[11px] font-semibold transition-colors ${FOCUS_RING} ${
                  tvModeOpen
                    ? 'border-emerald-400/45 bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30'
                    : 'border-accent/45 bg-accent/15 text-white hover:bg-accent/25'
                }`}
              >
                <Tv className="h-3.5 w-3.5 shrink-0" />
                <span>{tvModeOpen ? 'TV Live' : 'TV'}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Dismissible Single-Device PFL Hint Banner */}
      {pflNotice && !pflNoticeDismissed && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-400/35 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-100">
          <div className="flex min-w-0 items-center gap-2">
            <Headphones className="h-3.5 w-3.5 shrink-0 text-amber-300" />
            <span className="truncate">{pflNotice}</span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => useLibraryStore.getState().setView('settings')}
              className={`rounded-md border border-amber-300/40 bg-amber-400/20 px-2 py-0.5 text-[11px] font-semibold text-amber-100 hover:bg-amber-400/30 transition-colors ${FOCUS_RING}`}
            >
              Settings → Audio
            </button>
            <button
              type="button"
              onClick={() => setPflNoticeDismissed(true)}
              aria-label="Dismiss headphone cue notice"
              className={`flex h-5 w-5 items-center justify-center rounded-md text-amber-200/80 hover:bg-white/10 hover:text-white transition-colors ${FOCUS_RING}`}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Full-Width Stacked Dual Waveform */}
      <StackedDualWaveform
        deckA={deckA}
        deckB={deckB}
        showCueMarkers={showWaveformCues}
        onSeekDeck={seekDeck}
        onJumpHotCue={(deckId, slot) => {
          void jumpDeckHotCue(deckId, slot)
        }}
      />

      {/* 3-Column Hardware Console: Deck A | Center Mixer | Deck B */}
      <div className="grid flex-1 grid-cols-1 items-stretch gap-2.5 lg:grid-cols-[1fr_270px_1fr] xl:grid-cols-[1fr_300px_1fr]">
        <DeckCard
          deck={deckA}
          oppositeDeck={deckB}
          isActiveDeck={telemetry.activeDeckId === 'A'}
          {...deckAHandlers}
        />

        {/* Center 2-Column Hardware Mixer */}
        <section
          aria-label="Hardware Mixer Console"
          className="flex flex-col justify-between gap-3 rounded-2xl border border-white/[0.08] bg-surface1 p-3"
        >
          {/* Output / Transition Header */}
          <div className="flex items-center justify-between gap-1.5 border-b border-white/[0.06] pb-2 text-[11px]">
            <div className="flex min-w-0 items-center gap-1.5">
              <Disc3
                className={`h-3.5 w-3.5 shrink-0 ${
                  tr.active ? 'animate-spin text-accentGlow' : 'text-slate-400'
                }`}
              />
              <span className="truncate font-semibold text-slate-200">
                {tr.active
                  ? `Mixing ${tr.fromDeck}→${tr.toDeck} (${Math.round(tr.progress * 100)}%)`
                  : `Output: Deck ${telemetry.activeDeckId}`}
              </span>
            </div>
            {tr.active && tr.bpmDeltaPct !== null && (
              <span className="shrink-0 rounded-full border border-accentGlow/30 bg-accentGlow/10 px-1.5 py-px font-mono text-[11px] tabular-nums text-accentGlow">
                {tr.tempoMatched ? 'Synced' : 'Free'} ({tr.bpmDeltaPct >= 0 ? '+' : ''}
                {tr.bpmDeltaPct}%)
              </span>
            )}
          </div>

          {/* 3-Part Mixer Grid: Deck A Knobs | Stereo VU + Channel Faders | Deck B Knobs */}
          <div className="grid grid-cols-[1fr_auto_1fr] items-stretch gap-2">
            {renderDeckKnobColumn('A', deckA, eqKillA, hasEqModA)}

            {/* Center Stereo LED VU + Vertical Channel Faders */}
            <div className="flex flex-col items-center justify-between gap-3 px-1">
              <StereoVuMeter deckA={deckA} deckB={deckB} />

              <div className="flex items-end justify-center gap-2">
                <VerticalChannelFader
                  deckId="A"
                  value={deckA.channelGain ?? 1}
                  onChange={(gain) => setDeckChannelGain('A', gain)}
                />
                <VerticalChannelFader
                  deckId="B"
                  value={deckB.channelGain ?? 1}
                  onChange={(gain) => setDeckChannelGain('B', gain)}
                />
              </div>
            </div>

            {renderDeckKnobColumn('B', deckB, eqKillB, hasEqModB)}
          </div>

          {/* Bottom Crossfader & Harmonic Bridge */}
          <div className="space-y-2 border-t border-white/[0.06] pt-2.5">
            <CrossfaderControl
              telemetryCrossfader={crossfaderPos}
              deckAGain={deckA.crossfadeGain}
              deckBGain={deckB.crossfadeGain}
              onCrossfaderChange={setCrossfader}
            />

            <div className="flex justify-center">
              <span
                data-testid="harmonic-match-badge"
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium tabular-nums ${
                  harmonicMatch.compatible
                    ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                    : 'border-white/10 bg-surfaceInset text-slate-300'
                }`}
              >
                {primaryTrack?.camelotKey && standbyTrack?.camelotKey
                  ? `${harmonicMatchPct}% Harmonic Match · ${primaryTrack.camelotKey} → ${standbyTrack.camelotKey}`
                  : `Harmonic: ${tr.keyCompatibilityLabel ?? harmonicMatch.relation}`}
              </span>
            </div>
          </div>
        </section>

        <DeckCard
          deck={deckB}
          oppositeDeck={deckA}
          isActiveDeck={telemetry.activeDeckId === 'B'}
          {...deckBHandlers}
        />
      </div>
    </div>
  )
}
