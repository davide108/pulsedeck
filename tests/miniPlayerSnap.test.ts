import { describe, expect, it } from 'vitest'
import {
  computeDefaultMiniPlayerBounds,
  computeMiniPlayerSnapBounds,
  interpolateWindowBounds,
  MINI_DEFAULT_MARGIN_PX,
  MINI_SNAP_MARGIN_PX
} from '../src/main/window/miniPlayerSnap'

const WORK_AREA = { x: 0, y: 0, width: 1920, height: 1040 }
const MINI_W = 392
const MINI_H = 164

describe('miniPlayerSnap helpers', () => {
  it('snaps to all 4 display edges when within threshold', () => {
    // Left edge
    expect(
      computeMiniPlayerSnapBounds({ x: 25, y: 400, width: MINI_W, height: MINI_H }, WORK_AREA)
    ).toEqual({ x: MINI_SNAP_MARGIN_PX, y: 400, width: MINI_W, height: MINI_H })

    // Right edge
    expect(
      computeMiniPlayerSnapBounds(
        { x: WORK_AREA.width - MINI_W - 20, y: 400, width: MINI_W, height: MINI_H },
        WORK_AREA
      )
    ).toEqual({
      x: WORK_AREA.width - MINI_W - MINI_SNAP_MARGIN_PX,
      y: 400,
      width: MINI_W,
      height: MINI_H
    })

    // Top edge
    expect(
      computeMiniPlayerSnapBounds({ x: 600, y: 18, width: MINI_W, height: MINI_H }, WORK_AREA)
    ).toEqual({ x: 600, y: MINI_SNAP_MARGIN_PX, width: MINI_W, height: MINI_H })

    // Bottom edge
    expect(
      computeMiniPlayerSnapBounds(
        { x: 600, y: WORK_AREA.height - MINI_H - 30, width: MINI_W, height: MINI_H },
        WORK_AREA
      )
    ).toEqual({
      x: 600,
      y: WORK_AREA.height - MINI_H - MINI_SNAP_MARGIN_PX,
      width: MINI_W,
      height: MINI_H
    })
  })

  it('snaps to all 4 display corners when near both adjacent edges', () => {
    const maxX = WORK_AREA.width - MINI_W - MINI_SNAP_MARGIN_PX
    const maxY = WORK_AREA.height - MINI_H - MINI_SNAP_MARGIN_PX

    // Top-left
    expect(
      computeMiniPlayerSnapBounds({ x: 5, y: 10, width: MINI_W, height: MINI_H }, WORK_AREA)
    ).toEqual({ x: MINI_SNAP_MARGIN_PX, y: MINI_SNAP_MARGIN_PX, width: MINI_W, height: MINI_H })

    // Top-right
    expect(
      computeMiniPlayerSnapBounds(
        { x: WORK_AREA.width - MINI_W - 5, y: 10, width: MINI_W, height: MINI_H },
        WORK_AREA
      )
    ).toEqual({ x: maxX, y: MINI_SNAP_MARGIN_PX, width: MINI_W, height: MINI_H })

    // Bottom-left
    expect(
      computeMiniPlayerSnapBounds(
        { x: 10, y: WORK_AREA.height - MINI_H - 12, width: MINI_W, height: MINI_H },
        WORK_AREA
      )
    ).toEqual({ x: MINI_SNAP_MARGIN_PX, y: maxY, width: MINI_W, height: MINI_H })

    // Bottom-right
    expect(
      computeMiniPlayerSnapBounds(
        { x: WORK_AREA.width - MINI_W - 10, y: WORK_AREA.height - MINI_H - 10, width: MINI_W, height: MINI_H },
        WORK_AREA
      )
    ).toEqual({ x: maxX, y: maxY, width: MINI_W, height: MINI_H })
  })

  it('leaves center positions untouched and clamps out-of-bounds rects inside workArea', () => {
    expect(
      computeMiniPlayerSnapBounds({ x: 700, y: 400, width: MINI_W, height: MINI_H }, WORK_AREA)
    ).toEqual({ x: 700, y: 400, width: MINI_W, height: MINI_H })

    const secondaryWork = { x: 1920, y: 0, width: 1280, height: 720 }
    expect(
      computeMiniPlayerSnapBounds({ x: 1850, y: -50, width: MINI_W, height: MINI_H }, secondaryWork)
    ).toEqual({
      x: 1920 + MINI_SNAP_MARGIN_PX,
      y: MINI_SNAP_MARGIN_PX,
      width: MINI_W,
      height: MINI_H
    })
  })

  it('defaults to bottom-right corner and reuses prior mini bounds when provided', () => {
    expect(computeDefaultMiniPlayerBounds(WORK_AREA, MINI_W, MINI_H, null)).toEqual({
      x: WORK_AREA.width - MINI_W - MINI_DEFAULT_MARGIN_PX,
      y: WORK_AREA.height - MINI_H - MINI_DEFAULT_MARGIN_PX,
      width: MINI_W,
      height: MINI_H
    })

    expect(
      computeDefaultMiniPlayerBounds(WORK_AREA, MINI_W, MINI_H, {
        x: 20,
        y: 25,
        width: MINI_W,
        height: MINI_H
      })
    ).toEqual({
      x: MINI_SNAP_MARGIN_PX,
      y: MINI_SNAP_MARGIN_PX,
      width: MINI_W,
      height: MINI_H
    })
  })

  it('interpolates window bounds with cubic ease-out', () => {
    const from = { x: 100, y: 100, width: 1200, height: 800 }
    const to = { x: 1500, y: 800, width: 400, height: 160 }

    expect(interpolateWindowBounds(from, to, 0)).toEqual(from)
    expect(interpolateWindowBounds(from, to, 1)).toEqual(to)

    const mid = interpolateWindowBounds(from, to, 0.5)
    // Cubic ease-out at t=0.5 is 1 - 0.5^3 = 0.875
    expect(mid.x).toBe(Math.round(100 + 1400 * 0.875))
    expect(mid.width).toBe(Math.round(1200 - 800 * 0.875))
  })
})
