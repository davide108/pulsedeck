import { afterEach, describe, expect, it, vi } from 'vitest'
import { DualDeckEngine } from '@/audio/DualDeckEngine'
import { TransitionScheduler } from '@/audio/TransitionScheduler'
import { usePlayerStore } from '@/store/usePlayerStore'
import {
  DEFAULT_APP_SETTINGS,
  DEFAULT_AUTO_DJ_CONFIG,
  type TrackRecord
} from '@shared/types'

function makeRendererTrack(
  id: number,
  overrides: Partial<TrackRecord> = {}
): TrackRecord {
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
    genre: 'Electronic',
    year: 2024,
    trackNumber: id,
    duration: 210,
    artworkPath: null,
    bpm: 124 + id,
    bpmSource: 'analyzed',
    musicalKey: 'Am',
    camelotKey: '8A',
    keySource: 'analyzed',
    replaygainDb: -3.2,
    energy: 0.72,
    waveformPeaks: [0.2, 0.5, 0.8, 0.4],
    introCueSec: 8,
    outroCueSec: 185,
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

describe('liked songs player & scheduler state sync', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('DualDeckEngine.updateLoadedTrack updates isLiked and likedAt while preserving waveformPeaks', () => {
    const peaks = [0.25, 0.65, 0.9, 0.4]
    const initialTrack = makeRendererTrack(7, {
      waveformPeaks: peaks,
      isLiked: false,
      likedAt: null
    })

    const engine = new DualDeckEngine()
    ;(engine as unknown as { decks: Record<'A' | 'B', { track: TrackRecord | null }> }).decks = {
      A: { track: initialTrack },
      B: { track: null }
    }

    engine.updateLoadedTrack({
      ...initialTrack,
      isLiked: true,
      likedAt: 12345,
      waveformPeaks: null
    })

    const activeAfterLike = engine.getActiveTrack()
    expect(activeAfterLike?.isLiked).toBe(true)
    expect(activeAfterLike?.likedAt).toBe(12345)
    expect(activeAfterLike?.waveformPeaks).toBe(peaks)

    engine.updateLoadedTrack({
      ...initialTrack,
      isLiked: false,
      likedAt: null,
      waveformPeaks: null
    })

    const activeAfterUnlike = engine.getActiveTrack()
    expect(activeAfterUnlike?.isLiked).toBe(false)
    expect(activeAfterUnlike?.likedAt).toBeNull()
    expect(activeAfterUnlike?.waveformPeaks).toBe(peaks)
  })

  it('TransitionScheduler.setCandidates syncs like state, preserves waveformPeaks, and avoids unnecessary queue regeneration', () => {
    const peaks = [0.15, 0.45, 0.9, 0.35]
    const track1 = makeRendererTrack(1, { waveformPeaks: peaks, isLiked: false, likedAt: null })
    const track2 = makeRendererTrack(2, { waveformPeaks: null, isLiked: true, likedAt: 1000 })
    const track3 = makeRendererTrack(3, { waveformPeaks: null, isLiked: false, likedAt: null })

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
            duration: 210,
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
      enabled: true,
      scope: { type: 'library' }
    })

    try {
      const emittedActive: Array<TrackRecord | null> = []
      scheduler.onActiveTrackChange((t) => emittedActive.push(t))

      scheduler.syncManualActiveTrack(track1)
      scheduler.setCandidates([
        { ...track1, waveformPeaks: null },
        track2,
        track3
      ])
      const initialQueueOrder = scheduler.getQueue().map((item) => item.track.id)
      expect(initialQueueOrder).toEqual([2, 3])

      let queueEmits = 0
      scheduler.onQueueChange(() => {
        queueEmits++
      })
      // Reset after initial synchronous subscription callback
      queueEmits = 0

      // Like track1 using a list-query copy (waveformPeaks: null): queue stays intact & active peaks preserved
      scheduler.setCandidates([
        { ...track1, waveformPeaks: null, isLiked: true, likedAt: 5000 },
        track2,
        track3
      ])

      const activeAfterLike = scheduler.getActiveTrack()
      expect(activeAfterLike?.isLiked).toBe(true)
      expect(activeAfterLike?.likedAt).toBe(5000)
      expect(activeAfterLike?.waveformPeaks).toBe(peaks)
      expect(scheduler.getQueue().map((item) => item.track.id)).toEqual(initialQueueOrder)
      expect(queueEmits).toBe(0)

      // Switch to Liked Auto-Mix scope: toggling like on track3 updates Auto-Mix candidates & queue
      scheduler.setConfig({ scope: { type: 'liked' } })
      expect(scheduler.getQueue().map((item) => item.track.id)).toEqual([2])

      scheduler.setCandidates([
        { ...track1, waveformPeaks: null, isLiked: true, likedAt: 5000 },
        track2,
        { ...track3, isLiked: true, likedAt: 6000 }
      ])
      expect(scheduler.getQueue().map((item) => item.track.id).sort()).toEqual([2, 3])
      expect(emittedActive[emittedActive.length - 1]?.isLiked).toBe(true)
    } finally {
      scheduler.dispose()
    }
  })

  it('usePlayerStore keeps activeTrack.isLiked in sync across like/unlike and telemetry refreshes without dropping waveformPeaks', async () => {
    const originalPeaks = [0.1, 0.6, 0.9, 0.3]
    const initialTrack = makeRendererTrack(10, {
      waveformPeaks: originalPeaks,
      isLiked: false,
      likedAt: null
    })

    let deckTrack: TrackRecord | null = { ...initialTrack }
    let telemetrySnap = {
      activeDeckId: 'A' as const,
      crossfader: 0,
      decks: {
        A: {
          deckId: 'A' as const,
          track: deckTrack,
          status: 'playing' as const,
          currentTime: 12,
          duration: 210,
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
    }

    vi.stubGlobal('document', { hidden: false })
    vi.stubGlobal(
      'requestAnimationFrame',
      (cb: FrameRequestCallback) => setTimeout(() => cb(0), 16) as unknown as number
    )
    vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id))
    vi.stubGlobal('window', {
      api: {
        settings: {
          getAll: async () => DEFAULT_APP_SETTINGS
        },
        window: {
          isMaximized: async () => false
        },
        tracks: {
          getById: async () => ({ ...initialTrack, waveformPeaks: [...originalPeaks] })
        },
        events: {
          onWindowStateChanged: () => () => {},
          onUpdateState: () => () => {}
        },
        updater: {
          getState: async () => null
        }
      }
    })

    // Spy on DualDeckEngine prototype so the instantiated engine simulates loaded Deck A telemetry
    vi.spyOn(DualDeckEngine.prototype, 'getTelemetry').mockImplementation(() => telemetrySnap)
    const updateLoadedSpy = vi
      .spyOn(DualDeckEngine.prototype, 'updateLoadedTrack')
      .mockImplementation((updated: TrackRecord) => {
        if (deckTrack && deckTrack.id === updated.id) {
          deckTrack = {
            ...updated,
            waveformPeaks:
              updated.waveformPeaks !== null ? updated.waveformPeaks : deckTrack.waveformPeaks
          }
          telemetrySnap = {
            ...telemetrySnap,
            decks: {
              ...telemetrySnap.decks,
              A: {
                ...telemetrySnap.decks.A,
                track: deckTrack
              }
            }
          }
        }
      })

    const cleanup = await usePlayerStore.getState().init()
    try {
      usePlayerStore.setState({
        activeTrack: initialTrack,
        libraryTracks: [{ ...initialTrack, waveformPeaks: null }],
        telemetry: telemetrySnap
      })

      // 1. Like the track (freshly parsed peaks array): engine & telemetry stay updated
      const likedFromIpc = makeRendererTrack(10, {
        isLiked: true,
        likedAt: 9000,
        waveformPeaks: [...originalPeaks]
      })
      usePlayerStore.getState().refreshActiveTrack(likedFromIpc)

      expect(updateLoadedSpy).toHaveBeenCalled()
      expect(deckTrack?.isLiked).toBe(true)
      expect(usePlayerStore.getState().activeTrack?.isLiked).toBe(true)
      expect(usePlayerStore.getState().activeTrack?.waveformPeaks).toBe(originalPeaks)

      // 2. Subsequent library list sync with waveformPeaks: null must NOT clear peaks or lose like state
      usePlayerStore.getState().syncLibraryTracks([
        makeRendererTrack(10, { isLiked: true, likedAt: 9000, waveformPeaks: null })
      ])
      expect(usePlayerStore.getState().activeTrack?.isLiked).toBe(true)
      expect(usePlayerStore.getState().activeTrack?.waveformPeaks).toBe(originalPeaks)

      // 3. Unlike the track: engine & activeTrack switch cleanly back to unliked with peaks preserved
      const unlikedFromIpc = makeRendererTrack(10, {
        isLiked: false,
        likedAt: null,
        waveformPeaks: [...originalPeaks]
      })
      usePlayerStore.getState().refreshActiveTrack(unlikedFromIpc)

      expect(deckTrack?.isLiked).toBe(false)
      expect(usePlayerStore.getState().activeTrack?.isLiked).toBe(false)
      expect(usePlayerStore.getState().telemetry.decks.A.track?.isLiked).toBe(false)
      expect(usePlayerStore.getState().activeTrack?.waveformPeaks).toBe(originalPeaks)
    } finally {
      cleanup()
    }
  })
})
