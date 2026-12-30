import type { Rectangle } from 'electron'

export const MINI_SNAP_THRESHOLD_PX = 40
export const MINI_SNAP_MARGIN_PX = 12
export const MINI_DEFAULT_MARGIN_PX = 16

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

/**
 * Computes magnetically snapped bounds for the Mini-Player against the active display's workArea.
 * Snaps independently on X and Y when within `thresholdPx` of any edge, naturally handling
 * all 4 display sides and all 4 display corners with a clean `marginPx` inset.
 */
export function computeMiniPlayerSnapBounds(
  bounds: Rectangle,
  workArea: Rectangle,
  thresholdPx = MINI_SNAP_THRESHOLD_PX,
  marginPx = MINI_SNAP_MARGIN_PX
): Rectangle {
  const width = bounds.width
  const height = bounds.height

  const minX = workArea.x + marginPx
  const maxX = Math.max(minX, workArea.x + workArea.width - width - marginPx)
  const minY = workArea.y + marginPx
  const maxY = Math.max(minY, workArea.y + workArea.height - height - marginPx)

  const distLeft = Math.abs(bounds.x - workArea.x)
  const distRight = Math.abs(workArea.x + workArea.width - (bounds.x + width))
  const distTop = Math.abs(bounds.y - workArea.y)
  const distBottom = Math.abs(workArea.y + workArea.height - (bounds.y + height))

  let x = clamp(bounds.x, minX, maxX)
  if (distLeft <= thresholdPx && distLeft <= distRight) {
    x = minX
  } else if (distRight <= thresholdPx) {
    x = maxX
  }

  let y = clamp(bounds.y, minY, maxY)
  if (distTop <= thresholdPx && distTop <= distBottom) {
    y = minY
  } else if (distBottom <= thresholdPx) {
    y = maxY
  }

  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height)
  }
}

/**
 * Computes the initial Mini-Player target bounds on the active display.
 * Reuses a previously snapped position if provided, otherwise docks cleanly to the bottom-right corner.
 */
export function computeDefaultMiniPlayerBounds(
  workArea: Rectangle,
  width: number,
  height: number,
  lastMiniBounds?: Rectangle | null,
  marginPx = MINI_DEFAULT_MARGIN_PX
): Rectangle {
  if (lastMiniBounds) {
    return computeMiniPlayerSnapBounds(
      { x: lastMiniBounds.x, y: lastMiniBounds.y, width, height },
      workArea,
      MINI_SNAP_THRESHOLD_PX,
      MINI_SNAP_MARGIN_PX
    )
  }

  const minX = workArea.x + marginPx
  const maxX = Math.max(minX, workArea.x + workArea.width - width - marginPx)
  const minY = workArea.y + marginPx
  const maxY = Math.max(minY, workArea.y + workArea.height - height - marginPx)

  return {
    x: Math.round(maxX),
    y: Math.round(maxY),
    width: Math.round(width),
    height: Math.round(height)
  }
}

/**
 * Cubic ease-out interpolation between two window rectangles for smooth Mini-Player transitions.
 */
export function interpolateWindowBounds(
  from: Rectangle,
  to: Rectangle,
  rawProgress: number
): Rectangle {
  const t = clamp(rawProgress, 0, 1)
  const eased = 1 - Math.pow(1 - t, 3)

  return {
    x: Math.round(from.x + (to.x - from.x) * eased),
    y: Math.round(from.y + (to.y - from.y) * eased),
    width: Math.round(from.width + (to.width - from.width) * eased),
    height: Math.round(from.height + (to.height - from.height) * eased)
  }
}
