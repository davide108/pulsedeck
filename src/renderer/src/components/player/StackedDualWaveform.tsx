import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent
} from 'react'
import {
  DEFAULT_HOT_CUE_COLORS,
  type DeckId,
  type DeckTelemetry,
  type HotCueIndex
} from '@shared/types'
import { usePlayerStore } from '@/store/usePlayerStore'
import { formatBpm, formatDuration } from '@/utils/format'

export interface StackedDualWaveformProps {
  deckA: DeckTelemetry
  deckB: DeckTelemetry
  showCueMarkers: boolean
  onSeekDeck: (deckId: DeckId, timeSec: number) => void
  onJumpHotCue?: (deckId: DeckId, slot: HotCueIndex) => void
  windowSec?: number
  className?: string
}

const DEFAULT_DECK_A_FALLBACK = '245 158 11'
const DEFAULT_DECK_B_FALLBACK = '20 184 166'
const LANE_HEIGHT = 58
const BAR_GAP_PX = 2.5

function normalizeRgbTriplet(raw: string, fallback: string): string {
  const cleaned = (raw || fallback).replace(/,/g, ' ').trim()
  const parts = cleaned.split(/\s+/).filter(Boolean)
  if (parts.length >= 3) {
    return `${parts[0]}, ${parts[1]}, ${parts[2]}`
  }
  return fallback.replace(/,/g, ' ').trim().split(/\s+/).slice(0, 3).join(', ')
}

function resolveCssVarRgb(varName: string, fallback: string): string {
  if (typeof window === 'undefined') {
    return normalizeRgbTriplet(fallback, fallback)
  }
  const raw = getComputedStyle(document.documentElement).getPropertyValue(varName).trim()
  return normalizeRgbTriplet(raw || fallback, fallback)
}

function samplePeakAtTime(
  peaks: number[] | null | undefined,
  timeSec: number,
  duration: number
): number {
  if (timeSec < 0 || duration <= 0 || timeSec > duration) return 0
  if (!peaks || peaks.length === 0) {
    const wave = 0.22 + 0.14 * Math.sin(timeSec * 2.1) + 0.08 * Math.cos(timeSec * 5.3)
    return Math.max(0.1, Math.min(0.45, wave))
  }
  const ratio = Math.max(0, Math.min(0.999999, timeSec / duration))
  const idx = Math.floor(ratio * peaks.length)
  const raw = peaks[idx]
  if (!Number.isFinite(raw)) return 0.12
  return Math.max(0.08, Math.min(1, raw))
}

function drawRoundedBar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  if (typeof ctx.roundRect === 'function') {
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, r)
    ctx.fill()
  } else {
    ctx.fillRect(x, y, w, h)
  }
}

interface WaveformLaneProps {
  deck: DeckTelemetry
  accentRgb: string
  showCueMarkers: boolean
  windowSec: number
  reducedMotion: boolean
  onSeek: (timeSec: number) => void
  onJumpHotCue?: (slot: HotCueIndex) => void
}

function WaveformLane({
  deck,
  accentRgb,
  showCueMarkers,
  windowSec,
  reducedMotion,
  onSeek,
  onJumpHotCue
}: WaveformLaneProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [width, setWidth] = useState(0)
  const lastDrawMsRef = useRef(0)

  const dragStateRef = useRef<{
    active: boolean
    baseTime: number
    lastSeekTime: number
  }>({
    active: false,
    baseTime: 0,
    lastSeekTime: -1
  })

  const track = deck.track
  const duration = deck.duration || track?.duration || 0
  const currentTime = Math.max(0, Math.min(duration || Number.MAX_SAFE_INTEGER, deck.currentTime))
  const halfWindow = windowSec / 2

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const updateSize = () => {
      setWidth(el.clientWidth)
    }
    updateSize()
    if (typeof ResizeObserver === 'function') {
      const observer = new ResizeObserver(updateSize)
      observer.observe(el)
      return () => observer.disconnect()
    }
    return undefined
  }, [])

  const computeSeekFromClientX = useCallback(
    (clientX: number, baseTime: number): number => {
      const el = containerRef.current
      if (!el || duration <= 0) return baseTime
      const rect = el.getBoundingClientRect()
      if (rect.width <= 0) return baseTime
      const center = rect.left + rect.width / 2
      const deltaSec = ((clientX - center) / rect.width) * windowSec
      return Math.max(0, Math.min(duration, baseTime + deltaSec))
    },
    [duration, windowSec]
  )

  useEffect(() => {
    const onWindowPointerMove = (e: globalThis.PointerEvent) => {
      if (!dragStateRef.current.active || duration <= 0) return
      const next = computeSeekFromClientX(e.clientX, dragStateRef.current.baseTime)
      if (Math.abs(next - dragStateRef.current.lastSeekTime) > 0.001) {
        dragStateRef.current.lastSeekTime = next
        onSeek(next)
      }
    }
    const onWindowPointerUp = () => {
      dragStateRef.current.active = false
    }
    window.addEventListener('pointermove', onWindowPointerMove)
    window.addEventListener('pointerup', onWindowPointerUp)
    window.addEventListener('pointercancel', onWindowPointerUp)
    return () => {
      window.removeEventListener('pointermove', onWindowPointerMove)
      window.removeEventListener('pointerup', onWindowPointerUp)
      window.removeEventListener('pointercancel', onWindowPointerUp)
    }
  }, [computeSeekFromClientX, duration, onSeek])

  useEffect(() => {
    lastDrawMsRef.current = 0
  }, [track?.id, width])

  // Draw rolling waveform, beatgrid ticks, and loop region
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || width <= 0) return

    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now()
    const minFrameIntervalMs = reducedMotion ? 33 : 16
    if (
      !dragStateRef.current.active &&
      lastDrawMsRef.current > 0 &&
      nowMs - lastDrawMsRef.current < minFrameIntervalMs
    ) {
      return
    }
    lastDrawMsRef.current = nowMs

    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const pixelWidth = Math.floor(width * dpr)
    const pixelHeight = Math.floor(LANE_HEIGHT * dpr)
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth
      canvas.height = pixelHeight
    }

    const ctx = canvas.getContext('2d')
    if (!ctx) return

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, width, LANE_HEIGHT)

    const startTime = currentTime - halfWindow
    const endTime = currentTime + halfWindow

    // Loop region shading in visible window
    if (
      deck.loopEnabled &&
      duration > 0 &&
      deck.loopStartSec !== null &&
      deck.loopEndSec !== null &&
      deck.loopEndSec > deck.loopStartSec
    ) {
      const visStart = Math.max(startTime, deck.loopStartSec)
      const visEnd = Math.min(endTime, deck.loopEndSec)
      if (visEnd > visStart) {
        const lx = ((visStart - startTime) / windowSec) * width
        const lw = ((visEnd - visStart) / windowSec) * width
        ctx.fillStyle = 'rgba(16, 185, 129, 0.16)'
        ctx.fillRect(lx, 0, lw, LANE_HEIGHT)
        ctx.strokeStyle = 'rgba(52, 211, 153, 0.75)'
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.moveTo(lx, 0)
        ctx.lineTo(lx, LANE_HEIGHT)
        ctx.moveTo(lx + lw, 0)
        ctx.lineTo(lx + lw, LANE_HEIGHT)
        ctx.stroke()
      }
    }

    // Rolling beatgrid ticks
    const bpm = track?.bpm
    if (track && duration > 0 && bpm != null && Number.isFinite(bpm) && bpm > 0) {
      const beatSec = 60 / bpm
      const offset =
        track.beatgridOffsetSec != null && Number.isFinite(track.beatgridOffsetSec)
          ? track.beatgridOffsetSec
          : 0
      const firstBeatIndex = Math.ceil((Math.max(0, startTime) - offset) / beatSec)
      const lastBeatIndex = Math.floor((Math.min(duration, endTime) - offset) / beatSec)

      ctx.lineWidth = 1
      for (let b = firstBeatIndex; b <= lastBeatIndex; b++) {
        const beatTime = offset + b * beatSec
        if (beatTime < 0 || beatTime > duration) continue
        const x = Math.round(((beatTime - currentTime) / windowSec + 0.5) * width) + 0.5
        if (x < 0 || x > width) continue
        const isDownbeat = ((b % 4) + 4) % 4 === 0
        ctx.strokeStyle = isDownbeat
          ? 'rgba(255, 255, 255, 0.24)'
          : 'rgba(255, 255, 255, 0.08)'
        ctx.beginPath()
        ctx.moveTo(x, isDownbeat ? 2 : 8)
        ctx.lineTo(x, LANE_HEIGHT - (isDownbeat ? 2 : 8))
        ctx.stroke()
      }
    }

    // Rolling mirrored waveform bars
    const centerY = LANE_HEIGHT / 2
    const maxHalfH = (LANE_HEIGHT - 12) / 2
    const barCount = Math.max(40, Math.floor(width / BAR_GAP_PX))
    const stepPx = width / barCount
    const barWidth = Math.max(1.2, stepPx * 0.65)
    const hasTrack = Boolean(track && duration > 0)

    for (let i = 0; i < barCount; i++) {
      const x = i * stepPx
      const normX = (x + barWidth / 2) / width // 0..1
      const barTime = currentTime + (normX - 0.5) * windowSec

      if (!hasTrack) {
        // Subtle idle center line wave
        const idleH = 2.5
        ctx.fillStyle = 'rgba(148, 163, 184, 0.14)'
        drawRoundedBar(ctx, x, centerY - idleH / 2, barWidth, idleH, 1)
        continue
      }

      if (barTime < 0 || barTime > duration) {
        continue
      }

      const amp = samplePeakAtTime(track?.waveformPeaks, barTime, duration)
      const barH = Math.max(3, amp * maxHalfH * 2)
      const isPlayed = barTime <= currentTime
      const hasRealPeaks = Boolean(track?.waveformPeaks && track.waveformPeaks.length > 0)
      const alpha = isPlayed ? (hasRealPeaks ? 0.92 : 0.65) : hasRealPeaks ? 0.45 : 0.3

      ctx.fillStyle = `rgba(${accentRgb}, ${alpha})`
      drawRoundedBar(ctx, x, centerY - barH / 2, barWidth, barH, Math.min(barWidth / 2, 1.5))
    }

    // Cue point line
    if (showCueMarkers && track && duration > 0 && deck.cuePointSec > 0.05) {
      if (deck.cuePointSec >= startTime && deck.cuePointSec <= endTime) {
        const cx = ((deck.cuePointSec - currentTime) / windowSec + 0.5) * width
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.9)'
        ctx.lineWidth = 1.5
        ctx.beginPath()
        ctx.moveTo(cx, 1)
        ctx.lineTo(cx, LANE_HEIGHT - 1)
        ctx.stroke()
      }
    }
  }, [
    accentRgb,
    currentTime,
    deck.cuePointSec,
    deck.loopEnabled,
    deck.loopEndSec,
    deck.loopStartSec,
    duration,
    halfWindow,
    reducedMotion,
    showCueMarkers,
    track,
    width,
    windowSec
  ])

  const visibleHotCues = useMemo(() => {
    if (!showCueMarkers || !track || duration <= 0) return []
    const minT = currentTime - halfWindow
    const maxT = currentTime + halfWindow
    return (track.hotCues ?? [])
      .filter((cue) => Number.isFinite(cue.timeSec) && cue.timeSec >= minT && cue.timeSec <= maxT)
      .map((cue) => ({
        cue,
        leftPct: Math.max(2, Math.min(98, ((cue.timeSec - currentTime) / windowSec + 0.5) * 100))
      }))
  }, [currentTime, duration, halfWindow, showCueMarkers, track, windowSec])

  const loopOverlayBox = useMemo(() => {
    if (
      !deck.loopEnabled ||
      duration <= 0 ||
      deck.loopStartSec === null ||
      deck.loopEndSec === null ||
      deck.loopEndSec <= deck.loopStartSec
    ) {
      return null
    }
    const minT = currentTime - halfWindow
    const maxT = currentTime + halfWindow
    const visStart = Math.max(minT, deck.loopStartSec)
    const visEnd = Math.min(maxT, deck.loopEndSec)
    if (visEnd <= visStart) return null
    return {
      leftPct: Math.max(0, Math.min(100, ((visStart - minT) / windowSec) * 100)),
      widthPct: Math.max(1, Math.min(100, ((visEnd - visStart) / windowSec) * 100))
    }
  }, [currentTime, deck.loopEnabled, deck.loopEndSec, deck.loopStartSec, duration, halfWindow, windowSec])

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!track || duration <= 0) return
    e.currentTarget.focus()
    const baseTime = currentTime
    const next = computeSeekFromClientX(e.clientX, baseTime)
    dragStateRef.current = {
      active: true,
      baseTime,
      lastSeekTime: next
    }
    onSeek(next)
  }

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.active || duration <= 0) return
    const next = computeSeekFromClientX(e.clientX, dragStateRef.current.baseTime)
    if (Math.abs(next - dragStateRef.current.lastSeekTime) > 0.001) {
      dragStateRef.current.lastSeekTime = next
      onSeek(next)
    }
  }

  const handlePointerUp = () => {
    dragStateRef.current.active = false
  }

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!track || duration <= 0) return
    const step = e.shiftKey ? 15 : 5
    if (e.key === 'ArrowLeft') {
      e.preventDefault()
      onSeek(Math.max(0, currentTime - step))
    } else if (e.key === 'ArrowRight') {
      e.preventDefault()
      onSeek(Math.min(duration, currentTime + step))
    } else if (e.key === 'Home') {
      e.preventDefault()
      onSeek(0)
    } else if (e.key === 'End') {
      e.preventDefault()
      onSeek(duration)
    }
  }

  return (
    <div
      ref={containerRef}
      role="slider"
      tabIndex={track ? 0 : -1}
      aria-label={`Deck ${deck.deckId} waveform position`}
      aria-valuemin={0}
      aria-valuemax={Math.round(duration)}
      aria-valuenow={Math.round(currentTime)}
      aria-disabled={!track || undefined}
      data-testid={`stacked-waveform-lane-${deck.deckId}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onKeyDown={handleKeyDown}
      style={{ height: LANE_HEIGHT }}
      className={`relative w-full select-none overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
        track ? 'cursor-ew-resize' : 'cursor-default'
      }`}
    >
      <canvas ref={canvasRef} className="block h-full w-full" />

      {/* Loop Overlay Badge */}
      {loopOverlayBox && (
        <div
          data-testid={`stacked-loop-overlay-${deck.deckId}`}
          className="pointer-events-none absolute top-0 bottom-0 border-x border-emerald-400/75 bg-emerald-400/15"
          style={{
            left: `${loopOverlayBox.leftPct}%`,
            width: `${loopOverlayBox.widthPct}%`
          }}
        >
          <span className="absolute top-1 left-1 rounded bg-emerald-500/90 px-1 py-px font-mono text-[11px] font-bold text-slate-950">
            {deck.loopBeats}B
          </span>
        </div>
      )}

      {/* Interactive Hot Cue 1-4 Pins */}
      {visibleHotCues.map(({ cue, leftPct }) => {
        const color = cue.color || DEFAULT_HOT_CUE_COLORS[cue.slot]
        const slotNum = cue.slot + 1
        return (
          <button
            key={cue.slot}
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation()
              onJumpHotCue?.(cue.slot)
            }}
            aria-label={`Jump to Deck ${deck.deckId} Hot Cue ${slotNum}`}
            title={`Hot Cue ${slotNum} (${formatDuration(cue.timeSec)})`}
            style={{
              left: `${leftPct}%`,
              borderColor: color,
              backgroundColor: color,
              color: 'var(--surface-0)'
            }}
            className="absolute bottom-1 z-10 flex h-4 w-4 -translate-x-1/2 items-center justify-center rounded-full border font-mono text-[11px] font-bold leading-none shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {slotNum}
          </button>
        )
      })}
    </div>
  )
}

export function StackedDualWaveform({
  deckA,
  deckB,
  showCueMarkers,
  onSeekDeck,
  onJumpHotCue,
  windowSec = 24,
  className = ''
}: StackedDualWaveformProps) {
  const reducedEffects = usePlayerStore((s) => s.appearanceSettings.reducedEffects)
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  )
  const [deckColors, setDeckColors] = useState(() => ({
    a: resolveCssVarRgb('--deck-a-rgb', DEFAULT_DECK_A_FALLBACK),
    b: resolveCssVarRgb('--deck-b-rgb', DEFAULT_DECK_B_FALLBACK)
  }))

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const sync = () => setPrefersReducedMotion(mq.matches)
    sync()
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', sync)
      return () => mq.removeEventListener('change', sync)
    }
    return undefined
  }, [])

  useEffect(() => {
    const syncColors = () => {
      const nextA = resolveCssVarRgb('--deck-a-rgb', DEFAULT_DECK_A_FALLBACK)
      const nextB = resolveCssVarRgb('--deck-b-rgb', DEFAULT_DECK_B_FALLBACK)
      setDeckColors((prev) =>
        prev.a === nextA && prev.b === nextB ? prev : { a: nextA, b: nextB }
      )
    }
    syncColors()
    if (typeof MutationObserver === 'function') {
      const observer = new MutationObserver(syncColors)
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['style', 'class', 'data-theme']
      })
      return () => observer.disconnect()
    }
    return undefined
  }, [])

  const reducedMotion = reducedEffects || prefersReducedMotion

  const effectiveBpmA =
    deckA.track?.bpm && deckA.track.bpm > 0
      ? (deckA.track.bpm * deckA.playbackRate).toFixed(1)
      : formatBpm(deckA.track?.bpm)
  const effectiveBpmB =
    deckB.track?.bpm && deckB.track.bpm > 0
      ? (deckB.track.bpm * deckB.playbackRate).toFixed(1)
      : formatBpm(deckB.track?.bpm)

  const durationA = deckA.duration || deckA.track?.duration || 0
  const durationB = deckB.duration || deckB.track?.duration || 0

  return (
    <div
      data-testid="stacked-dual-waveform"
      className={`rounded-2xl border border-white/[0.08] bg-surfaceInset p-2.5 ${className}`}
    >
      {/* Top Metadata Line (Deck A) */}
      <div className="mb-1.5 flex items-center justify-between gap-2 px-1">
        <div className="flex min-w-0 items-center gap-1.5 font-mono text-[11px] font-semibold tracking-wide text-deckA tabular-nums">
          <span className="truncate">
            DECK A · {deckA.track?.title || 'Empty'} · {effectiveBpmA} BPM
          </span>
        </div>
        <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-300">
          {formatDuration(deckA.currentTime)} / {formatDuration(durationA)}
        </span>
      </div>

      {/* Parallel Stacked Dual Canvas + Aligned Center Playhead */}
      <div className="relative overflow-hidden rounded-xl border border-white/[0.08] bg-surface0/75">
        <WaveformLane
          deck={deckA}
          accentRgb={deckColors.a}
          showCueMarkers={showCueMarkers}
          windowSec={windowSec}
          reducedMotion={reducedMotion}
          onSeek={(timeSec) => onSeekDeck('A', timeSec)}
          onJumpHotCue={onJumpHotCue ? (slot) => onJumpHotCue('A', slot) : undefined}
        />

        <div className="h-px w-full bg-white/[0.08]" />

        <WaveformLane
          deck={deckB}
          accentRgb={deckColors.b}
          showCueMarkers={showCueMarkers}
          windowSec={windowSec}
          reducedMotion={reducedMotion}
          onSeek={(timeSec) => onSeekDeck('B', timeSec)}
          onJumpHotCue={onJumpHotCue ? (slot) => onJumpHotCue('B', slot) : undefined}
        />

        {/* Shared Aligned Vertical 2px Center Playhead Needle */}
        <div
          data-testid="stacked-center-playhead"
          aria-hidden="true"
          className={`pointer-events-none absolute top-0 bottom-0 left-1/2 z-20 w-[2px] -translate-x-1/2 bg-white ${
            reducedMotion ? '' : 'shadow-[0_0_8px_rgba(255,255,255,0.65)]'
          }`}
        />
      </div>

      {/* Bottom Metadata Line (Deck B) */}
      <div className="mt-1.5 flex items-center justify-between gap-2 px-1">
        <div className="flex min-w-0 items-center gap-1.5 font-mono text-[11px] font-semibold tracking-wide text-deckB tabular-nums">
          <span className="truncate">
            DECK B · {deckB.track?.title || 'Empty'} · {effectiveBpmB} BPM
          </span>
        </div>
        <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-300">
          {formatDuration(deckB.currentTime)} / {formatDuration(durationB)}
        </span>
      </div>
    </div>
  )
}
