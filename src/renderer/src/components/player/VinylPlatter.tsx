import {
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent
} from 'react'
import { ArtworkCover } from '@/components/common/ArtworkCover'
import { usePlayerStore } from '@/store/usePlayerStore'
import { formatDuration } from '@/utils/format'
import type { DeckId, TrackRecord } from '@shared/types'

/** Authentic 33⅓ RPM vinyl speed: 1 full revolution = 1.8 seconds of audio. */
export const VINYL_SECONDS_PER_REV = 1.8
const DEGREES_PER_SEC = 360 / VINYL_SECONDS_PER_REV // 200 deg/s
const REDUCED_FRAME_INTERVAL_MS = 66 // ~15fps in reduced-effects mode

const STROBE_DOT_ANGLES = Array.from({ length: 36 }, (_, i) => i * 10)

export interface VinylPlatterProps {
  deckId: DeckId
  track: TrackRecord | null
  isPlaying: boolean
  currentTime: number
  duration: number
  playbackRate: number
  onScratchStart: () => void
  onScratchMove: (deltaSec: number, velocityRatio: number) => void
  onScratchEnd: () => void
  onSeek: (timeSec: number) => void
  onTogglePlayPause: () => void
}

function wrapAngleDelta(deltaRad: number): number {
  let d = deltaRad
  while (d > Math.PI) d -= 2 * Math.PI
  while (d < -Math.PI) d += 2 * Math.PI
  return d
}

export const VinylPlatter = memo(function VinylPlatter({
  deckId,
  track,
  isPlaying,
  currentTime,
  duration,
  playbackRate,
  onScratchStart,
  onScratchMove,
  onScratchEnd,
  onSeek,
  onTogglePlayPause
}: VinylPlatterProps) {
  const reducedEffects = usePlayerStore((s) => s.appearanceSettings.reducedEffects)
  const isDeckA = deckId === 'A'
  const accentVar = isDeckA ? 'var(--deck-a-rgb)' : 'var(--deck-b-rgb)'

  const platterRef = useRef<HTMLDivElement>(null)
  const discRef = useRef<HTMLDivElement>(null)
  const angleDegRef = useRef<number>((currentTime / VINYL_SECONDS_PER_REV) * 360)
  const scratchingRef = useRef(false)
  const activePointerIdRef = useRef<number | null>(null)
  const lastPointerAngleRef = useRef<number>(0)
  const lastPointerTimeMsRef = useRef<number>(0)

  const [isScratching, setIsScratching] = useState(false)

  const applyDiscTransform = useCallback((deg: number) => {
    const el = discRef.current
    if (el) {
      el.style.transform = `rotate(${deg.toFixed(2)}deg)`
    }
  }, [])

  // Sync platter angle to currentTime when paused/seeking/loading a new track
  useEffect(() => {
    if (scratchingRef.current || isPlaying) return
    const targetDeg = (currentTime / VINYL_SECONDS_PER_REV) * 360
    angleDegRef.current = targetDeg
    applyDiscTransform(targetDeg)
  }, [currentTime, isPlaying, track?.id, applyDiscTransform])

  // Smooth 33⅓ RPM spin loop while playing and not scratching
  useEffect(() => {
    if (!isPlaying || isScratching || !track) return
    if (typeof requestAnimationFrame !== 'function') return

    let rafId: number | null = null
    let cancelled = false
    let lastFrameMs = typeof performance !== 'undefined' ? performance.now() : Date.now()
    let lastPaintMs = lastFrameMs

    const step = (nowMs: number) => {
      if (cancelled) return
      if (typeof document !== 'undefined' && document.hidden) {
        rafId = null
        return
      }

      const dtSec = Math.min(0.1, Math.max(0, (nowMs - lastFrameMs) / 1000))
      lastFrameMs = nowMs

      if (!scratchingRef.current) {
        angleDegRef.current = (angleDegRef.current + dtSec * DEGREES_PER_SEC * playbackRate) % 360000
        if (!reducedEffects || nowMs - lastPaintMs >= REDUCED_FRAME_INTERVAL_MS) {
          lastPaintMs = nowMs
          applyDiscTransform(angleDegRef.current)
        }
      }

      rafId = requestAnimationFrame(step)
    }

    const handleVisibility = () => {
      if (typeof document === 'undefined') return
      if (!document.hidden && rafId === null && !cancelled) {
        lastFrameMs = typeof performance !== 'undefined' ? performance.now() : Date.now()
        rafId = requestAnimationFrame(step)
      }
    }

    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', handleVisibility)
    }

    rafId = requestAnimationFrame(step)

    return () => {
      cancelled = true
      if (rafId !== null) cancelAnimationFrame(rafId)
      if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
        document.removeEventListener('visibilitychange', handleVisibility)
      }
    }
  }, [isPlaying, isScratching, playbackRate, reducedEffects, track, applyDiscTransform])

  // Safety cleanup if unmounted mid-scratch
  useEffect(() => {
    return () => {
      if (scratchingRef.current) {
        scratchingRef.current = false
        onScratchEnd()
      }
    }
  }, [onScratchEnd])

  const getPointerAngleRad = (clientX: number, clientY: number): number => {
    const el = platterRef.current
    if (!el) return 0
    const rect = el.getBoundingClientRect()
    const cx = rect.left + rect.width / 2
    const cy = rect.top + rect.height / 2
    return Math.atan2(clientY - cy, clientX - cx)
  }

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!track || e.button !== 0) return
    e.preventDefault()
    e.currentTarget.focus()
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // Ignore capture errors in non-supporting environments
    }

    activePointerIdRef.current = e.pointerId
    scratchingRef.current = true
    setIsScratching(true)
    lastPointerAngleRef.current = getPointerAngleRad(e.clientX, e.clientY)
    lastPointerTimeMsRef.current = typeof performance !== 'undefined' ? performance.now() : Date.now()
    onScratchStart()
  }

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!scratchingRef.current || activePointerIdRef.current !== e.pointerId || !track) return
    e.preventDefault()

    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now()
    const angleRad = getPointerAngleRad(e.clientX, e.clientY)
    const deltaRad = wrapAngleDelta(angleRad - lastPointerAngleRef.current)
    lastPointerAngleRef.current = angleRad

    const dtSec = Math.max(0.008, (nowMs - lastPointerTimeMsRef.current) / 1000)
    lastPointerTimeMsRef.current = nowMs

    if (Math.abs(deltaRad) < 0.0005) return

    const deltaDeg = (deltaRad * 180) / Math.PI
    angleDegRef.current += deltaDeg
    applyDiscTransform(angleDegRef.current)

    const deltaSec = (deltaRad / (2 * Math.PI)) * VINYL_SECONDS_PER_REV
    const velocityRatio = deltaSec / dtSec
    onScratchMove(deltaSec, velocityRatio)
  }

  const finishScratch = (e: PointerEvent<HTMLDivElement>) => {
    if (!scratchingRef.current || activePointerIdRef.current !== e.pointerId) return
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId)
      }
    } catch {
      // Ignore release errors
    }
    activePointerIdRef.current = null
    scratchingRef.current = false
    setIsScratching(false)
    onScratchEnd()
  }

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!track) return
    const step = e.shiftKey ? 1 : 0.25
    if (e.key === 'ArrowRight') {
      e.preventDefault()
      onSeek(Math.min(duration || track.duration, currentTime + step))
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault()
      onSeek(Math.max(0, currentTime - step))
    } else if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault()
      onTogglePlayPause()
    }
  }

  const totalDur = duration > 0 ? duration : (track?.duration ?? 0)
  const progress = totalDur > 0 ? Math.max(0, Math.min(1, currentTime / totalDur)) : 0
  const ringRadius = 96
  const ringCircumference = 2 * Math.PI * ringRadius
  const ringDashOffset = ringCircumference * (1 - progress)

  const statusLabel = !track
    ? 'NO DISC'
    : isScratching
      ? 'SCRATCHING'
      : isPlaying
        ? '33⅓ RPM'
        : 'DRAG TO SCRATCH'

  return (
    <div className="flex flex-1 flex-col items-center justify-center py-2">
      <div className="relative flex items-center justify-center">
        {/* Interactive Platter Well */}
        <div
          ref={platterRef}
          role="slider"
          tabIndex={track ? 0 : -1}
          aria-label={`Deck ${deckId} vinyl platter`}
          aria-valuemin={0}
          aria-valuemax={Math.round(totalDur)}
          aria-valuenow={Math.round(currentTime)}
          aria-valuetext={
            track
              ? `${formatDuration(currentTime)} of ${formatDuration(totalDur)}${isScratching ? ' (scratching)' : ''}`
              : `Deck ${deckId} empty`
          }
          data-testid={`vinyl-platter-${deckId}`}
          data-scratching={isScratching ? 'true' : 'false'}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishScratch}
          onPointerCancel={finishScratch}
          onKeyDown={handleKeyDown}
          className={`relative flex h-48 w-48 select-none items-center justify-center rounded-full border bg-surfaceInset shadow-2xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent xl:h-52 xl:w-52 ${
            !track
              ? 'cursor-default border-white/[0.08] opacity-80'
              : isScratching
                ? isDeckA
                  ? 'cursor-grabbing border-deckA/80'
                  : 'cursor-grabbing border-deckB/80'
                : 'cursor-grab border-white/[0.12] hover:border-white/[0.22]'
          }`}
          style={{ touchAction: 'none' }}
        >
          {/* Outer Stroboscopic Bezel & Progress Arc (SVG) */}
          <svg
            viewBox="0 0 208 208"
            className="pointer-events-none absolute inset-0 h-full w-full -rotate-90"
            aria-hidden="true"
          >
            {/* Subtle strobe dots */}
            {STROBE_DOT_ANGLES.map((deg) => {
              const rad = (deg * Math.PI) / 180
              const cx = 104 + Math.cos(rad) * 101
              const cy = 104 + Math.sin(rad) * 101
              return (
                <circle
                  key={deg}
                  cx={cx}
                  cy={cy}
                  r={deg % 30 === 0 ? 1.3 : 0.85}
                  fill={isPlaying || isScratching ? `rgba(${accentVar}, 0.45)` : 'rgba(148, 163, 184, 0.22)'}
                />
              )
            })}

            {/* Progress Track Background */}
            <circle
              cx="104"
              cy="104"
              r={ringRadius}
              fill="none"
              stroke="rgba(255, 255, 255, 0.08)"
              strokeWidth="3"
            />

            {/* Progress Arc */}
            {track && (
              <circle
                cx="104"
                cy="104"
                r={ringRadius}
                fill="none"
                stroke={`rgb(${accentVar})`}
                strokeWidth={isScratching ? '3.75' : '3'}
                strokeLinecap="round"
                strokeDasharray={ringCircumference}
                strokeDashoffset={ringDashOffset}
              />
            )}
          </svg>

          {/* Spinning Pressed Vinyl Record */}
          <div
            ref={discRef}
            data-testid={`vinyl-disc-${deckId}`}
            className="pointer-events-none relative flex h-[86%] w-[86%] items-center justify-center rounded-full border border-white/[0.08] shadow-inner will-change-transform"
            style={{
              transform: `rotate(${angleDegRef.current.toFixed(2)}deg)`,
              background:
                'repeating-radial-gradient(circle at center, rgb(var(--surface-0)) 0px, rgb(var(--surface-0)) 2px, rgba(255,255,255,0.035) 3px, rgb(var(--surface-1)) 4px)'
            }}
          >
            {/* Subtle Anisotropic Vinyl Sheen */}
            <div
              className="absolute inset-0 rounded-full"
              style={{
                background:
                  'conic-gradient(from 35deg, transparent 0deg, rgba(255,255,255,0.09) 28deg, transparent 58deg, transparent 180deg, rgba(255,255,255,0.07) 210deg, transparent 245deg)'
              }}
            />

            {/* Inner Groove Accent Ring */}
            <div
              className="absolute inset-[18%] rounded-full border"
              style={{
                borderColor: `rgba(${accentVar}, ${isScratching ? 0.55 : 0.25})`
              }}
            />

            {/* High-Contrast Turntablist Cue Tape / Position Marker */}
            <div
              className="absolute top-1.5 left-1/2 h-[31%] w-1 -translate-x-1/2 rounded-full"
              style={{
                background: `linear-gradient(to bottom, #ffffff, rgba(${accentVar}, 0.85))`
              }}
            />

            {/* Center Vinyl Label (Album Art or Deck Emblem) */}
            <div
              className="relative flex h-[42%] w-[42%] items-center justify-center overflow-hidden rounded-full border-2 bg-surface2 shadow-lg"
              style={{
                borderColor: track ? `rgba(${accentVar}, 0.75)` : 'rgba(255, 255, 255, 0.14)'
              }}
            >
              {track?.artworkPath ? (
                <ArtworkCover
                  artworkPath={track.artworkPath}
                  alt={track.album || track.title}
                  className="h-full w-full"
                  iconClassName="h-5 w-5"
                  roundedClassName="rounded-full"
                />
              ) : (
                <div className="flex flex-col items-center justify-center text-center">
                  <span
                    className={`font-mono text-sm font-black tracking-wider ${
                      isDeckA ? 'text-deckA' : 'text-deckB'
                    }`}
                  >
                    {deckId}
                  </span>
                  <span className="font-mono text-[10px] uppercase tracking-widest text-slate-400">
                    DECK
                  </span>
                </div>
              )}

              {/* Machined Center Spindle Pin */}
              <div className="absolute h-3 w-3 rounded-full border border-white/40 bg-surface0 shadow" />
            </div>
          </div>

          {/* Stationary 12-o'clock Needle Reference Notch */}
          <div
            className="pointer-events-none absolute -top-0.5 left-1/2 h-2.5 w-1 -translate-x-1/2 rounded-full"
            style={{
              backgroundColor: `rgb(${accentVar})`
            }}
          />
        </div>
      </div>

      {/* Subtle Platter Status Pill */}
      <div className="mt-2 flex items-center gap-2 font-mono text-[10px] font-semibold uppercase tracking-widest">
        <span
          className={`rounded-full border px-2 py-0.5 transition-colors ${
            isScratching
              ? isDeckA
                ? 'border-deckA/70 bg-deckA/20 text-deckA'
                : 'border-deckB/70 bg-deckB/20 text-deckB'
              : isPlaying
                ? 'border-white/[0.12] bg-surfaceInset text-slate-200'
                : 'border-white/[0.08] bg-surfaceInset text-slate-400'
          }`}
        >
          {statusLabel}
        </span>
      </div>
    </div>
  )
})
