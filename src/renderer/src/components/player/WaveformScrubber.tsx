import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { DEFAULT_HOT_CUE_COLORS, type TrackHotCue } from '@shared/types'
import { formatDuration } from '@/utils/format'

interface WaveformScrubberProps {
  peaks: number[] | null | undefined
  duration: number
  currentTime: number
  introCueSec?: number | null
  outroCueSec?: number | null
  hotCues?: TrackHotCue[]
  bpm?: number | null
  beatgridOffsetSec?: number | null
  onSeek?: (timeSec: number) => void
  height?: number
  interactive?: boolean
  accentColorRgb?: string
  showCueMarkers?: boolean
  showHoverTooltip?: boolean
  className?: string
}

const TARGET_BAR_COUNT = 200
const DEFAULT_ACCENT_FALLBACK = '245 158 11'
const DEFAULT_DECK_B_FALLBACK = '20 184 166'

function resamplePeaks(peaks: number[] | null | undefined, barCount: number): number[] {
  if (!peaks || peaks.length === 0) {
    // Subtle neutral baseline bars while awaiting DSP analysis
    return Array.from({ length: barCount }, (_, idx) => {
      const wave = 0.22 + 0.12 * Math.sin(idx * 0.27) + 0.06 * Math.cos(idx * 0.71)
      return Math.max(0.1, Math.min(0.45, wave))
    })
  }
  if (peaks.length === barCount) {
    return peaks.map((v) => Math.max(0.06, Math.min(1, Number.isFinite(v) ? v : 0.1)))
  }
  const out = new Array<number>(barCount)
  for (let i = 0; i < barCount; i++) {
    const start = Math.floor((i * peaks.length) / barCount)
    const end = Math.max(start + 1, Math.floor(((i + 1) * peaks.length) / barCount))
    let maxVal = 0
    for (let j = start; j < end && j < peaks.length; j++) {
      if (peaks[j] > maxVal) maxVal = peaks[j]
    }
    out[i] = Math.max(0.06, Math.min(1, maxVal))
  }
  return out
}

function normalizeRgbTriplet(raw: string, fallback: string): string {
  const cleaned = (raw || fallback).replace(/,/g, ' ').trim()
  const parts = cleaned.split(/\s+/).filter(Boolean)
  if (parts.length >= 3) {
    return `${parts[0]}, ${parts[1]}, ${parts[2]}`
  }
  return fallback.replace(/,/g, ' ').trim().split(/\s+/).slice(0, 3).join(', ')
}

function extractCssVarName(spec: string): string | null {
  const trimmed = spec.trim()
  const varMatch = /^var\(\s*(--[a-zA-Z0-9_-]+)(?:\s*,[^)]*)?\s*\)$/.exec(trimmed)
  if (varMatch) return varMatch[1]
  if (trimmed.startsWith('--')) return trimmed
  return null
}

function fallbackForCssVar(varName: string): string {
  if (varName === '--deck-b-rgb') return DEFAULT_DECK_B_FALLBACK
  return DEFAULT_ACCENT_FALLBACK
}

function resolveCanvasRgbSpec(spec: string, fallback = DEFAULT_ACCENT_FALLBACK): string {
  const varName = extractCssVarName(spec)
  if (!varName) {
    return normalizeRgbTriplet(spec, fallback)
  }
  const varFallback = fallbackForCssVar(varName)
  if (typeof window === 'undefined') {
    return normalizeRgbTriplet(varFallback, fallback)
  }
  const raw = getComputedStyle(document.documentElement).getPropertyValue(varName).trim()
  return normalizeRgbTriplet(raw || varFallback, varFallback)
}

function drawWaveformBars(
  ctx: CanvasRenderingContext2D,
  bars: number[],
  width: number,
  height: number,
  fillStyle: string
): void {
  const step = width / bars.length
  const barWidth = Math.max(1.2, step * 0.64)
  const maxBarHeight = Math.max(8, height - 10)
  const centerY = height / 2
  const radius = Math.min(barWidth / 2, 2)

  ctx.fillStyle = fillStyle
  for (let i = 0; i < bars.length; i++) {
    const x = i * step + (step - barWidth) / 2
    const barH = Math.max(3, bars[i] * maxBarHeight)
    const y = centerY - barH / 2

    ctx.beginPath()
    ctx.roundRect(x, y, barWidth, barH, radius)
    ctx.fill()
  }
}

export function WaveformScrubber({
  peaks,
  duration,
  currentTime,
  introCueSec,
  outroCueSec,
  hotCues,
  bpm,
  beatgridOffsetSec,
  onSeek,
  height = 42,
  interactive = true,
  accentColorRgb = 'var(--accent-rgb)',
  showCueMarkers = true,
  showHoverTooltip = true,
  className = ''
}: WaveformScrubberProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const unplayedLayerRef = useRef<HTMLCanvasElement | null>(null)
  const playedLayerRef = useRef<HTMLCanvasElement | null>(null)
  const canvasMetricsRef = useRef({ pixelWidth: 0, pixelHeight: 0, dpr: 1 })

  const [width, setWidth] = useState(0)
  const [hoverRatio, setHoverRatio] = useState<number | null>(null)
  const [dragRatio, setDragRatio] = useState<number | null>(null)
  const [themeColors, setThemeColors] = useState(() => ({
    accentRgb: resolveCanvasRgbSpec(accentColorRgb, DEFAULT_ACCENT_FALLBACK),
    glowRgb: resolveCanvasRgbSpec('var(--accent-glow-rgb)', DEFAULT_DECK_B_FALLBACK)
  }))
  const isDraggingRef = useRef(false)

  const bars = useMemo(() => resamplePeaks(peaks, TARGET_BAR_COUNT), [peaks])
  const hasRealPeaks = Boolean(peaks && peaks.length > 0)
  const isCustomDeckAccent = extractCssVarName(accentColorRgb) !== '--accent-rgb'
  const resolvedAccentRgb = themeColors.accentRgb
  const resolvedHoverRgb = isCustomDeckAccent ? themeColors.accentRgb : themeColors.glowRgb

  useEffect(() => {
    const syncThemeColors = () => {
      const nextAccent = resolveCanvasRgbSpec(accentColorRgb, DEFAULT_ACCENT_FALLBACK)
      const nextGlow = resolveCanvasRgbSpec('var(--accent-glow-rgb)', DEFAULT_DECK_B_FALLBACK)
      setThemeColors((prev) =>
        prev.accentRgb === nextAccent && prev.glowRgb === nextGlow
          ? prev
          : { accentRgb: nextAccent, glowRgb: nextGlow }
      )
    }

    syncThemeColors()
    const observer = new MutationObserver(syncThemeColors)
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['style', 'class', 'data-theme']
    })
    return () => observer.disconnect()
  }, [accentColorRgb])

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const updateSize = () => {
      setWidth(el.clientWidth)
    }
    updateSize()
    const observer = new ResizeObserver(updateSize)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const effectiveProgress =
    dragRatio !== null
      ? dragRatio
      : duration > 0
        ? Math.max(0, Math.min(1, currentTime / duration))
        : 0

  // Resize main display canvas ONLY when dimensions or DPR change
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || width <= 0 || height <= 0) return

    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const pixelWidth = Math.floor(width * dpr)
    const pixelHeight = Math.floor(height * dpr)
    const prev = canvasMetricsRef.current

    if (
      prev.pixelWidth !== pixelWidth ||
      prev.pixelHeight !== pixelHeight ||
      prev.dpr !== dpr
    ) {
      canvas.width = pixelWidth
      canvas.height = pixelHeight
      canvasMetricsRef.current = { pixelWidth, pixelHeight, dpr }
    }

    const ctx = canvas.getContext('2d')
    if (ctx) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
  }, [width, height])

  // Rebuild offscreen unplayed and played waveform layers only when peaks, size, DPR, or accent RGB change
  useEffect(() => {
    if (width <= 0 || height <= 0) return

    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const pixelWidth = Math.floor(width * dpr)
    const pixelHeight = Math.floor(height * dpr)

    const ensureLayer = (ref: { current: HTMLCanvasElement | null }) => {
      if (!ref.current) {
        ref.current = document.createElement('canvas')
      }
      const layer = ref.current
      if (layer.width !== pixelWidth || layer.height !== pixelHeight) {
        layer.width = pixelWidth
        layer.height = pixelHeight
      }
      const layerCtx = layer.getContext('2d')
      if (!layerCtx) return null
      layerCtx.setTransform(dpr, 0, 0, dpr, 0, 0)
      layerCtx.clearRect(0, 0, width, height)
      return layerCtx
    }

    const unplayedCtx = ensureLayer(unplayedLayerRef)
    if (unplayedCtx) {
      const unplayedColor = hasRealPeaks
        ? 'rgba(148, 163, 184, 0.28)'
        : 'rgba(148, 163, 184, 0.16)'
      drawWaveformBars(unplayedCtx, bars, width, height, unplayedColor)
    }

    const playedCtx = ensureLayer(playedLayerRef)
    if (playedCtx) {
      drawWaveformBars(playedCtx, bars, width, height, `rgba(${resolvedAccentRgb}, 0.95)`)
    }
  }, [width, height, bars, hasRealPeaks, resolvedAccentRgb])

  // Blit cached waveform layers and draw cues/playhead on time or hover updates
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || width <= 0 || height <= 0) return

    const ctx = canvas.getContext('2d')
    if (!ctx) return

    ctx.clearRect(0, 0, width, height)

    const playheadX = effectiveProgress * width
    const hoverX = hoverRatio !== null ? hoverRatio * width : null

    // Intro / Outro cue shading
    const introX =
      showCueMarkers && duration > 0 && introCueSec != null && introCueSec > 0.5
        ? Math.max(0, Math.min(width, (introCueSec / duration) * width))
        : null
    const outroX =
      showCueMarkers && duration > 0 && outroCueSec != null && outroCueSec < duration - 0.5
        ? Math.max(0, Math.min(width, (outroCueSec / duration) * width))
        : null

    if (introX !== null) {
      ctx.fillStyle = 'rgba(20, 184, 166, 0.08)'
      ctx.fillRect(0, 0, introX, height)
    }
    if (outroX !== null) {
      ctx.fillStyle = 'rgba(251, 113, 133, 0.08)'
      ctx.fillRect(outroX, 0, width - outroX, height)
    }

    // Subtle beatgrid bar / downbeat ticks behind waveform bars
    if (duration > 0 && bpm != null && Number.isFinite(bpm) && bpm > 0) {
      const beatSec = 60 / bpm
      const barSec = beatSec * 4
      if (barSec > 0) {
        const pxPerBar = (barSec / duration) * width
        const barStride =
          pxPerBar >= 10 ? 1 : pxPerBar * 2 >= 10 ? 2 : pxPerBar * 4 >= 10 ? 4 : 8
        const stepSec = barSec * barStride
        const rawOffset =
          beatgridOffsetSec != null && Number.isFinite(beatgridOffsetSec) ? beatgridOffsetSec : 0
        const phase = ((rawOffset % beatSec) + beatSec) % beatSec

        ctx.lineWidth = 1
        let count = 0
        for (let t = phase; t <= duration && count < 400; t += stepSec, count++) {
          const x = Math.round((t / duration) * width) + 0.5
          if (x < 1 || x > width - 1) continue
          const isPhraseDownbeat = count % 4 === 0
          ctx.strokeStyle = isPhraseDownbeat
            ? 'rgba(255, 255, 255, 0.16)'
            : 'rgba(255, 255, 255, 0.07)'
          ctx.beginPath()
          ctx.moveTo(x, 1)
          ctx.lineTo(x, height - 1)
          ctx.stroke()
        }
      }
    }

    const playedLayer = playedLayerRef.current
    const unplayedLayer = unplayedLayerRef.current

    if (playedLayer && playheadX > 0) {
      ctx.save()
      ctx.beginPath()
      ctx.rect(0, 0, playheadX, height)
      ctx.clip()
      ctx.drawImage(playedLayer, 0, 0, width, height)
      ctx.restore()
    }

    if (unplayedLayer && playheadX < width) {
      ctx.save()
      ctx.beginPath()
      ctx.rect(playheadX, 0, width - playheadX, height)
      ctx.clip()
      ctx.drawImage(unplayedLayer, 0, 0, width, height)
      ctx.restore()
    }

    if (hoverX !== null && hoverX > playheadX) {
      const step = width / bars.length
      const barWidth = Math.max(1.2, step * 0.64)
      const maxBarHeight = Math.max(8, height - 10)
      const centerY = height / 2
      const radius = Math.min(barWidth / 2, 2)
      const startIndex = Math.max(0, Math.floor(playheadX / step))
      const endIndex = Math.min(bars.length - 1, Math.ceil(hoverX / step))

      ctx.fillStyle = `rgba(${resolvedHoverRgb}, 0.48)`
      for (let i = startIndex; i <= endIndex; i++) {
        const x = i * step + (step - barWidth) / 2
        const barCenter = x + barWidth / 2
        if (barCenter <= playheadX || barCenter > hoverX) continue
        const barH = Math.max(3, bars[i] * maxBarHeight)
        const y = centerY - barH / 2
        ctx.beginPath()
        ctx.roundRect(x, y, barWidth, barH, radius)
        ctx.fill()
      }
    }

    // Draw cue marker ticks
    if (introX !== null) {
      ctx.strokeStyle = 'rgba(45, 212, 191, 0.8)'
      ctx.lineWidth = 1.25
      ctx.setLineDash([2, 2])
      ctx.beginPath()
      ctx.moveTo(introX, 2)
      ctx.lineTo(introX, height - 2)
      ctx.stroke()
      ctx.setLineDash([])
      if (height >= 44) {
        ctx.font = '600 9px monospace'
        ctx.fillStyle = 'rgba(45, 212, 191, 0.92)'
        ctx.fillText('IN', Math.min(width - 16, introX + 3), 10)
      }
    }

    if (outroX !== null) {
      ctx.strokeStyle = 'rgba(251, 113, 133, 0.8)'
      ctx.lineWidth = 1.25
      ctx.setLineDash([2, 2])
      ctx.beginPath()
      ctx.moveTo(outroX, 2)
      ctx.lineTo(outroX, height - 2)
      ctx.stroke()
      ctx.setLineDash([])
      if (height >= 44) {
        ctx.font = '600 9px monospace'
        ctx.fillStyle = 'rgba(251, 113, 133, 0.92)'
        ctx.fillText('OUT', Math.max(2, outroX - 22), 10)
      }
    }

    // Hot Cue markers (1-4)
    if (duration > 0 && hotCues && hotCues.length > 0) {
      for (const cue of hotCues) {
        if (!Number.isFinite(cue.timeSec) || cue.timeSec < 0 || cue.timeSec > duration) continue
        const x = Math.max(1, Math.min(width - 1, (cue.timeSec / duration) * width))
        const color = cue.color || DEFAULT_HOT_CUE_COLORS[cue.slot]

        ctx.strokeStyle = color
        ctx.lineWidth = 1.5
        ctx.beginPath()
        ctx.moveTo(x, 2)
        ctx.lineTo(x, height - 2)
        ctx.stroke()

        if (height >= 34) {
          const badgeSize = 11
          const bx = Math.max(1, Math.min(width - badgeSize - 1, x - badgeSize / 2))
          const by = 2
          ctx.fillStyle = color
          ctx.beginPath()
          ctx.roundRect(bx, by, badgeSize, badgeSize, 3)
          ctx.fill()

          ctx.font = '700 8px monospace'
          ctx.fillStyle = '#090d16'
          ctx.textAlign = 'center'
          ctx.textBaseline = 'middle'
          ctx.fillText(String(cue.slot + 1), bx + badgeSize / 2, by + badgeSize / 2 + 0.5)
          ctx.textAlign = 'start'
          ctx.textBaseline = 'alphabetic'
        } else {
          ctx.fillStyle = color
          ctx.beginPath()
          ctx.arc(x, 5, 3, 0, Math.PI * 2)
          ctx.fill()
        }
      }
    }

    // Playhead needle
    if (duration > 0) {
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(Math.max(0, Math.min(width - 1.5, playheadX - 0.75)), 1, 1.5, height - 2)
    }
  }, [
    width,
    height,
    bars,
    hasRealPeaks,
    resolvedAccentRgb,
    resolvedHoverRgb,
    effectiveProgress,
    hoverRatio,
    duration,
    introCueSec,
    outroCueSec,
    hotCues,
    bpm,
    beatgridOffsetSec,
    showCueMarkers
  ])

  const getRatioFromClientX = useCallback((clientX: number): number => {
    const el = containerRef.current
    if (!el) return 0
    const rect = el.getBoundingClientRect()
    if (rect.width <= 0) return 0
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
  }, [])

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!interactive || !onSeek || duration <= 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    isDraggingRef.current = true
    const ratio = getRatioFromClientX(e.clientX)
    setDragRatio(ratio)
    setHoverRatio(ratio)
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!interactive || duration <= 0) return
    const ratio = getRatioFromClientX(e.clientX)
    setHoverRatio(ratio)
    if (isDraggingRef.current) {
      setDragRatio(ratio)
    }
  }

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current) return
    isDraggingRef.current = false
    const ratio = getRatioFromClientX(e.clientX)
    setDragRatio(null)
    if (onSeek && duration > 0) {
      onSeek(ratio * duration)
    }
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!interactive || !onSeek || duration <= 0) return
    const stepSec = e.shiftKey ? 15 : 5
    if (e.key === 'ArrowLeft') {
      e.preventDefault()
      onSeek(Math.max(0, currentTime - stepSec))
    } else if (e.key === 'ArrowRight') {
      e.preventDefault()
      onSeek(Math.min(duration, currentTime + stepSec))
    } else if (e.key === 'Home') {
      e.preventDefault()
      onSeek(0)
    }
  }

  const activeTooltipRatio = dragRatio ?? hoverRatio
  const tooltipTime = activeTooltipRatio !== null ? activeTooltipRatio * duration : null

  return (
    <div
      ref={containerRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => {
        isDraggingRef.current = false
        setDragRatio(null)
      }}
      onPointerLeave={() => {
        if (!isDraggingRef.current) {
          setHoverRatio(null)
        }
      }}
      onKeyDown={handleKeyDown}
      style={{ height }}
      tabIndex={interactive && duration > 0 ? 0 : undefined}
      className={`relative w-full select-none rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 ${
        interactive && duration > 0 ? 'cursor-pointer' : 'cursor-default'
      } ${className}`}
      role={interactive ? 'slider' : undefined}
      aria-label={interactive ? 'Playback waveform position' : undefined}
      aria-valuemin={0}
      aria-valuemax={Math.round(duration)}
      aria-valuenow={Math.round(currentTime)}
    >
      <canvas ref={canvasRef} className="block h-full w-full" />

      {showHoverTooltip &&
        interactive &&
        activeTooltipRatio !== null &&
        tooltipTime !== null &&
        duration > 0 && (
          <div
            style={{
              left: `${Math.max(6, Math.min(94, activeTooltipRatio * 100))}%`
            }}
            className="pointer-events-none absolute -top-7 -translate-x-1/2 rounded-md border border-white/15 bg-obsidian/95 px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-white shadow-lg"
          >
            {formatDuration(tooltipTime)}
          </div>
        )}
    </div>
  )
}
