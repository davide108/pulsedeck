import { memo, useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import {
  Activity,
  ArrowUpFromLine,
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
  Volume2,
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
import { WaveformScrubber } from '@/components/player/WaveformScrubber'
import { useLibraryStore } from '@/store/useLibraryStore'
import { usePartyStore } from '@/store/usePartyStore'
import { usePlayerStore } from '@/store/usePlayerStore'
import { getDraggedTrackId, hasTrackDragData } from '@/utils/deckDrag'
import { formatBpm, formatDuration, formatPitchShift } from '@/utils/format'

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

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70'

function EqMeterBand({
  label,
  valueDb,
  killed,
  accentClass,
  boostAccentClass,
  boostTextClass,
  onChange,
  onToggleKill,
  onResetBand
}: {
  label: string
  valueDb: number
  killed: boolean
  accentClass: string
  boostAccentClass: string
  boostTextClass: string
  onChange: (db: number) => void
  onToggleKill: () => void
  onResetBand: () => void
}) {
  // Map -24..+12 dB -> 0..100%
  const pct = killed ? 0 : Math.max(0, Math.min(100, ((valueDb + 24) / 36) * 100))
  const isCut = !killed && valueDb < -0.5
  const isBoost = !killed && valueDb > 0.5

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-1 text-[11px]">
        <button
          type="button"
          onDoubleClick={onResetBand}
          title={`Double-click to reset ${label} EQ to 0 dB`}
          className={`rounded font-semibold uppercase tracking-wide text-slate-400 hover:text-slate-100 transition-colors ${FOCUS_RING}`}
        >
          {label}
        </button>

        <div className="flex items-center gap-1">
          <span
            className={`font-mono text-[11px] tabular-nums ${
              killed
                ? 'font-bold text-rose-300'
                : isCut
                  ? 'text-rose-300'
                  : isBoost
                    ? boostTextClass
                    : 'text-slate-300'
            }`}
          >
            {killed ? 'KILL' : valueDb > 0 ? `+${valueDb.toFixed(1)}` : valueDb.toFixed(1)}
          </span>
          <button
            type="button"
            onClick={onToggleKill}
            title={killed ? `Unkill ${label} EQ` : `Kill ${label} EQ`}
            aria-label={`Kill ${label} EQ`}
            aria-pressed={killed}
            className={`flex h-5 w-5 items-center justify-center rounded border font-mono text-[11px] font-bold transition-all ${FOCUS_RING} ${
              killed
                ? 'border-rose-400/70 bg-rose-500/35 text-rose-100 shadow-[0_0_8px_rgba(244,63,94,0.4)]'
                : 'border-white/12 bg-white/[0.04] text-slate-400 hover:border-rose-400/45 hover:text-rose-200'
            }`}
          >
            K
          </button>
        </div>
      </div>

      <div
        className={`relative h-2 w-full overflow-hidden rounded-full bg-white/10 ${
          killed ? 'opacity-50' : ''
        }`}
        onDoubleClick={onResetBand}
      >
        {/* 0 dB unity marker (24 / 36 = 66.67%) */}
        <div
          className="pointer-events-none absolute top-0 bottom-0 w-px bg-white/30"
          style={{ left: '66.67%' }}
        />
        <div
          className={`h-full rounded-full transition-all duration-75 ${
            killed
              ? 'bg-rose-500/40'
              : isCut
                ? 'bg-rose-400/80'
                : isBoost
                  ? boostAccentClass
                  : accentClass
          }`}
          style={{ width: `${pct}%` }}
        />
        <input
          type="range"
          min={-24}
          max={12}
          step={0.5}
          value={valueDb}
          onChange={(e) => onChange(Number(e.target.value))}
          onDoubleClick={onResetBand}
          aria-label={`${label} EQ gain`}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
      </div>
    </div>
  )
}

interface DeckCardProps {
  deck: DeckTelemetry
  oppositeDeck: DeckTelemetry
  isActiveDeck: boolean
  showCueMarkers: boolean
  onLoadTrack: (track: TrackRecord) => void
  onUnload: () => void
  onTogglePlayPause: () => void
  onSeek: (sec: number) => void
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
  onEqChange: (band: keyof DeckEqState, db: number) => void
  onToggleEqKill: (band: keyof DeckEqState) => void
  onResetEq: () => void
  onFilterChange: (value: number) => void
  onChannelGainChange: (gain: number) => void
}

const DeckCard = memo(function DeckCard({
  deck,
  oppositeDeck,
  isActiveDeck,
  showCueMarkers,
  onLoadTrack,
  onUnload,
  onTogglePlayPause,
  onSeek,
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
  onSetLoopBeats,
  onEqChange,
  onToggleEqKill,
  onResetEq,
  onFilterChange,
  onChannelGainChange
}: DeckCardProps) {
  const [isDragOver, setIsDragOver] = useState(false)
  const [justDropped, setJustDropped] = useState(false)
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
  const duration = deck.duration || track?.duration || 0
  const eqKill = deck.eqKill ?? { low: false, mid: false, high: false }
  const filterValue = deck.filterValue ?? 0
  const channelGain = deck.channelGain ?? 1
  const cuePointSec = deck.cuePointSec ?? 0
  const loopEnabled = deck.loopEnabled ?? false
  const loopBeats = deck.loopBeats ?? 4
  const loopStartSec = deck.loopStartSec ?? null
  const loopEndSec = deck.loopEndSec ?? null

  const isDeckPlaying =
    deck.status === 'playing' || deck.status === 'fading-in' || deck.status === 'fading-out'
  const hasPitchShift = Math.abs(deck.playbackRate - 1) > 0.001
  const hasEqModification =
    Math.abs(deck.eq.low) > 0.05 ||
    Math.abs(deck.eq.mid) > 0.05 ||
    Math.abs(deck.eq.high) > 0.05 ||
    eqKill.low ||
    eqKill.mid ||
    eqKill.high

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

  const filterLabel =
    filterValue < -0.02
      ? `LPF ${Math.round(Math.abs(filterValue) * 100)}%`
      : filterValue > 0.02
        ? `HPF ${Math.round(filterValue * 100)}%`
        : 'FLAT'

  // Loop & cue overlay geometry on waveform
  const loopOverlay =
    loopEnabled &&
    duration > 0 &&
    loopStartSec !== null &&
    loopEndSec !== null &&
    loopEndSec > loopStartSec
      ? {
          leftPct: Math.max(0, Math.min(100, (loopStartSec / duration) * 100)),
          widthPct: Math.max(
            1,
            Math.min(100, ((loopEndSec - loopStartSec) / duration) * 100)
          )
        }
      : null

  const cueMarkerPct =
    track && duration > 0 && cuePointSec > 0.05
      ? Math.max(0, Math.min(100, (cuePointSec / duration) * 100))
      : null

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

  const filterFillLeftPct = filterValue >= 0 ? 50 : Math.max(0, ((filterValue + 1) / 2) * 100)
  const filterFillWidthPct = Math.min(50, Math.abs(filterValue) * 50)

  const deckChassisClass = justDropped
    ? isDeckA
      ? 'border-deckA shadow-[0_0_24px_rgb(var(--deck-a-rgb)/0.42)]'
      : 'border-deckB shadow-[0_0_24px_rgb(var(--deck-b-rgb)/0.42)]'
    : isActiveDeck
      ? isDeckA
        ? 'border-deckA/50 shadow-[0_0_26px_-10px_rgb(var(--deck-a-rgb)/0.38)]'
        : 'border-deckB/50 shadow-[0_0_26px_-10px_rgb(var(--deck-b-rgb)/0.38)]'
      : deck.status === 'fading-out'
        ? 'border-amber-500/35'
        : 'border-white/[0.08]'

  return (
    <div
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      data-deck-id={deck.deckId}
      className={`relative rounded-2xl border bg-[#11131C]/95 p-2.5 transition-all ${deckChassisClass}`}
    >
      {/* Drag & Drop Hardware Overlay */}
      {isDragOver && (
        <div
          className={`pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center rounded-2xl border-2 border-dashed bg-[#0B0D13]/85 backdrop-blur-[2px] transition-all ${
            isDeckA
              ? 'border-deckA shadow-[inset_0_0_32px_rgb(var(--deck-a-rgb)/0.28)]'
              : 'border-deckB shadow-[inset_0_0_32px_rgb(var(--deck-b-rgb)/0.28)]'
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
        <div className="flex items-center gap-2">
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

        <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
          <button
            type="button"
            onClick={onTogglePfl}
            aria-pressed={deck.pflEnabled}
            aria-label={`Headphone Cue (PFL) Deck ${deck.deckId}`}
            title={
              deck.pflEnabled
                ? `Headphone Cue (PFL) ON for Deck ${deck.deckId} — click to disable`
                : `Headphone Cue (PFL) OFF — click to preview Deck ${deck.deckId} in headphones`
            }
            className={`inline-flex h-6 items-center gap-1 rounded-md border px-2 font-mono text-[11px] font-bold transition-all ${FOCUS_RING} ${
              deck.pflEnabled
                ? 'border-amber-400/75 bg-amber-400/20 text-amber-200 shadow-[0_0_10px_rgba(251,191,36,0.35)]'
                : 'border-white/10 bg-[#0B0D13] text-slate-400 hover:border-white/25 hover:text-slate-100'
            }`}
          >
            <Headphones className="h-3 w-3 shrink-0" />
            <span>PFL</span>
          </button>
          <span className="text-slate-400">
            Out{' '}
            <strong className="text-slate-100">
              {Math.round(deck.crossfadeGain * channelGain * 100)}%
            </strong>
          </span>
          {track && (
            <span className="rounded bg-[#0B0D13] px-1.5 py-0.5 text-[11px] text-slate-300 ring-1 ring-inset ring-white/[0.06]">
              RG {deck.normalizationGain.toFixed(2)}x
            </span>
          )}
        </div>
      </div>

      {/* Track Info + BPM / Pitch / Key */}
      <div className="mt-2 flex items-center gap-2.5">
        <ArtworkCover
          artworkPath={track?.artworkPath}
          alt={track?.album || `Deck ${deck.deckId}`}
          className="h-10 w-10 shrink-0"
          iconClassName="h-4 w-4"
          roundedClassName="rounded-lg"
        />

        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-semibold leading-tight text-white">
            {track?.title ?? `Deck ${deck.deckId} Empty`}
          </p>
          <p className="truncate text-[11px] text-slate-400">
            {track?.artist ?? 'Drag & drop a track here or click A / B in the browser'}
          </p>

          <div className="mt-0.5 flex flex-wrap items-center gap-1">
            <span className="inline-flex items-center gap-1 rounded-md bg-[#0B0D13] px-1.5 py-px font-mono text-[11px] tabular-nums text-white ring-1 ring-inset ring-white/[0.07]">
              <Gauge className={`h-3 w-3 ${isDeckA ? 'text-deckA' : 'text-deckB'}`} />
              {effectiveBpmValue
                ? `${effectiveBpmValue.toFixed(1)} BPM`
                : `${formatBpm(track?.bpm)} BPM`}
            </span>

            <span
              className={`rounded-md px-1.5 py-px font-mono text-[11px] tabular-nums ring-1 ring-inset ${
                hasPitchShift
                  ? isDeckA
                    ? 'bg-deckA/15 font-semibold text-deckA ring-deckA/45'
                    : 'bg-deckB/15 font-semibold text-deckB ring-deckB/45'
                  : 'bg-[#0B0D13] text-slate-400 ring-white/[0.07]'
              }`}
              title={`Playback rate: ${deck.playbackRate.toFixed(4)}x`}
            >
              {pitchPctText}
            </span>

            <KeyBadge camelotKey={track?.camelotKey ?? null} showMusicalName size="xs" />
            {track && <EnergyMeter energy={track.energy} showValue={false} />}
          </div>
        </div>
      </div>

      {/* Inset Well 1: Interactive Live Waveform + Cue & Loop Visuals */}
      <div className="mt-2 rounded-xl bg-[#0B0D13] px-2 py-1 shadow-[inset_0_1px_2px_rgba(0,0,0,0.65)] ring-1 ring-inset ring-white/[0.06]">
        <div className="relative">
          <WaveformScrubber
            peaks={track?.waveformPeaks}
            duration={duration}
            currentTime={deck.currentTime}
            introCueSec={track?.introCueSec}
            outroCueSec={track?.outroCueSec}
            hotCues={track?.hotCues}
            bpm={track?.bpm}
            beatgridOffsetSec={track?.beatgridOffsetSec}
            showCueMarkers={showCueMarkers}
            interactive={Boolean(track)}
            onSeek={onSeek}
            height={36}
            accentColorRgb={isDeckA ? 'var(--deck-a-rgb)' : 'var(--deck-b-rgb)'}
          />

          {/* Active Loop Region Highlight */}
          {loopOverlay && (
            <div
              className="pointer-events-none absolute top-0 bottom-0 border-x border-emerald-400/80 bg-emerald-400/20"
              style={{
                left: `${loopOverlay.leftPct}%`,
                width: `${loopOverlay.widthPct}%`
              }}
            >
              <span className="absolute top-0.5 left-1 rounded bg-emerald-500/90 px-1 py-px font-mono text-[10px] font-bold text-slate-950">
                {loopBeats}B
              </span>
            </div>
          )}

          {/* User Cue Point Marker */}
          {cueMarkerPct !== null && (
            <div
              className="pointer-events-none absolute top-0 bottom-0 w-px bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.9)]"
              style={{ left: `${cueMarkerPct}%` }}
            >
              <span className="absolute bottom-0.5 left-1 rounded bg-amber-400/95 px-1 py-px font-mono text-[10px] font-bold text-slate-950">
                CUE
              </span>
            </div>
          )}
        </div>

        <div className="mt-0.5 flex items-center justify-between font-mono text-[11px] tabular-nums text-slate-400">
          <span>{formatDuration(deck.currentTime)}</span>
          {track && (
            <span className="text-[11px] text-amber-300/90">
              CUE {formatDuration(cuePointSec)}
              {loopEnabled ? ` · LOOP ${loopBeats}B` : ''}
            </span>
          )}
          <span>-{formatDuration(Math.max(0, duration - deck.currentTime))}</span>
        </div>
      </div>

      {/* Inset Well 2: Unified Transport + Loop, Hot Cues + Beatgrid, and Tempo Fader */}
      <div className="mt-2 divide-y divide-white/[0.06] rounded-xl bg-[#0B0D13] px-2 py-1.5 ring-1 ring-inset ring-white/[0.06]">
        {/* Group 1: Transport & Loop Controls */}
        <div className="space-y-1.5 pb-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={!track}
              onClick={onTogglePlayPause}
              title={isDeckPlaying ? `Pause Deck ${deck.deckId}` : `Play Deck ${deck.deckId}`}
              aria-label={isDeckPlaying ? `Pause Deck ${deck.deckId}` : `Play Deck ${deck.deckId}`}
              className={`inline-flex h-7 min-w-[76px] flex-1 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-all disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS_RING} ${
                isDeckPlaying
                  ? isDeckA
                    ? 'border-deckA/75 bg-deckA/25 text-white shadow-[0_0_14px_rgb(var(--deck-a-rgb)/0.3)]'
                    : 'border-deckB/75 bg-deckB/25 text-white shadow-[0_0_14px_rgb(var(--deck-b-rgb)/0.3)]'
                  : 'border-white/15 bg-white/[0.07] text-white hover:bg-white/15'
              }`}
            >
              {isDeckPlaying ? (
                <>
                  <Pause className={`h-3.5 w-3.5 shrink-0 ${isDeckA ? 'text-deckA' : 'text-deckB'}`} />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5 shrink-0" />
                  <span>Play</span>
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
              className={`inline-flex h-7 items-center justify-center rounded-lg border border-amber-400/35 bg-amber-500/15 px-2.5 text-[11px] font-bold tracking-wide text-amber-200 hover:bg-amber-500/25 transition-colors disabled:cursor-not-allowed disabled:opacity-35 ${FOCUS_RING}`}
            >
              CUE
            </button>

            <button
              type="button"
              disabled={!track}
              onClick={onSetCuePoint}
              title="Set Cue point at current playback position"
              aria-label={`Set cue point on Deck ${deck.deckId}`}
              className={`inline-flex h-7 items-center justify-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2 text-[11px] font-semibold text-slate-300 hover:border-amber-400/40 hover:bg-amber-500/15 hover:text-amber-200 transition-colors disabled:cursor-not-allowed disabled:opacity-35 ${FOCUS_RING}`}
            >
              <Crosshair className="h-3 w-3 shrink-0" />
              <span>Set</span>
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
              className={`inline-flex h-7 items-center justify-center gap-1 rounded-lg border px-2 text-[11px] font-bold tracking-wide transition-colors disabled:cursor-not-allowed disabled:opacity-35 ${FOCUS_RING} ${
                isBpmSynced
                  ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200'
                  : 'border-white/10 bg-white/[0.04] text-slate-200 hover:bg-white/10 hover:text-white'
              }`}
            >
              <Link2 className="h-3 w-3 shrink-0" />
              <span>SYNC</span>
            </button>

            <button
              type="button"
              disabled={!track}
              onClick={onUnload}
              title={`Eject / clear Deck ${deck.deckId}`}
              aria-label={`Eject Deck ${deck.deckId}`}
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-slate-400 hover:border-rose-400/40 hover:bg-rose-500/15 hover:text-rose-200 transition-colors disabled:cursor-not-allowed disabled:opacity-35 ${FOCUS_RING}`}
            >
              <ArrowUpFromLine className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Inline Loop Row */}
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              disabled={!track}
              onClick={onToggleLoop}
              aria-pressed={loopEnabled}
              title={loopEnabled ? 'Disable beat loop' : `Enable ${loopBeats}-beat loop`}
              className={`inline-flex h-6 items-center gap-1.5 rounded-md border px-2.5 text-[11px] font-semibold transition-all disabled:cursor-not-allowed disabled:opacity-35 ${FOCUS_RING} ${
                loopEnabled
                  ? 'border-emerald-400/60 bg-emerald-500/25 text-emerald-200 shadow-[0_0_10px_rgba(16,185,129,0.28)]'
                  : 'border-white/10 bg-white/[0.04] text-slate-300 hover:bg-white/10 hover:text-white'
              }`}
            >
              <Repeat className="h-3 w-3" />
              <span>Loop</span>
            </button>

            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                Beats
              </span>
              <div className="inline-flex rounded-md border border-white/10 bg-black/40 p-0.5">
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
          </div>
        </div>

        {/* Group 2: Hot Cues (1–4) + Compact Beatgrid Alignment */}
        <div className="space-y-1.5 py-1.5">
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
                            backgroundColor: `${color}26`,
                            boxShadow: `0 0 10px ${color}2e`
                          }
                        : undefined
                    }
                    className={`flex h-6 w-full items-center justify-between gap-1 rounded-lg border px-1 font-mono text-[11px] transition-all disabled:cursor-not-allowed disabled:opacity-35 ${FOCUS_RING} ${
                      cue
                        ? 'font-semibold text-white hover:brightness-125'
                        : 'border-dashed border-white/15 bg-white/[0.02] text-slate-400 hover:border-white/30 hover:bg-white/[0.05] hover:text-slate-100'
                    }`}
                  >
                    <span
                      className="inline-flex h-4 w-3.5 shrink-0 items-center justify-center rounded text-[10px] font-bold"
                      style={
                        cue
                          ? { backgroundColor: color, color: '#090d16' }
                          : { backgroundColor: `${color}26`, color }
                      }
                    >
                      {slotNum}
                    </span>
                    <span className={`min-w-0 flex-1 text-right tabular-nums tracking-tight ${cue ? 'text-[11px]' : 'text-[11px] text-slate-400'}`}>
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
                      className={`absolute top-1/2 right-0.5 flex h-4 w-4 -translate-y-1/2 items-center justify-center rounded bg-[#0B0D13]/90 text-white/80 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 hover:bg-rose-500/80 hover:text-white transition-all ${FOCUS_RING}`}
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  )}
                </div>
              )
            })}
          </div>

          <div className="flex items-center justify-between gap-1.5">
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
                className={`h-6 rounded-md border border-white/10 bg-white/[0.04] px-2 text-[11px] font-semibold text-slate-200 hover:border-accentGlow/40 hover:bg-accentGlow/15 hover:text-accentGlow transition-colors disabled:cursor-not-allowed disabled:opacity-35 ${FOCUS_RING}`}
              >
                Align
              </button>
              <button
                type="button"
                disabled={!track}
                onClick={() => onNudgeBeatgrid(-BEATGRID_NUDGE_STEP_SEC)}
                title="Shift beatgrid earlier by 10ms"
                className={`h-6 rounded-md border border-white/10 bg-white/[0.04] px-1.5 font-mono text-[11px] font-medium tabular-nums text-slate-300 hover:bg-white/15 hover:text-white transition-colors disabled:cursor-not-allowed disabled:opacity-35 ${FOCUS_RING}`}
              >
                -10ms
              </button>
              <button
                type="button"
                disabled={!track}
                onClick={() => onNudgeBeatgrid(BEATGRID_NUDGE_STEP_SEC)}
                title="Shift beatgrid later by 10ms"
                className={`h-6 rounded-md border border-white/10 bg-white/[0.04] px-1.5 font-mono text-[11px] font-medium tabular-nums text-slate-300 hover:bg-white/15 hover:text-white transition-colors disabled:cursor-not-allowed disabled:opacity-35 ${FOCUS_RING}`}
              >
                +10ms
              </button>
              {track?.beatgridOffsetSec != null && (
                <button
                  type="button"
                  onClick={onResetBeatgrid}
                  title="Reset saved beatgrid offset"
                  className={`h-6 rounded-md border border-white/10 bg-white/[0.04] px-1.5 text-[11px] font-medium text-slate-400 hover:border-rose-400/40 hover:bg-rose-500/15 hover:text-rose-200 transition-colors ${FOCUS_RING}`}
                >
                  Reset
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Group 3: Tempo / Pitch Fader */}
        <div className="pt-1.5">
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

          <div className="mt-1 flex items-center gap-2">
            <span className="font-mono text-[11px] tabular-nums text-slate-400">-12%</span>
            <div className="relative flex h-3.5 flex-1 items-center">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className={`h-full rounded-full ${isDeckA ? 'bg-deckA' : 'bg-deckB'}`}
                  style={{
                    marginLeft: `${pitchFillLeftPct}%`,
                    width: `${pitchFillWidthPct}%`
                  }}
                />
              </div>
              {/* Subtle center 0% detent tick */}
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
                  isDeckA
                    ? 'border-deckA/90 bg-slate-100'
                    : 'border-deckB/90 bg-slate-100'
                }`}
                style={{
                  left: `${Math.max(3, Math.min(97, ((deck.playbackRate - 0.88) / 0.24) * 100))}%`
                }}
              />
            </div>
            <span className="font-mono text-[11px] tabular-nums text-slate-400">+12%</span>
          </div>
        </div>
      </div>

      {/* Inset Well 3: Channel Mixer Strip (3-Band EQ + Kill + Color Filter + Channel Volume) */}
      <div className="mt-1.5 rounded-xl bg-[#0B0D13] p-2 ring-1 ring-inset ring-white/[0.06] space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Channel Mixer
          </span>
          <button
            type="button"
            onClick={onResetEq}
            title="Reset 3-band EQ & kills to flat"
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${FOCUS_RING} ${
              hasEqModification
                ? 'border-white/25 bg-white/10 text-white hover:bg-white/20'
                : 'border-white/10 bg-white/[0.03] text-slate-400 hover:text-slate-200'
            }`}
          >
            <RotateCcw className="h-3 w-3" />
            <span>Reset EQ</span>
          </button>
        </div>

        {/* 3-Band EQ + Kill */}
        <div className="grid grid-cols-3 gap-2">
          <EqMeterBand
            label="Low"
            valueDb={deck.eq.low}
            killed={eqKill.low}
            accentClass={isDeckA ? 'bg-deckA/85' : 'bg-deckB/85'}
            boostAccentClass={isDeckA ? 'bg-deckA' : 'bg-deckB'}
            boostTextClass={isDeckA ? 'text-deckA font-semibold' : 'text-deckB font-semibold'}
            onChange={(db) => onEqChange('low', db)}
            onToggleKill={() => onToggleEqKill('low')}
            onResetBand={() => onEqChange('low', 0)}
          />
          <EqMeterBand
            label="Mid"
            valueDb={deck.eq.mid}
            killed={eqKill.mid}
            accentClass={isDeckA ? 'bg-deckA/85' : 'bg-deckB/85'}
            boostAccentClass={isDeckA ? 'bg-deckA' : 'bg-deckB'}
            boostTextClass={isDeckA ? 'text-deckA font-semibold' : 'text-deckB font-semibold'}
            onChange={(db) => onEqChange('mid', db)}
            onToggleKill={() => onToggleEqKill('mid')}
            onResetBand={() => onEqChange('mid', 0)}
          />
          <EqMeterBand
            label="High"
            valueDb={deck.eq.high}
            killed={eqKill.high}
            accentClass={isDeckA ? 'bg-deckA/85' : 'bg-deckB/85'}
            boostAccentClass={isDeckA ? 'bg-deckA' : 'bg-deckB'}
            boostTextClass={isDeckA ? 'text-deckA font-semibold' : 'text-deckB font-semibold'}
            onChange={(db) => onEqChange('high', db)}
            onToggleKill={() => onToggleEqKill('high')}
            onResetBand={() => onEqChange('high', 0)}
          />
        </div>

        {/* Color Filter + Channel Volume */}
        <div className="grid grid-cols-2 gap-2.5 border-t border-white/[0.06] pt-1.5">
          {/* Color Filter (-1 LPF .. 0 Flat .. +1 HPF) */}
          <div className="space-y-0.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold uppercase tracking-wider text-slate-400">Filter</span>
              <button
                type="button"
                onClick={() => onFilterChange(0)}
                title="Reset filter to FLAT"
                className={`rounded font-mono text-[11px] tabular-nums transition-colors ${FOCUS_RING} ${
                  filterValue < -0.02
                    ? 'font-semibold text-amber-300 hover:text-white'
                    : filterValue > 0.02
                      ? 'font-semibold text-teal-300 hover:text-white'
                      : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {filterLabel}
              </button>
            </div>
            <div
              className="relative flex h-3.5 items-center"
              onDoubleClick={() => onFilterChange(0)}
              title="Color Filter: Left = LPF, Center = Flat, Right = HPF (Double-click to reset)"
            >
              <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className={`h-full rounded-full ${
                    filterValue < 0 ? 'bg-amber-400/90' : 'bg-teal-400/90'
                  }`}
                  style={{
                    marginLeft: `${filterFillLeftPct}%`,
                    width: `${filterFillWidthPct}%`
                  }}
                />
              </div>
              <div className="pointer-events-none absolute top-0.5 bottom-0.5 left-1/2 w-px bg-white/35" />
              <input
                type="range"
                min={-1}
                max={1}
                step={0.01}
                value={filterValue}
                onChange={(e) => onFilterChange(Number(e.target.value))}
                onDoubleClick={() => onFilterChange(0)}
                aria-label={`Deck ${deck.deckId} color filter`}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              />
              <div
                className="pointer-events-none absolute top-1/2 h-3 w-2 -translate-x-1/2 -translate-y-1/2 rounded-sm border border-white/60 bg-slate-100 shadow"
                style={{
                  left: `${Math.max(4, Math.min(96, ((filterValue + 1) / 2) * 100))}%`
                }}
              />
            </div>
          </div>

          {/* Channel Volume Fader (0%..100%) */}
          <div className="space-y-0.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="inline-flex items-center gap-1 font-semibold uppercase tracking-wider text-slate-400">
                <Volume2 className="h-3 w-3" />
                <span>Vol</span>
              </span>
              <span className="font-mono text-[11px] tabular-nums text-slate-200">
                {Math.round(channelGain * 100)}%
              </span>
            </div>
            <div className="relative flex h-3.5 items-center">
              <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className={`h-full rounded-full transition-all duration-75 ${
                    isDeckA ? 'bg-deckA' : 'bg-deckB'
                  }`}
                  style={{ width: `${Math.max(0, Math.min(100, channelGain * 100))}%` }}
                />
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={channelGain}
                onChange={(e) => onChannelGainChange(Number(e.target.value))}
                onDoubleClick={() => onChannelGainChange(1)}
                aria-label={`Deck ${deck.deckId} channel volume`}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              />
              <div
                className="pointer-events-none absolute top-1/2 h-3 w-2 -translate-x-1/2 -translate-y-1/2 rounded-sm border border-white/60 bg-slate-100 shadow"
                style={{
                  left: `${Math.max(4, Math.min(96, channelGain * 100))}%`
                }}
              />
            </div>
          </div>
        </div>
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
    <>
      {/* Interactive Crossfader Rail + Quick Snap Buttons */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => handleSnap(0)}
          title="Snap crossfader to Deck A"
          className={`h-7 min-w-[34px] rounded-lg border px-2 font-mono text-xs font-bold transition-all ${FOCUS_RING} ${
            displayPos <= 0.03
              ? 'border-deckA/75 bg-deckA/25 text-white shadow-[0_0_12px_rgb(var(--deck-a-rgb)/0.35)]'
              : 'border-white/10 bg-[#0B0D13] text-deckA hover:border-deckA/45 hover:bg-deckA/15'
          }`}
        >
          A
        </button>

        <div className="relative flex h-8 flex-1 items-center rounded-xl bg-[#0B0D13] px-3 shadow-[inset_0_1px_2px_rgba(0,0,0,0.7)] ring-1 ring-inset ring-white/[0.08]">
          <div
            className="h-1.5 w-full rounded-full"
            style={{
              background:
                'linear-gradient(90deg, rgb(var(--deck-a-rgb) / 0.75) 0%, rgba(255,255,255,0.16) 50%, rgb(var(--deck-b-rgb) / 0.75) 100%)'
            }}
          />
          {/* Center detent tick */}
          <div className="pointer-events-none absolute top-1.5 bottom-1.5 left-1/2 w-0.5 -translate-x-1/2 rounded-full bg-white/35" />
          {/* Tactile fader handle */}
          <div
            data-testid="crossfader-handle"
            className={`pointer-events-none absolute top-1/2 h-5 w-9 -translate-x-1/2 -translate-y-1/2 rounded-md border border-white/40 bg-gradient-to-b from-slate-100 to-slate-300 shadow-lg ${
              isDragging ? '' : 'transition-[left] duration-75'
            }`}
            style={{ left: `${Math.max(4, Math.min(96, displayPos * 100))}%` }}
          >
            <div className="mx-auto mt-1 h-2.5 w-0.5 rounded-full bg-obsidian/70" />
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
          className={`h-7 min-w-[34px] rounded-lg border px-2 font-mono text-xs font-bold transition-all ${FOCUS_RING} ${
            displayPos >= 0.97
              ? 'border-deckB/75 bg-deckB/25 text-white shadow-[0_0_12px_rgb(var(--deck-b-rgb)/0.35)]'
              : 'border-white/10 bg-[#0B0D13] text-deckB hover:border-deckB/45 hover:bg-deckB/15'
          }`}
        >
          B
        </button>
      </div>

      <div className="mt-1 flex items-center justify-between px-1 font-mono text-[11px] tabular-nums">
        <span className="text-deckA">Deck A {Math.round(displayGainA * 100)}%</span>
        <button
          type="button"
          onClick={() => handleSnap(0.5)}
          title="Center crossfader (50/50 blend)"
          className={`rounded-md border px-2 py-px text-[11px] font-semibold transition-all ${FOCUS_RING} ${
            Math.abs(displayPos - 0.5) <= 0.03
              ? 'border-white/35 bg-white/15 text-white'
              : 'border-white/10 bg-[#0B0D13] text-slate-300 hover:bg-white/10 hover:text-white'
          }`}
        >
          50/50
        </button>
        <span className="text-deckB">Deck B {Math.round(displayGainB * 100)}%</span>
      </div>
    </>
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

  // Interactive crossfader position 0 (Deck A) -> 1 (Deck B)
  const crossfaderPos = Math.max(0, Math.min(1, telemetry.crossfader ?? 0))

  // Harmonic compatibility between Deck A & Deck B (or active deck & queued next track)
  const standbyTrack =
    telemetry.activeDeckId === 'A'
      ? deckB.track ?? autoDjQueue[0]?.track ?? null
      : deckA.track ?? autoDjQueue[0]?.track ?? null
  const primaryTrack = telemetry.decks[telemetry.activeDeckId].track

  const harmonicMatch = getCamelotCompatibility(
    primaryTrack?.camelotKey ?? null,
    standbyTrack?.camelotKey ?? null
  )

  const makeDeckHandlers = useCallback(
    (deckId: DeckId) => ({
      onLoadTrack: (track: TrackRecord) => {
        void loadTrackToDeck(deckId, track, { autoplay: false })
      },
      onUnload: () => unloadDeck(deckId),
      onTogglePlayPause: () => {
        void toggleDeckPlayPause(deckId)
      },
      onSeek: (sec: number) => seekDeck(deckId, sec),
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
      onSetLoopBeats: (beats: 4 | 8 | 16) => setDeckLoopBeats(deckId, beats),
      onEqChange: (band: keyof DeckEqState, db: number) => setDeckEq(deckId, band, db),
      onToggleEqKill: (band: keyof DeckEqState) => toggleDeckEqKill(deckId, band),
      onResetEq: () => resetDeckEq(deckId),
      onFilterChange: (value: number) => setDeckFilter(deckId, value),
      onChannelGainChange: (gain: number) => setDeckChannelGain(deckId, gain)
    }),
    [
      loadTrackToDeck,
      unloadDeck,
      toggleDeckPlayPause,
      seekDeck,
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
      setDeckLoopBeats,
      setDeckEq,
      toggleDeckEqKill,
      resetDeckEq,
      setDeckFilter,
      setDeckChannelGain
    ]
  )

  const deckAHandlers = useMemo(() => makeDeckHandlers('A'), [makeDeckHandlers])
  const deckBHandlers = useMemo(() => makeDeckHandlers('B'), [makeDeckHandlers])

  return (
    <div className="flex flex-col gap-2">
      {/* Clean Single-Row Mix Style & Transition Header Bar */}
      <div className="rounded-2xl border border-white/[0.08] bg-[#11131C]/95 px-2.5 py-1.5">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          {/* Mix Style */}
          <div className="flex items-center gap-1.5">
            <Sliders className="h-3.5 w-3.5 shrink-0 text-accentGlow" />
            <div className="inline-flex rounded-xl border border-white/10 bg-[#0B0D13] p-0.5">
              {MIX_STYLES.map((style) => {
                const active = autoDjConfig.mixStyle === style.id
                return (
                  <button
                    key={style.id}
                    type="button"
                    title={style.hint}
                    onClick={() => updateAutoDjConfig({ mixStyle: style.id })}
                    className={`whitespace-nowrap rounded-lg px-2 py-1 text-[11px] font-semibold transition-all ${FOCUS_RING} ${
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
            <div className="inline-flex rounded-lg border border-white/10 bg-[#0B0D13] p-0.5 text-[11px]">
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
              <div className="inline-flex rounded-lg border border-white/10 bg-[#0B0D13] p-0.5">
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
                  : 'border-white/10 bg-[#0B0D13] text-slate-400 hover:text-white'
              }`}
              title={`Pitch-sync tracks within ±${autoDjConfig.tempoMatchMaxPct}% during overlap`}
            >
              <Activity className="h-3 w-3 shrink-0" />
              <span className="font-mono tabular-nums">Tempo ±{autoDjConfig.tempoMatchMaxPct}%</span>
            </button>

            <button
              type="button"
              onClick={() => void triggerManualCrossfade()}
              className={`inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-lg bg-accent px-2.5 text-[11px] font-semibold text-white shadow-glow hover:brightness-110 transition-all ${FOCUS_RING}`}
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

      {/* Parallel Deck A & Deck B */}
      <div className="grid grid-cols-1 gap-2.5 xl:grid-cols-2">
        <DeckCard
          deck={deckA}
          oppositeDeck={deckB}
          isActiveDeck={telemetry.activeDeckId === 'A'}
          showCueMarkers={showWaveformCues}
          {...deckAHandlers}
        />
        <DeckCard
          deck={deckB}
          oppositeDeck={deckA}
          isActiveDeck={telemetry.activeDeckId === 'B'}
          showCueMarkers={showWaveformCues}
          {...deckBHandlers}
        />
      </div>

      {/* Interactive Crossfader & Harmonic Bridge */}
      <div className="rounded-2xl border border-white/[0.08] bg-[#11131C]/95 px-3 py-2">
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5">
            <Disc3
              className={`h-3.5 w-3.5 ${
                tr.active ? 'animate-spin text-accentGlow' : 'text-slate-400'
              }`}
            />
            <span className="font-semibold text-white">
              {tr.active
                ? `Active Transition: Deck ${tr.fromDeck} → Deck ${tr.toDeck} (${Math.round(tr.progress * 100)}%)`
                : `Active Output: Deck ${telemetry.activeDeckId}`}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {tr.active && tr.bpmDeltaPct !== null && (
              <span className="rounded-full border border-accentGlow/30 bg-accentGlow/10 px-2 py-0.5 font-mono text-[11px] tabular-nums text-accentGlow">
                {tr.tempoMatched ? 'Synced' : 'Free BPM'} ({tr.bpmDeltaPct >= 0 ? '+' : ''}
                {tr.bpmDeltaPct}%)
              </span>
            )}

            <span
              className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                harmonicMatch.compatible
                  ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                  : 'border-white/10 bg-[#0B0D13] text-slate-300'
              }`}
            >
              Harmonic: {tr.keyCompatibilityLabel ?? harmonicMatch.relation}
            </span>
          </div>
        </div>

        <CrossfaderControl
          telemetryCrossfader={crossfaderPos}
          deckAGain={deckA.crossfadeGain}
          deckBGain={deckB.crossfadeGain}
          onCrossfaderChange={setCrossfader}
        />
      </div>
    </div>
  )
}
