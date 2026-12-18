// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import React, { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AutoDjQueuePanel } from '@/components/player/AutoDjQueuePanel'
import { DualDeckView } from '@/components/player/DualDeckView'
import { RotaryKnob } from '@/components/player/RotaryKnob'
import { StackedDualWaveform } from '@/components/player/StackedDualWaveform'
import { useLibraryStore } from '@/store/useLibraryStore'
import { usePartyStore } from '@/store/usePartyStore'
import { usePlayerStore } from '@/store/usePlayerStore'
import {
  DEFAULT_APPEARANCE_SETTINGS,
  DEFAULT_AUDIO_SETTINGS,
  DEFAULT_AUTO_DJ_CONFIG,
  DEFAULT_HOT_CUE_COLORS,
  DEFAULT_LIBRARY_SETTINGS,
  type AutoDjQueueItem,
  type DeckTelemetry,
  type TrackRecord
} from '@shared/types'

const REPO_ROOT = resolve(__dirname, '..')

function readRepoFile(relPath: string): string {
  return readFileSync(resolve(REPO_ROOT, relPath), 'utf8')
}

function makeTrack(id: number, overrides: Partial<TrackRecord> = {}): TrackRecord {
  return {
    id,
    folderId: 1,
    filePath: `/Music/track-${id}.mp3`,
    fileSize: 4_096_000,
    fileMtime: 1_700_000_000_000,
    format: 'mp3',
    title: `Track ${id}`,
    artist: `Artist ${id}`,
    album: `Album ${id}`,
    albumArtist: `Artist ${id}`,
    genre: 'Melodic Techno',
    year: 2025,
    trackNumber: id,
    duration: 240,
    artworkPath: null,
    bpm: 124,
    bpmSource: 'analyzed',
    musicalKey: 'Am',
    camelotKey: '8A',
    keySource: 'analyzed',
    replaygainDb: -2.5,
    energy: 0.78,
    waveformPeaks: [0.25, 0.5, 0.85, 0.45, 0.7, 0.9, 0.35],
    introCueSec: 8,
    outroCueSec: 210,
    hotCues: [],
    beatgridOffsetSec: 0.1,
    analysisStatus: 'done',
    isMissing: false,
    playCount: 3,
    lastPlayedAt: null,
    addedAt: 1_700_000_000_000,
    metadataEditedAt: null,
    isLiked: false,
    likedAt: null,
    ...overrides
  }
}

function makeDeckTelemetry(
  deckId: 'A' | 'B',
  overrides: Partial<DeckTelemetry> = {}
): DeckTelemetry {
  return {
    deckId,
    track: null,
    status: 'idle',
    currentTime: 0,
    duration: 0,
    playbackRate: 1,
    crossfadeGain: deckId === 'A' ? 1 : 0,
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
    pflEnabled: false,
    ...overrides
  }
}

function createPointerEvent(type: string, init: PointerEventInit = {}): Event {
  if (typeof window.PointerEvent === 'function') {
    return new window.PointerEvent(type, { bubbles: true, cancelable: true, ...init })
  }
  return new window.MouseEvent(type, { bubbles: true, cancelable: true, ...init })
}

const activeMounts: Array<{ root: Root; container: HTMLDivElement }> = []

async function mount(element: ReactElement) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  activeMounts.push({ root, container })
  await act(async () => {
    root.render(element)
  })
  return {
    container,
    rerender: async (next: ReactElement) => {
      await act(async () => {
        root.render(next)
      })
    },
    unmount: async () => {
      await act(async () => {
        root.unmount()
      })
      container.remove()
    }
  }
}

function resetStores() {
  usePlayerStore.setState({
    activeTrack: null,
    isPlaying: false,
    volume: 0.85,
    muted: false,
    shuffle: false,
    repeatMode: 'off',
    autoDjConfig: { ...DEFAULT_AUTO_DJ_CONFIG },
    autoDjQueue: [],
    audioSettings: { ...DEFAULT_AUDIO_SETTINGS },
    appearanceSettings: { ...DEFAULT_APPEARANCE_SETTINGS },
    librarySettings: { ...DEFAULT_LIBRARY_SETTINGS },
    pflNotice: null,
    telemetry: {
      activeDeckId: 'A',
      crossfader: 0,
      decks: {
        A: makeDeckTelemetry('A'),
        B: makeDeckTelemetry('B')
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
  })

  useLibraryStore.setState({
    folders: [],
    tracks: [],
    allTracks: [],
    playlists: [],
    facets: {
      genres: [],
      keys: [],
      minBpm: null,
      maxBpm: null,
      totalTracks: 0,
      analyzedTracks: 0,
      likedTracks: 0
    }
  })

  usePartyStore.setState({
    session: null,
    tvModeOpen: false
  })
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    writable: true,
    value: 1024
  })

  if (typeof window.PointerEvent !== 'function') {
    window.PointerEvent = window.MouseEvent as unknown as typeof PointerEvent
  }

  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: vi.fn((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn()
    }))
  })

  window.ResizeObserver = class MockResizeObserver {
    private cb: ResizeObserverCallback
    constructor(cb: ResizeObserverCallback) {
      this.cb = cb
    }
    observe(target: Element) {
      this.cb(
        [
          {
            target,
            contentRect: {
              width: 600,
              height: 58,
              top: 0,
              left: 0,
              bottom: 58,
              right: 600,
              x: 0,
              y: 0,
              toJSON: () => ({})
            } as DOMRectReadOnly,
            borderBoxSize: [],
            contentBoxSize: [],
            devicePixelContentBoxSize: []
          }
        ],
        this as unknown as ResizeObserver
      )
    }
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver

  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
    const gradient = { addColorStop: vi.fn() }
    return {
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      fill: vi.fn(),
      arc: vi.fn(),
      rect: vi.fn(),
      roundRect: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      scale: vi.fn(),
      setTransform: vi.fn(),
      createLinearGradient: vi.fn(() => gradient),
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      globalAlpha: 1
    } as unknown as CanvasRenderingContext2D
  })

  resetStores()
})

afterEach(async () => {
  while (activeMounts.length > 0) {
    const entry = activeMounts.pop()
    if (!entry) continue
    await act(async () => {
      entry.root.unmount()
    })
    entry.container.remove()
  }
  document.body.innerHTML = ''
  resetStores()
  vi.restoreAllMocks()
})

describe('Phase 3 M2: DJ Booth 2.0 (2.0-P3-02)', () => {
  it('StackedDualWaveform renders Deck A/B lanes, center playhead, loop overlay, hot cue pins, and keyboard/pointer scrubbing', async () => {
    const trackA = makeTrack(1, {
      title: 'Midnight Horizon',
      bpm: 124,
      hotCues: [
        { slot: 0, timeSec: 60, label: 'Drop', color: DEFAULT_HOT_CUE_COLORS[0] },
        { slot: 1, timeSec: 66, label: 'Break', color: DEFAULT_HOT_CUE_COLORS[1] }
      ]
    })
    const trackB = makeTrack(2, {
      title: 'Solstice Pulse',
      bpm: 126
    })

    const onSeekDeck = vi.fn()
    const onJumpHotCue = vi.fn()

    const deckA = makeDeckTelemetry('A', {
      track: trackA,
      duration: 240,
      currentTime: 62,
      loopEnabled: true,
      loopBeats: 8,
      loopStartSec: 58,
      loopEndSec: 65
    })
    const deckB = makeDeckTelemetry('B', {
      track: trackB,
      duration: 240,
      currentTime: 30
    })

    const { container } = await mount(
      React.createElement(StackedDualWaveform, {
        deckA,
        deckB,
        showCueMarkers: true,
        onSeekDeck,
        onJumpHotCue
      })
    )

    const well = container.querySelector('[data-testid="stacked-dual-waveform"]') as HTMLElement
    expect(well).not.toBeNull()
    expect(well.className).toContain('bg-surfaceInset')
    expect(well.textContent).toContain('DECK A · Midnight Horizon · 124.0 BPM')
    expect(well.textContent).toContain('DECK B · Solstice Pulse · 126.0 BPM')

    const playhead = container.querySelector('[data-testid="stacked-center-playhead"]') as HTMLElement
    expect(playhead).not.toBeNull()
    expect(playhead.className).toContain('left-1/2')
    expect(playhead.className).toContain('w-[2px]')

    const loopOverlayA = container.querySelector('[data-testid="stacked-loop-overlay-A"]')
    expect(loopOverlayA).not.toBeNull()
    expect(loopOverlayA?.textContent).toContain('8B')

    // Hot Cue 1 & 2 buttons visible inside 24s window around 62s; clicking jumps without scrubbing
    const hotCue1Btn = container.querySelector(
      'button[aria-label="Jump to Deck A Hot Cue 1"]'
    ) as HTMLButtonElement
    expect(hotCue1Btn).not.toBeNull()
    await act(async () => {
      hotCue1Btn.click()
    })
    expect(onJumpHotCue).toHaveBeenCalledWith('A', 0)
    expect(onSeekDeck).not.toHaveBeenCalled()

    // Slider ARIA + keyboard scrubbing (±5s, Shift ±15s)
    const laneA = container.querySelector(
      '[role="slider"][aria-label="Deck A waveform position"]'
    ) as HTMLElement
    const laneB = container.querySelector(
      '[role="slider"][aria-label="Deck B waveform position"]'
    ) as HTMLElement
    expect(laneA).not.toBeNull()
    expect(laneB).not.toBeNull()
    expect(laneA.tabIndex).toBe(0)
    expect(laneA.getAttribute('aria-valuemin')).toBe('0')
    expect(laneA.getAttribute('aria-valuemax')).toBe('240')
    expect(laneA.getAttribute('aria-valuenow')).toBe('62')

    await act(async () => {
      laneA.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }))
    })
    expect(onSeekDeck).toHaveBeenLastCalledWith('A', 67)

    await act(async () => {
      laneA.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowLeft', shiftKey: true, bubbles: true, cancelable: true })
      )
    })
    expect(onSeekDeck).toHaveBeenLastCalledWith('A', 47)

    // Pointer drag scrubbing: ((clientX - center) / width * windowSec)
    vi.spyOn(laneB, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 240,
      bottom: 58,
      width: 240,
      height: 58,
      x: 0,
      y: 0,
      toJSON: () => ({})
    } as DOMRect)

    await act(async () => {
      laneB.dispatchEvent(createPointerEvent('pointerdown', { clientX: 180, pointerId: 1 }))
    })
    // center = 120, clientX = 180 => +60/240 * 24 = +6s from currentTime 30 => 36
    expect(onSeekDeck).toHaveBeenLastCalledWith('B', 36)

    await act(async () => {
      laneB.dispatchEvent(createPointerEvent('pointermove', { clientX: 210, pointerId: 1 }))
    })
    // +90/240 * 24 = +9s from baseTime 30 => 39
    expect(onSeekDeck).toHaveBeenLastCalledWith('B', 39)

    await act(async () => {
      laneB.dispatchEvent(createPointerEvent('pointerup', { clientX: 210, pointerId: 1 }))
    })

    // Reduced effects removes playhead glow
    await act(async () => {
      usePlayerStore.setState({
        appearanceSettings: { ...DEFAULT_APPEARANCE_SETTINGS, reducedEffects: true }
      })
    })
    expect(playhead.className).not.toContain('shadow-[0_0_8px')
  })

  it('RotaryKnob supports pointer drag, wheel, keyboard navigation, double-click reset, and K kill toggle', async () => {
    const onChange = vi.fn()
    const onToggleKill = vi.fn()

    const { container } = await mount(
      React.createElement(RotaryKnob, {
        label: 'MID',
        value: 0,
        min: -24,
        max: 12,
        step: 0.5,
        defaultValue: 0,
        showKill: true,
        killed: false,
        ariaLabel: 'Deck A Mid EQ',
        onChange,
        onToggleKill
      })
    )

    const knob = container.querySelector('[role="slider"][data-rotary-knob="true"]') as HTMLElement
    expect(knob).not.toBeNull()
    expect(knob.tabIndex).toBe(0)
    expect(knob.getAttribute('aria-label')).toBe('Deck A Mid EQ')
    expect(knob.getAttribute('aria-valuemin')).toBe('-24')
    expect(knob.getAttribute('aria-valuemax')).toBe('12')
    expect(knob.getAttribute('aria-valuenow')).toBe('0')
    expect(knob.className).toContain('focus-visible:ring-2')
    expect(knob.className).toContain('focus-visible:ring-accent')

    // ArrowUp (+0.5) & Shift+ArrowRight (+2)
    await act(async () => {
      knob.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }))
    })
    expect(onChange).toHaveBeenLastCalledWith(0.5)

    await act(async () => {
      knob.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true, cancelable: true })
      )
    })
    expect(onChange).toHaveBeenLastCalledWith(2)

    await act(async () => {
      knob.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }))
    })
    expect(onChange).toHaveBeenLastCalledWith(-24)

    await act(async () => {
      knob.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }))
    })
    expect(onChange).toHaveBeenLastCalledWith(12)

    // Wheel up (+step)
    await act(async () => {
      knob.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true }))
    })
    expect(onChange).toHaveBeenLastCalledWith(0.5)

    // Vertical pointer drag: 120px travel = 36 span => +60px up = +18 -> 12 (clamped at max)
    await act(async () => {
      knob.dispatchEvent(createPointerEvent('pointerdown', { clientY: 200, pointerId: 1 }))
      knob.dispatchEvent(createPointerEvent('pointermove', { clientY: 180, pointerId: 1 }))
    })
    // +20px / 120 * 36 = +6
    expect(onChange).toHaveBeenLastCalledWith(6)

    // Shift fine drag: +20px * 0.25 / 120 * 36 = +1.5
    await act(async () => {
      knob.dispatchEvent(createPointerEvent('pointermove', { clientY: 180, shiftKey: true, pointerId: 1 }))
      knob.dispatchEvent(createPointerEvent('pointerup', { clientY: 180, pointerId: 1 }))
    })
    expect(onChange).toHaveBeenLastCalledWith(1.5)

    // Double-click reset
    await act(async () => {
      knob.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }))
    })
    expect(onChange).toHaveBeenLastCalledWith(0)

    // Kill button
    const killBtn = container.querySelector('button[aria-label="Kill MID EQ"]') as HTMLButtonElement
    expect(killBtn).not.toBeNull()
    expect(killBtn.getAttribute('aria-pressed')).toBe('false')
    await act(async () => {
      killBtn.click()
    })
    expect(onToggleKill).toHaveBeenCalledTimes(1)
  })

  it('DualDeckView renders 3-column console, stereo LED VU meters, channel faders, harmonic badge, and collapsible Performance Pads', async () => {
    const trackA = makeTrack(11, {
      title: 'Amber Lead',
      bpm: 124,
      camelotKey: '8A',
      hotCues: [{ slot: 0, timeSec: 16, label: 'Cue 1', color: DEFAULT_HOT_CUE_COLORS[0] }]
    })
    const trackB = makeTrack(12, {
      title: 'Teal Groove',
      bpm: 124,
      camelotKey: '9A'
    })

    const getFrequencyData = vi.fn((target?: Uint8Array) => {
      const buf = target ?? new Uint8Array(64)
      buf.fill(180)
      return buf
    })
    const rafSpy = vi
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation(() => 1)
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})

    usePlayerStore.setState({
      getFrequencyData,
      telemetry: {
        activeDeckId: 'A',
        crossfader: 0.5,
        decks: {
          A: makeDeckTelemetry('A', {
            track: trackA,
            status: 'playing',
            duration: 240,
            currentTime: 24,
            crossfadeGain: 0.707,
            channelGain: 1
          }),
          B: makeDeckTelemetry('B', {
            track: trackB,
            status: 'playing',
            duration: 240,
            currentTime: 40,
            crossfadeGain: 0.707,
            channelGain: 0.85
          })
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
    })

    // Viewport < 1280px defaults Performance Pads collapsed while Tempo pitch faders remain mounted
    window.innerWidth = 1024
    const { container, unmount } = await mount(React.createElement(DualDeckView))

    expect(container.querySelector('[data-testid="stacked-dual-waveform"]')).not.toBeNull()
    expect(container.querySelector('[data-testid="mixer-vu-meters"]')).not.toBeNull()
    expect(rafSpy).toHaveBeenCalled()

    const vuSegments = container.querySelectorAll('[data-vu-segment]')
    expect(vuSegments).toHaveLength(28) // 14 L + 14 R

    const harmonicBadge = container.querySelector('[data-testid="harmonic-match-badge"]')
    expect(harmonicBadge?.textContent).toContain('92% Harmonic Match · 8A → 9A')

    // 50/50 crossfader button & channel volume faders & tempo pitch faders all mounted
    expect(container.querySelector('input[aria-label="Deck A tempo pitch"]')).not.toBeNull()
    expect(container.querySelector('input[aria-label="Deck B tempo pitch"]')).not.toBeNull()
    expect(container.querySelector('input[aria-label="Deck A channel volume"]')).not.toBeNull()
    expect(container.querySelector('input[aria-label="Deck B channel volume"]')).not.toBeNull()
    expect(container.querySelector('input[aria-label="Deck A to Deck B crossfader"]')).not.toBeNull()

    // Performance Pads collapsed by default on <1280px with summary pill
    const drawerA = container.querySelector('[data-testid="deck-A-pads-drawer"]') as HTMLElement
    const toggleA = drawerA.querySelector('button[aria-expanded]') as HTMLButtonElement
    expect(toggleA.getAttribute('aria-expanded')).toBe('false')
    expect(container.querySelector('[data-testid="deck-A-pads-summary"]')?.textContent).toContain(
      'Pads · 1 cues · Loop 8B'
    )
    expect(drawerA.querySelector('button[aria-label="Set cue point on Deck A"]')).toBeNull()

    // Toggle open reveals Hot Cues, Loop, Cue Set, and Beatgrid
    await act(async () => {
      toggleA.click()
    })
    expect(toggleA.getAttribute('aria-expanded')).toBe('true')
    expect(drawerA.querySelector('button[aria-label="Set cue point on Deck A"]')).not.toBeNull()
    expect(drawerA.querySelector('button[aria-label="Jump to Hot Cue 1 at 0:16 on Deck A"]')).not.toBeNull()

    await unmount()

    // Viewport >= 1280px defaults Performance Pads expanded
    window.innerWidth = 1440
    const wideMount = await mount(React.createElement(DualDeckView))
    const wideDrawerB = wideMount.container.querySelector('[data-testid="deck-B-pads-drawer"]') as HTMLElement
    const wideToggleB = wideDrawerB.querySelector('button[aria-expanded]') as HTMLButtonElement
    expect(wideToggleB.getAttribute('aria-expanded')).toBe('true')
  })

  it('AutoDjQueuePanel provides WAI-ARIA tabpanel wiring and decluttered overflow menu closing on Escape and outside click', async () => {
    const t1 = makeTrack(101, { title: 'Glue', artist: 'Bicep', bpm: 125, camelotKey: '9A', duration: 268 })
    const t2 = makeTrack(102, { title: 'Held', artist: 'Kiasmos', bpm: 123, camelotKey: '8A', duration: 310 })
    const queue: AutoDjQueueItem[] = [
      {
        track: t1,
        locked: false,
        score: 0.96,
        bpmScore: 0.98,
        harmonicScore: 0.95,
        flowScore: 0.92,
        matchReason: 'Adjacent (+1)',
        tempoRelation: 'close',
        harmonicRelation: 'Adjacent (+1)'
      },
      {
        track: t2,
        locked: false,
        score: 0.91,
        bpmScore: 0.9,
        harmonicScore: 1,
        flowScore: 0.85,
        matchReason: 'Exact Match',
        tempoRelation: 'close',
        harmonicRelation: 'Exact Match'
      }
    ]

    const toggleQueueLock = vi.fn()
    const reorderQueue = vi.fn()
    const removeFromQueue = vi.fn()
    const loadTrackToDeck = vi.fn(async () => {})

    usePlayerStore.setState({
      autoDjConfig: { ...DEFAULT_AUTO_DJ_CONFIG, enabled: true },
      autoDjQueue: queue,
      toggleQueueLock,
      reorderQueue,
      removeFromQueue,
      loadTrackToDeck
    })
    useLibraryStore.setState({ allTracks: [t1, t2] })

    const { container } = await mount(
      React.createElement(AutoDjQueuePanel, { showDeckControls: true })
    )

    const queueTab = container.querySelector('#dj-tab-queue[role="tab"]') as HTMLButtonElement
    const libraryTab = container.querySelector('#dj-tab-library[role="tab"]') as HTMLButtonElement
    expect(queueTab).not.toBeNull()
    expect(queueTab.getAttribute('aria-controls')).toBe('dj-panel-queue')
    expect(queueTab.getAttribute('aria-selected')).toBe('true')

    const panel = container.querySelector('[role="tabpanel"]#dj-panel-queue') as HTMLElement
    expect(panel).not.toBeNull()
    expect(panel.getAttribute('aria-labelledby')).toBe('dj-tab-queue')
    expect(panel.textContent).toContain('Next')
    expect(panel.textContent).toContain('96% Match')

    // Load A / Load B primary quick actions
    const loadABtn = panel.querySelector('button[aria-label="Load Glue onto Deck A"]') as HTMLButtonElement
    expect(loadABtn).not.toBeNull()
    await act(async () => {
      loadABtn.click()
    })
    expect(loadTrackToDeck).toHaveBeenCalledWith('A', t1, { autoplay: false })

    // Overflow menu open -> Lock / Move Down / Remove
    const menuTrigger = panel.querySelector(
      'button[aria-haspopup="menu"][aria-label="Queue actions for Glue"]'
    ) as HTMLButtonElement
    expect(menuTrigger).not.toBeNull()
    expect(menuTrigger.getAttribute('aria-expanded')).toBe('false')

    await act(async () => {
      menuTrigger.click()
    })
    expect(menuTrigger.getAttribute('aria-expanded')).toBe('true')

    const menu = panel.querySelector('[role="menu"]') as HTMLElement
    expect(menu).not.toBeNull()
    const menuItems = Array.from(menu.querySelectorAll('[role="menuitem"]')) as HTMLButtonElement[]
    expect(menuItems.map((m) => m.textContent?.trim())).toEqual([
      'Lock',
      'Move Up',
      'Move Down',
      'Remove'
    ])

    // Escape closes menu
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(panel.querySelector('[role="menu"]')).toBeNull()
    expect(menuTrigger.getAttribute('aria-expanded')).toBe('false')

    // Reopen and close on outside click
    await act(async () => {
      menuTrigger.click()
    })
    expect(panel.querySelector('[role="menu"]')).not.toBeNull()
    await act(async () => {
      document.body.dispatchEvent(createPointerEvent('pointerdown', { bubbles: true }))
    })
    expect(panel.querySelector('[role="menu"]')).toBeNull()

    // Reopen and trigger Lock
    await act(async () => {
      menuTrigger.click()
    })
    const lockItem = Array.from(panel.querySelectorAll('[role="menuitem"]')).find((el) =>
      el.textContent?.includes('Lock')
    ) as HTMLButtonElement
    await act(async () => {
      lockItem.click()
    })
    expect(toggleQueueLock).toHaveBeenCalledWith(0)
    expect(panel.querySelector('[role="menu"]')).toBeNull()

    // Switch tab updates tabpanel id & aria-labelledby
    await act(async () => {
      libraryTab.click()
    })
    const libPanel = container.querySelector('[role="tabpanel"]#dj-panel-library') as HTMLElement
    expect(libPanel).not.toBeNull()
    expect(libPanel.getAttribute('aria-labelledby')).toBe('dj-tab-library')
  })

  it('renders scratchable VinylPlatter above transport controls on both decks and dispatches scratch & seek callbacks', async () => {
    const trackA = makeTrack(101, { title: 'Midnight Vinyl', artist: 'Kaelen Vance', duration: 240 })
    const startDeckScratch = vi.fn()
    const scratchDeck = vi.fn()
    const endDeckScratch = vi.fn()
    const seekDeck = vi.fn()

    usePlayerStore.setState({
      telemetry: {
        activeDeckId: 'A',
        crossfader: 0,
        decks: {
          A: makeDeckTelemetry('A', {
            track: trackA,
            status: 'playing',
            currentTime: 30,
            duration: 240
          }),
          B: makeDeckTelemetry('B')
        },
        transition: {
          active: false,
          fromDeck: 'A',
          toDeck: 'B',
          style: 'equal-power',
          progress: 0,
          durationSec: 0,
          bpmDeltaPct: null,
          tempoMatched: false,
          keyCompatibilityLabel: null
        }
      },
      startDeckScratch,
      scratchDeck,
      endDeckScratch,
      seekDeck
    })

    const { container } = await mount(React.createElement(DualDeckView))

    const platterA = container.querySelector('[data-testid="vinyl-platter-A"]') as HTMLElement
    const platterB = container.querySelector('[data-testid="vinyl-platter-B"]') as HTMLElement
    const playBtnA = container.querySelector('button[aria-label="Pause Deck A"]') as HTMLElement
    expect(platterA).not.toBeNull()
    expect(platterB).not.toBeNull()
    expect(playBtnA).not.toBeNull()

    // VinylPlatter appears before (above) the transport controls in DOM order
    expect(Boolean(platterA.compareDocumentPosition(playBtnA) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true)

    // Mock bounding rect for angular scratch math (200x200 centered at 100,100)
    vi.spyOn(platterA, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 200,
      bottom: 200,
      width: 200,
      height: 200,
      toJSON: () => ({})
    })

    // Drag clockwise from 12 o'clock (100, 10) to 3 o'clock (190, 100) -> +90 deg (+0.45s)
    await act(async () => {
      platterA.dispatchEvent(
        createPointerEvent('pointerdown', { pointerId: 1, button: 0, clientX: 100, clientY: 10 })
      )
    })
    expect(startDeckScratch).toHaveBeenCalledWith('A')
    expect(platterA.getAttribute('data-scratching')).toBe('true')

    await act(async () => {
      platterA.dispatchEvent(
        createPointerEvent('pointermove', { pointerId: 1, button: 0, clientX: 190, clientY: 100 })
      )
    })
    expect(scratchDeck).toHaveBeenCalled()
    expect(scratchDeck.mock.calls[0][0]).toBe('A')
    expect(scratchDeck.mock.calls[0][1]).toBeGreaterThan(0.4)

    await act(async () => {
      platterA.dispatchEvent(
        createPointerEvent('pointerup', { pointerId: 1, button: 0, clientX: 190, clientY: 100 })
      )
    })
    expect(endDeckScratch).toHaveBeenCalledWith('A')
    expect(platterA.getAttribute('data-scratching')).toBe('false')

    // Keyboard ArrowRight nudges playhead forward
    await act(async () => {
      platterA.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }))
    })
    expect(seekDeck).toHaveBeenCalledWith('A', 30.25)
  })

  it('enforces design-system tokens, contrast, and AnalyserNode mock safety across M2 files', () => {
    const m2Files = [
      'src/renderer/src/components/player/StackedDualWaveform.tsx',
      'src/renderer/src/components/player/RotaryKnob.tsx',
      'src/renderer/src/components/player/VinylPlatter.tsx',
      'src/renderer/src/components/player/DualDeckView.tsx',
      'src/renderer/src/components/player/AutoDjQueuePanel.tsx'
    ]

    const bannedHexPattern =
      /#(?:0B0D13|0F1219|0e1220|0d101d|0E1017|0C0E14|11131C|12151E|121520|080b14|0F121A|141824|11131B|090d16|090A0F|06070c)\b/i

    for (const relPath of m2Files) {
      const src = readRepoFile(relPath)
      expect(src, `${relPath} contains banned hardcoded surface hex`).not.toMatch(bannedHexPattern)
      expect(src, `${relPath} contains glass-panel`).not.toMatch(/\bglass-panel\b/)
      expect(src, `${relPath} contains glass-elevated`).not.toMatch(/\bglass-elevated\b/)
      expect(src, `${relPath} contains text-[9px]`).not.toMatch(/text-\[9px\]/)
      expect(src, `${relPath} contains text-slate-500`).not.toMatch(
        /(?:^|[\s"'`:])text-slate-500(?:$|[\s"'`])/
      )
      expect(src, `${relPath} contains text-slate-600`).not.toMatch(
        /(?:^|[\s"'`:])text-slate-600(?:$|[\s"'`])/
      )
      expect(src, `${relPath} must not call createChannelSplitter or getByteTimeDomainData`).not.toMatch(
        /createChannelSplitter|getByteTimeDomainData|getFloatTimeDomainData/
      )
    }
  })
})
