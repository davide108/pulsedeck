import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type WheelEvent } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import { usePlayerStore } from '@/store/usePlayerStore'

export interface RotaryKnobProps {
  label: string
  value: number
  min: number
  max: number
  step: number
  defaultValue?: number
  bipolar?: boolean
  accentRgb?: string
  killed?: boolean
  showKill?: boolean
  disabled?: boolean
  size?: number
  ariaLabel: string
  formatValue?: (value: number) => string
  onChange: (value: number) => void
  onToggleKill?: () => void
}

const START_ANGLE_DEG = -135
const END_ANGLE_DEG = 135
const SWEEP_DEG = END_ANGLE_DEG - START_ANGLE_DEG // 270deg
const DRAG_SPAN_PX = 120

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val))
}

function snapToStep(val: number, step: number, min: number, max: number): number {
  if (!Number.isFinite(step) || step <= 0) return clamp(val, min, max)
  const steps = Math.round((val - min) / step)
  const snapped = min + steps * step
  // Avoid floating point noise like 0.30000000000000004
  const decimals = step < 1 ? Math.min(4, Math.ceil(-Math.log10(step)) + 1) : 0
  return clamp(Number(snapped.toFixed(decimals)), min, max)
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number): { x: number; y: number } {
  // 0deg is straight up (12 o'clock)
  const rad = ((angleDeg - 90) * Math.PI) / 180
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad)
  }
}

function describeArc(cx: number, cy: number, r: number, startAngle: number, endAngle: number): string {
  const delta = endAngle - startAngle
  if (Math.abs(delta) < 0.01) return ''
  const a1 = Math.min(startAngle, endAngle)
  const a2 = Math.max(startAngle, endAngle)
  const start = polarToCartesian(cx, cy, r, a1)
  const end = polarToCartesian(cx, cy, r, a2)
  const largeArcFlag = a2 - a1 > 180 ? 1 : 0
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r.toFixed(2)} ${r.toFixed(2)} 0 ${largeArcFlag} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`
}

function defaultFormatValue(value: number): string {
  if (Math.abs(value) < 0.005) return '0'
  return Number.isInteger(value) ? String(value) : value.toFixed(1)
}

export function RotaryKnob({
  label,
  value,
  min,
  max,
  step,
  defaultValue = 0,
  bipolar = false,
  accentRgb = 'var(--deck-a-rgb)',
  killed = false,
  showKill = false,
  disabled = false,
  size = 40,
  ariaLabel,
  formatValue,
  onChange,
  onToggleKill
}: RotaryKnobProps) {
  const dragStateRef = useRef<{
    active: boolean
    startY: number
    startValue: number
    lastEmittedValue: number
    pointerId: number | null
  }>({
    active: false,
    startY: 0,
    startValue: value,
    lastEmittedValue: value,
    pointerId: null
  })
  const reducedEffects = usePlayerStore((s) => s.appearanceSettings.reducedEffects)
  const osReducedMotion = useReducedMotion()
  const shouldReduceMotion = Boolean(reducedEffects || osReducedMotion)
  const [resetPulse, setResetPulse] = useState(0)

  const span = max - min || 1
  const safeDefault = clamp(defaultValue, min, max)
  const clampedValue = clamp(Number.isFinite(value) ? value : safeDefault, min, max)
  const ratio = (clampedValue - min) / span
  const defaultRatio = (safeDefault - min) / span

  const currentAngle = START_ANGLE_DEG + ratio * SWEEP_DEG
  const detentAngle = START_ANGLE_DEG + defaultRatio * SWEEP_DEG

  const formattedValue = formatValue ? formatValue(clampedValue) : defaultFormatValue(clampedValue)
  const ariaValueText = killed ? `Killed (${formattedValue})` : formattedValue

  const commitValue = useCallback(
    (rawNext: number) => {
      if (disabled) return
      const next = snapToStep(rawNext, step, min, max)
      if (next !== clampedValue) {
        onChange(next)
      }
    },
    [clampedValue, disabled, max, min, onChange, step]
  )

  const handleDragMove = useCallback(
    (clientY: number, shiftKey: boolean) => {
      if (!dragStateRef.current.active || disabled) return
      const deltaPx = dragStateRef.current.startY - clientY
      const sensitivity = shiftKey ? 0.25 : 1
      const deltaVal = (deltaPx / DRAG_SPAN_PX) * span * sensitivity
      const next = snapToStep(dragStateRef.current.startValue + deltaVal, step, min, max)
      if (next !== dragStateRef.current.lastEmittedValue) {
        dragStateRef.current.lastEmittedValue = next
        onChange(next)
      }
    },
    [disabled, max, min, onChange, span, step]
  )

  const endDrag = useCallback(() => {
    dragStateRef.current.active = false
    dragStateRef.current.pointerId = null
  }, [])

  useEffect(() => {
    const onWindowPointerMove = (e: globalThis.PointerEvent) => {
      if (!dragStateRef.current.active) return
      handleDragMove(e.clientY, e.shiftKey)
    }
    const onWindowPointerUp = () => {
      if (!dragStateRef.current.active) return
      endDrag()
    }
    window.addEventListener('pointermove', onWindowPointerMove)
    window.addEventListener('pointerup', onWindowPointerUp)
    window.addEventListener('pointercancel', onWindowPointerUp)
    return () => {
      window.removeEventListener('pointermove', onWindowPointerMove)
      window.removeEventListener('pointerup', onWindowPointerUp)
      window.removeEventListener('pointercancel', onWindowPointerUp)
    }
  }, [endDrag, handleDragMove])

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (disabled) return
    e.preventDefault()
    e.currentTarget.focus()
    dragStateRef.current = {
      active: true,
      startY: e.clientY,
      startValue: clampedValue,
      lastEmittedValue: clampedValue,
      pointerId: e.pointerId
    }
    if (typeof e.currentTarget.setPointerCapture === 'function') {
      try {
        e.currentTarget.setPointerCapture(e.pointerId)
      } catch {
        // Ignore in jsdom or synthetic pointer events
      }
    }
  }

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.active) return
    handleDragMove(e.clientY, e.shiftKey)
  }

  const handlePointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.active) return
    if (
      typeof e.currentTarget.hasPointerCapture === 'function' &&
      typeof e.currentTarget.releasePointerCapture === 'function' &&
      e.currentTarget.hasPointerCapture(e.pointerId)
    ) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId)
      } catch {
        // Ignore
      }
    }
    endDrag()
  }

  const handleWheel = (e: WheelEvent<HTMLDivElement>) => {
    if (disabled) return
    e.preventDefault()
    const direction = e.deltaY < 0 ? 1 : e.deltaY > 0 ? -1 : 0
    if (direction === 0) return
    const multiplier = e.shiftKey ? 0.5 : 1
    const rawNext = clampedValue + direction * step * multiplier
    const next = clamp(Number(rawNext.toFixed(4)), min, max)
    onChange(e.shiftKey ? next : snapToStep(rawNext, step, min, max))
  }

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return
    const mult = e.shiftKey ? 4 : 1
    switch (e.key) {
      case 'ArrowUp':
      case 'ArrowRight':
        e.preventDefault()
        commitValue(clampedValue + step * mult)
        break
      case 'ArrowDown':
      case 'ArrowLeft':
        e.preventDefault()
        commitValue(clampedValue - step * mult)
        break
      case 'Home':
        e.preventDefault()
        commitValue(min)
        break
      case 'End':
        e.preventDefault()
        commitValue(max)
        break
      case 'Delete':
      case 'Backspace':
        e.preventDefault()
        commitValue(safeDefault)
        setResetPulse((n) => n + 1)
        break
      default:
        break
    }
  }

  const handleDoubleClick = () => {
    if (disabled) return
    onChange(safeDefault)
    setResetPulse((n) => n + 1)
  }

  const cx = size / 2
  const cy = size / 2
  const trackRadius = Math.max(10, size / 2 - 4)
  const capRadius = Math.max(6, trackRadius - 5)

  const bgArcPath = describeArc(cx, cy, trackRadius, START_ANGLE_DEG, END_ANGLE_DEG)

  const showDetent = safeDefault > min && safeDefault < max
  const isCutBelowDefault = clampedValue < safeDefault - step * 0.25
  const isAboveDefault = clampedValue > safeDefault + step * 0.25

  const valueArcStart = bipolar || showDetent ? detentAngle : START_ANGLE_DEG
  const valueArcEnd = currentAngle
  const valueArcPath = describeArc(cx, cy, trackRadius, valueArcStart, valueArcEnd)

  let arcStroke = `rgb(${accentRgb})`
  if (killed) {
    arcStroke = 'rgba(244, 63, 94, 0.45)'
  } else if (showKill && isCutBelowDefault) {
    arcStroke = '#fb7185'
  } else if (bipolar && isCutBelowDefault) {
    arcStroke = '#f59e0b'
  } else if (bipolar && isAboveDefault) {
    arcStroke = '#14b8a6'
  }

  const pointerInner = polarToCartesian(cx, cy, capRadius * 0.28, currentAngle)
  const pointerOuter = polarToCartesian(cx, cy, capRadius - 1.5, currentAngle)
  const detentInner = polarToCartesian(cx, cy, trackRadius - 2.5, detentAngle)
  const detentOuter = polarToCartesian(cx, cy, trackRadius + 2.5, detentAngle)

  return (
    <div className="flex flex-col items-center gap-1 select-none">
      <div className="flex items-center gap-1">
        <div
          role="slider"
          data-rotary-knob="true"
          tabIndex={disabled ? -1 : 0}
          aria-label={ariaLabel}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={clampedValue}
          aria-valuetext={ariaValueText}
          aria-disabled={disabled || undefined}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={endDrag}
          onWheel={handleWheel}
          onKeyDown={handleKeyDown}
          onDoubleClick={handleDoubleClick}
          title={`${ariaLabel}: ${ariaValueText} (Drag, scroll, or double-click to reset)`}
          className={`relative flex items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
            disabled ? 'cursor-not-allowed opacity-40' : 'cursor-ns-resize'
          } ${killed ? 'opacity-55' : ''}`}
          style={{ width: size, height: size }}
        >
          <svg
            width={size}
            height={size}
            viewBox={`0 0 ${size} ${size}`}
            className="pointer-events-none block overflow-visible"
            aria-hidden="true"
          >
            {/* Background track arc */}
            <path
              d={bgArcPath}
              fill="none"
              stroke="rgba(255, 255, 255, 0.12)"
              strokeWidth={3}
              strokeLinecap="round"
            />

            {/* Center detent tick */}
            {showDetent && (
              <line
                x1={detentInner.x}
                y1={detentInner.y}
                x2={detentOuter.x}
                y2={detentOuter.y}
                stroke="rgba(255, 255, 255, 0.38)"
                strokeWidth={1.25}
                strokeLinecap="round"
              />
            )}

            {/* Active value arc */}
            {valueArcPath && (
              <path
                d={valueArcPath}
                fill="none"
                stroke={arcStroke}
                strokeWidth={3}
                strokeLinecap="round"
              />
            )}

            {/* Physical knob cap & indicator needle with tactile spring detent on reset */}
            <motion.g
              key={resetPulse}
              initial={shouldReduceMotion || resetPulse === 0 ? false : { scale: 0.91 }}
              animate={{ scale: 1 }}
              transition={{ type: 'spring', stiffness: 520, damping: 24, mass: 0.6 }}
              style={{ transformOrigin: `${cx}px ${cy}px` }}
            >
              <circle
                cx={cx}
                cy={cy}
                r={capRadius}
                fill="var(--surface-2)"
                stroke="rgba(255, 255, 255, 0.14)"
                strokeWidth={1.25}
              />

              {/* Indicator needle */}
              <line
                x1={pointerInner.x}
                y1={pointerInner.y}
                x2={pointerOuter.x}
                y2={pointerOuter.y}
                stroke={killed ? '#fda4af' : '#f1f5f9'}
                strokeWidth={2}
                strokeLinecap="round"
              />
            </motion.g>
          </svg>
        </div>

        {showKill && onToggleKill && (
          <button
            type="button"
            disabled={disabled}
            onClick={onToggleKill}
            aria-label={`Kill ${label} EQ`}
            aria-pressed={killed}
            title={killed ? `Unkill ${label} EQ` : `Kill ${label} EQ`}
            className={`flex h-5 w-5 items-center justify-center rounded border font-mono text-[11px] font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-40 ${
              killed
                ? 'border-rose-400/75 bg-rose-500/30 text-rose-100'
                : 'border-white/[0.12] bg-surfaceInset text-slate-400 hover:border-rose-400/45 hover:text-rose-200'
            }`}
          >
            K
          </button>
        )}
      </div>

      <div className="flex flex-col items-center leading-tight">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
          {label}
        </span>
        <span
          className={`font-mono text-[11px] tabular-nums ${
            killed
              ? 'font-bold text-rose-300'
              : showKill && isCutBelowDefault
                ? 'text-rose-300'
                : 'text-slate-400'
          }`}
        >
          {killed ? 'KILL' : formattedValue}
        </span>
      </div>
    </div>
  )
}
