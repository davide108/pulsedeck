import { afterEach, describe, expect, it, vi } from 'vitest'
import { DualDeckEngine } from '@/audio/DualDeckEngine'
import { TransitionScheduler } from '@/audio/TransitionScheduler'
import { useLibraryStore } from '@/store/useLibraryStore'
import {
  computeAlignedBeatgridOffset,
  computeNudgedBeatgridOffset,
  usePlayerStore
} from '@/store/usePlayerStore'
import {
  DEFAULT_APP_SETTINGS,
  DEFAULT_AUTO_DJ_CONFIG,
  DEFAULT_HOT_CUE_COLORS,
  type TrackHotCue,
  type TrackRecord
} from '@shared/types'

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
    genre: 'House',
    year: 2025,
    trackNumber: id,
    duration: 240,
    artworkPath: null,
    bpm: 120,
    bpmSource: 'analyzed',
    musicalKey: 'Am',
    camelotKey: '8A',
    keySource: 'analyzed',
    replaygainDb: 0,
    energy: 0.75,
    waveformPeaks: [0.2, 0.6, 0.9, 0.4],
    introCueSec: 8,
    outroCueSec: 210,
    hotCues: [],
    beatgridOffsetSec: null,
    analysisStatus: 'done',
    isMissing: false,
    playCount: 0,
    lastPlayedAt: null,
    addedAt: 1_700_000_000_000,
    metadataEditedAt: null,
    isLiked: false,
    likedAt: null,
    ...overrides
  }
}

interface MockAudioParam {
  value: number
  setValueAtTime: ReturnType<typeof vi.fn>
  setTargetAtTime: ReturnType<typeof vi.fn>
  cancelScheduledValues: ReturnType<typeof vi.fn>
  cancelAndHoldAtTime: ReturnType<typeof vi.fn>
  linearRampToValueAtTime: ReturnType<typeof vi.fn>
  setValueCurveAtTime: ReturnType<typeof vi.fn>
}

function createMockAudioParam(initial = 0): MockAudioParam {
  const param: MockAudioParam = {
    value: initial,
    setValueAtTime: vi.fn((val: number) => {
      param.value = val
    }),
    setTargetAtTime: vi.fn((val: number) => {
      param.value = val
    }),
    cancelScheduledValues: vi.fn(),
    cancelAndHoldAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn((val: number) => {
      param.value = val
    }),
    setValueCurveAtTime: vi.fn()
  }
  return param
}

function createMockAudioEnvironment() {
  const createdGains: Array<{ gain: MockAudioParam; connections: unknown[]; disconnect: ReturnType<typeof vi.fn> }> = []
  const cueStream = { id: 'mock-cue-stream' } as unknown as MediaStream

  const fakeAudioEl = {
    muted: false,
    volume: 1,
    paused: true,
    sinkId: '',
    srcObject: null as MediaStream | null,
    setSinkId: vi.fn(async (id: string) => {
      if (id === 'missing-cue') {
        const err = new Error('Device not found')
        err.name = 'NotFoundError'
        throw err
      }
      if (id === 'denied-cue') {
        const err = new Error('Permission denied')
        err.name = 'NotAllowedError'
        throw err
      }
      fakeAudioEl.sinkId = id
    }),
    play: vi.fn(async () => {
      fakeAudioEl.paused = false
    }),
    pause: vi.fn(() => {
      fakeAudioEl.paused = true
    })
  }

  const ctxSetSinkId = vi.fn(async (id: string) => {
    if (id === 'missing-main') {
      const err = new Error('Main output disconnected')
      err.name = 'NotFoundError'
      throw err
    }
    if (id === 'denied-main') {
      const err = new Error('Permission denied')
      err.name = 'NotAllowedError'
      throw err
    }
    fakeCtxInstance.sinkId = id
  })

  const fakeCtxInstance = {
    currentTime: 0,
    state: 'running' as AudioContextState,
    sinkId: '',
    destination: { kind: 'destination' },
    setSinkId: ctxSetSinkId,
    resume: vi.fn(async () => {
      fakeCtxInstance.state = 'running'
    }),
    suspend: vi.fn(async () => {
      fakeCtxInstance.state = 'suspended'
    }),
    close: vi.fn(async () => {}),
    createGain: vi.fn(() => {
      const node = {
        gain: createMockAudioParam(1),
        connections: [] as unknown[],
        connect: vi.fn(function (this: { connections: unknown[] }, dest: unknown) {
          this.connections.push(dest)
          return dest
        }),
        disconnect: vi.fn()
      }
      createdGains.push(node)
      return node
    }),
    createBiquadFilter: vi.fn(() => ({
      type: 'allpass',
      frequency: createMockAudioParam(1000),
      Q: createMockAudioParam(0.707),
      gain: createMockAudioParam(0),
      connect: vi.fn(),
      disconnect: vi.fn()
    })),
    createDynamicsCompressor: vi.fn(() => ({
      threshold: createMockAudioParam(-1),
      knee: createMockAudioParam(6),
      ratio: createMockAudioParam(12),
      attack: createMockAudioParam(0.003),
      release: createMockAudioParam(0.1),
      connect: vi.fn(),
      disconnect: vi.fn()
    })),
    createAnalyser: vi.fn(() => ({
      fftSize: 2048,
      frequencyBinCount: 1024,
      smoothingTimeConstant: 0.8,
      connect: vi.fn(),
      disconnect: vi.fn(),
      getByteFrequencyData: vi.fn()
    })),
    createMediaStreamDestination: vi.fn(() => ({
      stream: cueStream,
      disconnect: vi.fn()
    }))
  }

  class MockAudioContext {
    constructor() {
      return fakeCtxInstance as unknown as MockAudioContext
    }
    setSinkId(id: string): Promise<void> {
      return ctxSetSinkId(id)
    }
  }

  class MockHTMLMediaElement {
    setSinkId(id: string): Promise<void> {
      return fakeAudioEl.setSinkId(id)
    }
  }

  vi.stubGlobal('AudioContext', MockAudioContext)
  vi.stubGlobal('HTMLMediaElement', MockHTMLMediaElement)
  vi.stubGlobal('document', {
    hidden: false,
    createElement: vi.fn((tag: string) => {
      if (tag === 'audio') return fakeAudioEl
      return {}
    })
  })

  return { fakeCtxInstance, fakeAudioEl, ctxSetSinkId, cueStream, createdGains }
}

describe('beatgrid alignment & nudge math', () => {
  it('aligns beatgrid phase to currentTime % beatSec', () => {
    // 120 BPM => 0.5s per beat; 12.15s % 0.5s = 0.15s
    expect(computeAlignedBeatgridOffset(12.15, 120)).toBeCloseTo(0.15, 4)
    // Exact beat boundary resolves to 0
    expect(computeAlignedBeatgridOffset(10.0, 120)).toBe(0)
    // 128 BPM => 0.46875s per beat; 1.0s % 0.46875s = 0.0625s
    expect(computeAlignedBeatgridOffset(1.0, 128)).toBeCloseTo(0.0625, 4)
    // Missing BPM falls back to 0.5s beat
    expect(computeAlignedBeatgridOffset(3.22, null)).toBeCloseTo(0.22, 4)
  })

  it('nudges beatgrid offset forward/backward and wraps cleanly within [0, beatSec)', () => {
    // 120 BPM => 0.5s per beat
    expect(computeNudgedBeatgridOffset(null, 0.01, 120)).toBeCloseTo(0.01, 4)
    expect(computeNudgedBeatgridOffset(0.05, -0.02, 120)).toBeCloseTo(0.03, 4)
    // Negative wrap around 0 => 0.49s
    expect(computeNudgedBeatgridOffset(0, -0.01, 120)).toBeCloseTo(0.49, 4)
    // Positive wrap past 0.5s => 0.02s
    expect(computeNudgedBeatgridOffset(0.49, 0.03, 120)).toBeCloseTo(0.02, 4)
    // Without BPM, applies signed delta directly
    expect(computeNudgedBeatgridOffset(0.1, -0.15, null)).toBeCloseTo(-0.05, 4)
  })
})

describe('DualDeckEngine output device routing & PFL', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('switches main output via AudioContext.setSinkId and falls back to default on NotFoundError', async () => {
    const { ctxSetSinkId, fakeCtxInstance } = createMockAudioEnvironment()
    const engine = new DualDeckEngine()
    try {
      // Boot audio graph via a lightweight control call
      engine.setDeckFilter('A', 0)

      const ok = await engine.setOutputDevice('speakers-usb')
      expect(ok).toBe(true)
      expect(ctxSetSinkId).toHaveBeenCalledWith('speakers-usb')
      expect(engine.getOutputDeviceId()).toBe('speakers-usb')
      expect(fakeCtxInstance.sinkId).toBe('speakers-usb')

      // Non-NotFoundError (e.g. NotAllowedError) rolls back to previous valid device ID
      const deniedOk = await engine.setOutputDevice('denied-main')
      expect(deniedOk).toBe(false)
      expect(engine.getOutputDeviceId()).toBe('speakers-usb')
      expect(fakeCtxInstance.sinkId).toBe('speakers-usb')

      // Disconnected device reverts gracefully to '' (System Default)
      const missingOk = await engine.setOutputDevice('missing-main')
      expect(missingOk).toBe(false)
      expect(engine.getOutputDeviceId()).toBe('')
      expect(ctxSetSinkId).toHaveBeenLastCalledWith('')
      expect(fakeCtxInstance.sinkId).toBe('')
    } finally {
      engine.dispose()
    }
  })

  it('routes PFL through cue stream destination only when cue device is set AND PFL is active', async () => {
    const { fakeAudioEl, cueStream } = createMockAudioEnvironment()
    const engine = new DualDeckEngine()
    try {
      engine.setDeckFilter('A', 0) // boot audio graph
      engine.setManualCrossfader(0) // Deck A 100%, Deck B 0% on main mix

      // Enabling PFL with empty cueOutputDeviceId must NOT start an idle headphone stream
      engine.setDeckPfl('B', true)
      expect(engine.getTelemetry().decks.B.pflEnabled).toBe(true)
      expect(engine.getTelemetry().decks.A.pflEnabled).toBe(false)
      expect(fakeAudioEl.play).not.toHaveBeenCalled()
      expect(fakeAudioEl.srcObject).toBeNull()

      // Selecting a cue output device attaches the MediaStream, sets sinkId, and plays
      const ok = await engine.setCueOutputDevice('usb-headphones')
      expect(ok).toBe(true)
      expect(fakeAudioEl.srcObject).toBe(cueStream)
      expect(fakeAudioEl.setSinkId).toHaveBeenCalledWith('usb-headphones')
      expect(fakeAudioEl.play).toHaveBeenCalledTimes(1)
      expect(fakeAudioEl.paused).toBe(false)

      // Cue volume clamps within [0, 1]
      engine.setCueVolume(0.6)
      expect(engine.getCueVolume()).toBe(0.6)
      engine.setCueVolume(1.8)
      expect(engine.getCueVolume()).toBe(1)

      // Non-NotFoundError on cue switch rolls back to previous working cue device
      const deniedCueOk = await engine.setCueOutputDevice('denied-cue')
      expect(deniedCueOk).toBe(false)
      expect(engine.getCueOutputDeviceId()).toBe('usb-headphones')
      expect(fakeAudioEl.sinkId).toBe('usb-headphones')

      // Turning off PFL on all decks pauses and detaches the headphone stream
      engine.setDeckPfl('B', false)
      await Promise.resolve()
      expect(engine.getTelemetry().decks.B.pflEnabled).toBe(false)
      expect(fakeAudioEl.pause).toHaveBeenCalled()
      expect(fakeAudioEl.srcObject).toBeNull()

      // Disconnected cue device reverts cueOutputDeviceId to '' cleanly
      engine.setDeckPfl('A', true)
      const badCueOk = await engine.setCueOutputDevice('missing-cue')
      expect(badCueOk).toBe(false)
      expect(engine.getCueOutputDeviceId()).toBe('')
      expect(fakeAudioEl.srcObject).toBeNull()
    } finally {
      engine.dispose()
    }
  })
})

describe('TransitionScheduler hotCues & beatgridOffsetSec sync', () => {
  it('propagates hotCues and beatgridOffsetSec changes without regenerating the queue', () => {
    const track1 = makeTrack(1, { hotCues: [], beatgridOffsetSec: null })
    const track2 = makeTrack(2, { waveformPeaks: null, hotCues: [], beatgridOffsetSec: null })

    const fakeEngine = {
      onTrackEnded: () => () => {},
      onError: () => () => {},
      getActiveDeckId: () => 'A' as const,
      getActiveTrack: () => track1,
      getTelemetry: () => ({
        activeDeckId: 'A' as const,
        crossfader: 0,
        decks: {
          A: {
            deckId: 'A' as const,
            track: track1,
            status: 'paused' as const,
            currentTime: 0,
            duration: 240,
            playbackRate: 1,
            crossfadeGain: 1,
            normalizationGain: 1,
            channelGain: 1,
            eq: { low: 0, mid: 0, high: 0 },
            eqKill: { low: false, mid: false, high: false },
            filterValue: 0,
            cuePointSec: 0,
            loopEnabled: false,
            loopBeats: 8 as const,
            loopStartSec: null,
            loopEndSec: null,
            pflEnabled: false
          },
          B: {
            deckId: 'B' as const,
            track: null,
            status: 'idle' as const,
            currentTime: 0,
            duration: 0,
            playbackRate: 1,
            crossfadeGain: 0,
            normalizationGain: 1,
            channelGain: 1,
            eq: { low: 0, mid: 0, high: 0 },
            eqKill: { low: false, mid: false, high: false },
            filterValue: 0,
            cuePointSec: 0,
            loopEnabled: false,
            loopBeats: 8 as const,
            loopStartSec: null,
            loopEndSec: null,
            pflEnabled: false
          }
        },
        transition: {
          active: false,
          style: 'equal-power' as const,
          progress: 0,
          durationSec: 0,
          fromDeck: 'A' as const,
          toDeck: 'B' as const,
          bpmDeltaPct: null,
          tempoMatched: false,
          keyCompatibilityLabel: null
        }
      })
    } as unknown as DualDeckEngine

    const scheduler = new TransitionScheduler(fakeEngine, {
      ...DEFAULT_AUTO_DJ_CONFIG,
      enabled: true
    })

    try {
      const emittedActive: Array<TrackRecord | null> = []
      scheduler.onActiveTrackChange((t) => emittedActive.push(t))
      scheduler.syncManualActiveTrack(track1)
      scheduler.setCandidates([{ ...track1, waveformPeaks: null }, track2])

      let queueEmits = 0
      scheduler.onQueueChange(() => {
        queueEmits++
      })
      queueEmits = 0

      const newCue: TrackHotCue = {
        slot: 0,
        timeSec: 32.5,
        label: 'Drop',
        color: DEFAULT_HOT_CUE_COLORS[0]
      }
      scheduler.setCandidates([
        { ...track1, waveformPeaks: null, hotCues: [newCue], beatgridOffsetSec: 0.125 },
        track2
      ])

      expect(scheduler.getActiveTrack()?.hotCues).toEqual([newCue])
      expect(scheduler.getActiveTrack()?.beatgridOffsetSec).toBe(0.125)
      expect(scheduler.getActiveTrack()?.waveformPeaks).toEqual(track1.waveformPeaks)
      expect(emittedActive[emittedActive.length - 1]?.hotCues).toEqual([newCue])
      expect(queueEmits).toBe(0)
    } finally {
      scheduler.dispose()
    }
  })
})

describe('usePlayerStore hot cues, beatgrids, output devices & PFL', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('sets, jumps, clears hot cues and nudges/aligns beatgrid offset while syncing engine and library store', async () => {
    const { fakeCtxInstance } = createMockAudioEnvironment()
    const baseTrack = makeTrack(42, { bpm: 120, hotCues: [], beatgridOffsetSec: null })
    let loadedTrack: TrackRecord = { ...baseTrack }
    let deckCurrentTime = 45.125
    let deckPflA = false
    let deckPflB = false

    const setHotCueIpc = vi.fn(async (_trackId: number, cue: TrackHotCue) => {
      const nextCues = [...loadedTrack.hotCues.filter((c) => c.slot !== cue.slot), cue].sort(
        (a, b) => a.slot - b.slot
      )
      loadedTrack = { ...loadedTrack, hotCues: nextCues }
      return { ...loadedTrack }
    })
    const clearHotCueIpc = vi.fn(async (_trackId: number, slot: number) => {
      loadedTrack = {
        ...loadedTrack,
        hotCues: loadedTrack.hotCues.filter((c) => c.slot !== slot)
      }
      return { ...loadedTrack }
    })
    const setBeatgridOffsetIpc = vi.fn(async (_trackId: number, offsetSec: number | null) => {
      loadedTrack = { ...loadedTrack, beatgridOffsetSec: offsetSec }
      return { ...loadedTrack }
    })
    const settingsSetIpc = vi.fn(async () => DEFAULT_APP_SETTINGS)

    vi.stubGlobal(
      'requestAnimationFrame',
      (cb: FrameRequestCallback) => setTimeout(() => cb(0), 16) as unknown as number
    )
    vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id))
    vi.stubGlobal('navigator', {
      mediaDevices: {
        enumerateDevices: vi.fn(async () => [
          { kind: 'audioinput', deviceId: 'mic-1', label: 'Built-in Mic', groupId: 'g0' },
          { kind: 'audiooutput', deviceId: 'default', label: 'Default', groupId: 'g1' },
          { kind: 'audiooutput', deviceId: 'speakers-1', label: 'Main Speakers', groupId: 'g1' },
          { kind: 'audiooutput', deviceId: 'usb-hp', label: 'USB DJ Headphones', groupId: 'g2' },
          { kind: 'audiooutput', deviceId: 'usb-hp', label: 'USB DJ Headphones', groupId: 'g2' },
          { kind: 'audiooutput', deviceId: 'aux-out', label: '', groupId: 'g3' }
        ]),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn()
      }
    })
    vi.stubGlobal('window', {
      api: {
        settings: {
          getAll: async () => ({
            ...DEFAULT_APP_SETTINGS,
            audio: {
              ...DEFAULT_APP_SETTINGS.audio,
              outputDeviceId: 'speakers-1',
              cueOutputDeviceId: '',
              cueVolume: 0.72
            }
          }),
          set: settingsSetIpc
        },
        window: { isMaximized: async () => false },
        tracks: {
          getById: async () => loadedTrack,
          setHotCue: setHotCueIpc,
          clearHotCue: clearHotCueIpc,
          setBeatgridOffset: setBeatgridOffsetIpc
        },
        events: {
          onWindowStateChanged: () => () => {},
          onUpdateState: () => () => {}
        },
        updater: { getState: async () => null }
      }
    })

    const seekDeckSpy = vi
      .spyOn(DualDeckEngine.prototype, 'seekDeck')
      .mockImplementation((_deckId, timeSec) => {
        deckCurrentTime = timeSec
      })
    vi.spyOn(DualDeckEngine.prototype, 'setDeckPfl').mockImplementation((deckId, enabled) => {
      if (deckId === 'A') deckPflA = enabled
      else deckPflB = enabled
    })
    vi.spyOn(DualDeckEngine.prototype, 'updateLoadedTrack').mockImplementation((updated) => {
      if (loadedTrack.id === updated.id) {
        loadedTrack = {
          ...updated,
          waveformPeaks:
            updated.waveformPeaks !== null ? updated.waveformPeaks : loadedTrack.waveformPeaks
        }
      }
    })
    vi.spyOn(DualDeckEngine.prototype, 'getTelemetry').mockImplementation(() => ({
      activeDeckId: 'A',
      crossfader: 0,
      decks: {
        A: {
          deckId: 'A',
          track: loadedTrack,
          status: 'paused',
          currentTime: deckCurrentTime,
          duration: 240,
          playbackRate: 1,
          crossfadeGain: 1,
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
          pflEnabled: deckPflA
        },
        B: {
          deckId: 'B',
          track: null,
          status: 'idle',
          currentTime: 0,
          duration: 0,
          playbackRate: 1,
          crossfadeGain: 0,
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
          pflEnabled: deckPflB
        }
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
    }))

    const cleanup = await usePlayerStore.getState().init()
    try {
      useLibraryStore.setState({
        tracks: [{ ...baseTrack, waveformPeaks: null }],
        allTracks: [{ ...baseTrack, waveformPeaks: null }]
      })
      usePlayerStore.setState({
        activeTrack: baseTrack,
        libraryTracks: [{ ...baseTrack, waveformPeaks: null }]
      })

      // Persisted audio settings applied during init
      expect(usePlayerStore.getState().audioSettings.outputDeviceId).toBe('speakers-1')
      expect(usePlayerStore.getState().audioSettings.cueVolume).toBe(0.72)

      // Enumerate audio outputs (filters audiooutput, excludes default, deduplicates, fallback label)
      const outputs = await usePlayerStore.getState().refreshAudioOutputs()
      expect(outputs).toEqual([
        { deviceId: 'speakers-1', label: 'Main Speakers', groupId: 'g1' },
        { deviceId: 'usb-hp', label: 'USB DJ Headphones', groupId: 'g2' },
        { deviceId: 'aux-out', label: 'Audio Output 3', groupId: 'g3' }
      ])
      expect(usePlayerStore.getState().isSinkIdSupported).toBe(true)

      // 1. jumpDeckHotCue on empty slot 1 sets it at current time with DEFAULT_HOT_CUE_COLORS[1]
      await usePlayerStore.getState().jumpDeckHotCue('A', 1)
      expect(setHotCueIpc).toHaveBeenCalledWith(42, {
        slot: 1,
        timeSec: 45.125,
        label: null,
        color: DEFAULT_HOT_CUE_COLORS[1]
      })
      expect(usePlayerStore.getState().telemetry.decks.A.track?.hotCues).toHaveLength(1)
      expect(useLibraryStore.getState().allTracks[0].hotCues).toHaveLength(1)

      // 2. Move playhead and jumpDeckHotCue on populated slot 1 seeks back to 45.125
      deckCurrentTime = 110
      await usePlayerStore.getState().jumpDeckHotCue('A', 1)
      expect(seekDeckSpy).toHaveBeenCalledWith('A', 45.125)
      expect(deckCurrentTime).toBe(45.125)

      // 3. clearDeckHotCue removes slot 1 cleanly
      await usePlayerStore.getState().clearDeckHotCue('A', 1)
      expect(clearHotCueIpc).toHaveBeenCalledWith(42, 1)
      expect(usePlayerStore.getState().telemetry.decks.A.track?.hotCues).toEqual([])
      expect(useLibraryStore.getState().allTracks[0].hotCues).toEqual([])

      // 4. setBeatgridToCurrentTime aligns phase (45.125 % 0.5 = 0.125)
      await usePlayerStore.getState().setBeatgridToCurrentTime('A')
      expect(setBeatgridOffsetIpc).toHaveBeenLastCalledWith(42, 0.125)
      expect(usePlayerStore.getState().telemetry.decks.A.track?.beatgridOffsetSec).toBe(0.125)

      // 5. nudgeDeckBeatgrid shifts +0.025 -> 0.15
      await usePlayerStore.getState().nudgeDeckBeatgrid('A', 0.025)
      expect(setBeatgridOffsetIpc).toHaveBeenLastCalledWith(42, 0.15)
      expect(usePlayerStore.getState().telemetry.decks.A.track?.beatgridOffsetSec).toBe(0.15)

      // 6. PFL enabled without cue device sets single-device preview notice
      usePlayerStore.getState().setDeckPfl('A', true)
      expect(usePlayerStore.getState().telemetry.decks.A.pflEnabled).toBe(true)
      expect(usePlayerStore.getState().pflNotice).toMatch(/Single-device preview/i)

      // 7. Selecting a cue output device persists audio settings and clears notice
      const cueOk = await usePlayerStore.getState().setCueOutputDevice('usb-hp')
      expect(cueOk).toBe(true)
      expect(usePlayerStore.getState().audioSettings.cueOutputDeviceId).toBe('usb-hp')
      expect(usePlayerStore.getState().pflNotice).toBeNull()
      expect(settingsSetIpc).toHaveBeenCalledWith(
        'audio',
        expect.objectContaining({ cueOutputDeviceId: 'usb-hp' })
      )

      // Suppress unused warning on mock ctx check
      expect(fakeCtxInstance.state).toBe('running')
    } finally {
      cleanup()
    }
  })

  it('skips redundant telemetry commits and syncManualActiveTrack calls during crossfader drags', async () => {
    const { fakeCtxInstance } = createMockAudioEnvironment()
    const trackA = makeTrack(101, { title: 'Deck A Track' })
    const trackB = makeTrack(102, { title: 'Deck B Track' })

    vi.stubGlobal(
      'requestAnimationFrame',
      (cb: FrameRequestCallback) => setTimeout(() => cb(0), 16) as unknown as number
    )
    vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id))

    const apiMock = {
      settings: {
        getAll: vi.fn(async () => ({ ...DEFAULT_APP_SETTINGS })),
        set: vi.fn(async () => ({ ok: true }))
      },
      library: {
        getTrackWaveforms: vi.fn(async () => ({}))
      },
      events: {
        onWindowStateChanged: vi.fn(() => () => {}),
        onUpdateState: vi.fn(() => () => {})
      },
      window: {
        isMaximized: vi.fn(async () => false)
      },
      updater: {
        getState: vi.fn(async () => null)
      }
    }
    ;(globalThis as unknown as { window: Record<string, unknown> }).window = {
      api: apiMock
    }

    let crossfaderPos = 0
    let activeDeckId: 'A' | 'B' = 'A'

    const setManualCrossfaderSpy = vi
      .spyOn(DualDeckEngine.prototype, 'setManualCrossfader')
      .mockImplementation((pos: number) => {
        crossfaderPos = pos
        activeDeckId = pos >= 0.5 ? 'B' : 'A'
      })
    const syncManualActiveTrackSpy = vi
      .spyOn(TransitionScheduler.prototype, 'syncManualActiveTrack')
      .mockImplementation(() => {})
    vi.spyOn(DualDeckEngine.prototype, 'getTelemetry').mockImplementation(() => ({
      activeDeckId,
      crossfader: crossfaderPos,
      decks: {
        A: {
          deckId: 'A',
          track: trackA,
          status: 'playing',
          currentTime: 10,
          duration: 240,
          playbackRate: 1,
          crossfadeGain: Number(Math.cos(crossfaderPos * Math.PI * 0.5).toFixed(3)),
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
          pflEnabled: false
        },
        B: {
          deckId: 'B',
          track: trackB,
          status: 'playing',
          currentTime: 20,
          duration: 240,
          playbackRate: 1,
          crossfadeGain: Number(Math.sin(crossfaderPos * Math.PI * 0.5).toFixed(3)),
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
          pflEnabled: false
        }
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
    }))

    const cleanup = await usePlayerStore.getState().init()
    try {
      // Seed initial committed telemetry with Deck A active at crossfader = 0
      usePlayerStore.getState().setCrossfader(0, { commit: true })
      syncManualActiveTrackSpy.mockClear()
      setManualCrossfaderSpy.mockClear()

      const telemetryBeforeDrag = usePlayerStore.getState().telemetry

      // Dragging within Deck A's half (< 0.5) with commit: false updates engine without replacing Zustand telemetry
      usePlayerStore.getState().setCrossfader(0.15, { commit: false })
      usePlayerStore.getState().setCrossfader(0.32, { commit: false })
      usePlayerStore.getState().setCrossfader(0.45, { commit: false })

      expect(setManualCrossfaderSpy).toHaveBeenCalledTimes(3)
      expect(usePlayerStore.getState().telemetry).toBe(telemetryBeforeDrag)
      expect(syncManualActiveTrackSpy).not.toHaveBeenCalled()

      // Crossing midpoint (>= 0.5) flips activeDeckId to B -> commits telemetry & syncs active track once
      usePlayerStore.getState().setCrossfader(0.6, { commit: false })
      expect(usePlayerStore.getState().telemetry.activeDeckId).toBe('B')
      expect(usePlayerStore.getState().telemetry.crossfader).toBe(0.6)
      expect(syncManualActiveTrackSpy).toHaveBeenCalledTimes(1)
      expect(syncManualActiveTrackSpy).toHaveBeenCalledWith(trackB)

      const telemetryAfterFlip = usePlayerStore.getState().telemetry

      // Continuing to drag on Deck B's side does not re-commit telemetry or re-call syncManualActiveTrack
      usePlayerStore.getState().setCrossfader(0.85, { commit: false })
      expect(usePlayerStore.getState().telemetry).toBe(telemetryAfterFlip)
      expect(syncManualActiveTrackSpy).toHaveBeenCalledTimes(1)

      // Final pointer-up commit syncs the resting position to Zustand
      usePlayerStore.getState().setCrossfader(0.85, { commit: true })
      expect(usePlayerStore.getState().telemetry.crossfader).toBe(0.85)
      expect(syncManualActiveTrackSpy).toHaveBeenCalledTimes(1)

      expect(fakeCtxInstance.state).toBe('running')
    } finally {
      cleanup()
    }
  })
})
