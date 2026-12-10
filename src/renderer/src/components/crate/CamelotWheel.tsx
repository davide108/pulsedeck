import type { KeyboardEvent } from 'react'
import {
  camelotToMusicalName,
  getCamelotCompatibility,
  type CamelotKey,
  type CamelotMode
} from '@shared/camelot'

export interface CamelotWheelProps {
  selectedKey: CamelotKey | null
  onSelectKey: (key: CamelotKey | null) => void
  keyCounts?: Partial<Record<CamelotKey, number>>
  size?: number
  className?: string
}

const HOURS = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] as const
const VIEWBOX_SIZE = 220
const CENTER = VIEWBOX_SIZE / 2
const HUB_RADIUS = 35
const INNER_RING_R1 = 38
const INNER_RING_R2 = 71
const OUTER_RING_R1 = 71
const OUTER_RING_R2 = 104

function polarToCartesian(
  cx: number,
  cy: number,
  radius: number,
  angleDeg: number
): { x: number; y: number } {
  const rad = (angleDeg * Math.PI) / 180
  return {
    x: Number((cx + radius * Math.cos(rad)).toFixed(3)),
    y: Number((cy + radius * Math.sin(rad)).toFixed(3))
  }
}

function buildAnnularSectorPath(
  cx: number,
  cy: number,
  rInner: number,
  rOuter: number,
  startDeg: number,
  endDeg: number
): string {
  const outerStart = polarToCartesian(cx, cy, rOuter, startDeg)
  const outerEnd = polarToCartesian(cx, cy, rOuter, endDeg)
  const innerEnd = polarToCartesian(cx, cy, rInner, endDeg)
  const innerStart = polarToCartesian(cx, cy, rInner, startDeg)

  return [
    `M ${outerStart.x} ${outerStart.y}`,
    `A ${rOuter} ${rOuter} 0 0 1 ${outerEnd.x} ${outerEnd.y}`,
    `L ${innerEnd.x} ${innerEnd.y}`,
    `A ${rInner} ${rInner} 0 0 0 ${innerStart.x} ${innerStart.y}`,
    'Z'
  ].join(' ')
}

export function CamelotWheel({
  selectedKey,
  onSelectKey,
  keyCounts,
  size = 220,
  className = ''
}: CamelotWheelProps) {
  const selectedMusical = selectedKey ? camelotToMusicalName(selectedKey) : ''

  const handleToggleKey = (key: CamelotKey) => {
    onSelectKey(selectedKey === key ? null : key)
  }

  const handleKeyDown = (e: KeyboardEvent<SVGGElement>, action: () => void) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      action()
    }
  }

  const renderSector = (hour: number, sectorIndex: number, mode: CamelotMode) => {
    const key = `${hour}${mode}` as CamelotKey
    const musical = camelotToMusicalName(key)
    const count = keyCounts?.[key]

    // Hour 12 centered at -90deg; each sector spans 30deg
    const centerDeg = -90 + sectorIndex * 30
    const startDeg = centerDeg - 15
    const endDeg = centerDeg + 15

    const r1 = mode === 'A' ? INNER_RING_R1 : OUTER_RING_R1
    const r2 = mode === 'A' ? INNER_RING_R2 : OUTER_RING_R2
    const labelRadius = (r1 + r2) / 2
    const labelPos = polarToCartesian(CENTER, CENTER, labelRadius, centerDeg)
    const pathD = buildAnnularSectorPath(CENTER, CENTER, r1, r2, startDeg, endDeg)

    const isSelected = selectedKey === key
    const compat =
      selectedKey && !isSelected
        ? getCamelotCompatibility(selectedKey, key)
        : null
    const isCompatible = Boolean(compat?.compatible)
    const isPrimaryNeighbor = Boolean(compat && compat.compatible && compat.score >= 0.85)

    let fill = 'rgb(var(--surface-2-rgb))'
    let stroke = 'rgba(255, 255, 255, 0.12)'
    let strokeWidth = 1
    let textColor = count === 0 ? '#94A3B8' : '#CBD5E1'

    if (isSelected) {
      fill = 'rgb(var(--deck-a-rgb) / 0.85)'
      stroke = '#F59E0B'
      strokeWidth = 1.75
      textColor = '#0A0B0F'
    } else if (isCompatible) {
      fill = isPrimaryNeighbor
        ? 'rgb(var(--deck-b-rgb) / 0.65)'
        : 'rgb(var(--deck-b-rgb) / 0.35)'
      stroke = isPrimaryNeighbor
        ? 'rgb(var(--deck-b-rgb) / 0.95)'
        : 'rgb(var(--deck-b-rgb) / 0.7)'
      strokeWidth = 1.25
      textColor = '#F8FAFC'
    }

    const countSuffix =
      count !== undefined ? ` — ${count} ${count === 1 ? 'track' : 'tracks'}` : ''
    const ariaLabel = `Camelot ${key}${musical ? ` (${musical})` : ''}${countSuffix}`

    return (
      <g
        key={key}
        role="button"
        tabIndex={0}
        aria-label={ariaLabel}
        aria-pressed={isSelected}
        data-camelot-key={key}
        data-compatible={isCompatible ? 'true' : 'false'}
        onClick={() => handleToggleKey(key)}
        onKeyDown={(e) => handleKeyDown(e, () => handleToggleKey(key))}
        className="cursor-pointer transition-opacity hover:opacity-95 focus-visible:outline-none focus-visible:[&>path]:stroke-accent focus-visible:[&>path]:stroke-[2.5]"
      >
        <title>{ariaLabel}</title>
        <path
          d={pathD}
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          className="transition-colors"
        />
        <text
          x={labelPos.x}
          y={labelPos.y}
          textAnchor="middle"
          dominantBaseline="central"
          fill={textColor}
          className="pointer-events-none select-none font-mono text-[11px] font-semibold tabular-nums"
        >
          {key}
        </text>
      </g>
    )
  }

  return (
    <div className={`flex flex-col items-center ${className}`}>
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${VIEWBOX_SIZE} ${VIEWBOX_SIZE}`}
        role="group"
        aria-label="Camelot harmonic wheel"
        className="overflow-visible select-none"
      >
        {/* Outer Ring (B - Major) & Inner Ring (A - Minor) */}
        {HOURS.map((hour, idx) => renderSector(hour, idx, 'B'))}
        {HOURS.map((hour, idx) => renderSector(hour, idx, 'A'))}

        {/* Center Hub */}
        <g
          role="button"
          tabIndex={0}
          aria-label={
            selectedKey
              ? `Clear Camelot key ${selectedKey} (${selectedMusical})`
              : 'All Camelot keys active'
          }
          data-camelot-hub="true"
          onClick={() => onSelectKey(null)}
          onKeyDown={(e) => handleKeyDown(e, () => onSelectKey(null))}
          className="cursor-pointer focus-visible:outline-none focus-visible:[&>circle]:stroke-accent focus-visible:[&>circle]:stroke-[2.5]"
        >
          <title>
            {selectedKey ? 'Click to show all keys' : 'All keys shown'}
          </title>
          <circle
            cx={CENTER}
            cy={CENTER}
            r={HUB_RADIUS}
            fill="rgb(var(--surface-inset-rgb))"
            stroke={
              selectedKey
                ? 'rgb(var(--deck-a-rgb) / 0.65)'
                : 'rgba(255, 255, 255, 0.14)'
            }
            strokeWidth={1.5}
          />
          {selectedKey ? (
            <>
              <text
                x={CENTER}
                y={CENTER - 6}
                textAnchor="middle"
                dominantBaseline="central"
                className="pointer-events-none fill-deckA font-mono text-lg font-bold tabular-nums"
              >
                {selectedKey}
              </text>
              <text
                x={CENTER}
                y={CENTER + 13}
                textAnchor="middle"
                dominantBaseline="central"
                className="pointer-events-none fill-slate-300 text-[11px] font-medium"
              >
                {selectedMusical}
              </text>
            </>
          ) : (
            <>
              <text
                x={CENTER}
                y={CENTER - 4}
                textAnchor="middle"
                dominantBaseline="central"
                className="pointer-events-none fill-slate-100 font-mono text-sm font-bold tracking-wider tabular-nums"
              >
                ALL
              </text>
              <text
                x={CENTER}
                y={CENTER + 13}
                textAnchor="middle"
                dominantBaseline="central"
                className="pointer-events-none fill-slate-400 text-[11px]"
              >
                1A–12B
              </text>
            </>
          )}
        </g>
      </svg>
    </div>
  )
}
