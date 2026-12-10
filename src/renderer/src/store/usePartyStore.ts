import { create } from 'zustand'
import { useLibraryStore } from '@/store/useLibraryStore'
import { usePlayerStore } from '@/store/usePlayerStore'
import { buildLiveRecapFromSession } from '@/utils/partyStats'
import {
  DEFAULT_PARTY_SETTINGS,
  type PartyClearScope,
  type PartyGuestRequest,
  type PartyModerationAction,
  type PartyNowPlayingSnapshot,
  type PartyPlaybackSnapshot,
  type PartyQueueTrackSnapshot,
  type PartySessionRecap,
  type PartySessionState,
  type PartySettings,
  type PartyToolStatus
} from '@shared/types'

interface PartyState {
  session: PartySessionState | null
  sessionStartedAt: number | null
  isStarting: boolean
  setupModalOpen: boolean
  pendingStartAfterSetup: boolean
  enlargedQrOpen: boolean
  tvModeOpen: boolean
  recapModalOpen: boolean
  activeRecap: PartySessionRecap | null
  errorMessage: string | null

  init: () => () => void
  requestStartParty: () => Promise<void>
  startPartyNow: () => Promise<void>
  stopParty: () => Promise<void>
  chooseLocalOnlyAndMaybeStart: () => Promise<void>
  dismissSetupAndContinueStart: () => Promise<void>
  openSetupModal: (pendingStart?: boolean) => void
  closeSetupModal: () => void
  setEnlargedQrOpen: (open: boolean) => void
  setTvModeOpen: (open: boolean) => void
  openRecapModal: () => void
  openExportRecap: () => void
  dismissRecap: () => void
  updatePartySettings: (patch: Partial<PartySettings>) => Promise<void>
  regeneratePin: () => Promise<void>
  checkTools: () => Promise<PartyToolStatus | null>
  moderateRequest: (requestId: string, action: PartyModerationAction) => Promise<void>
  clearRequests: (scope: PartyClearScope) => Promise<void>
  cleanDownloads: () => Promise<void>
  clearError: () => void
}

const consumedRequestIds = new Set<string>()
let enqueueSerialChain: Promise<void> = Promise.resolve()

function buildPlaybackSnapshot(
  playerState: ReturnType<typeof usePlayerStore.getState>
): PartyPlaybackSnapshot {
  const { activeTrack, isPlaying, telemetry, autoDjQueue } = playerState
  const activeDeck = telemetry.decks[telemetry.activeDeckId]
  const currentTrack = activeTrack ?? activeDeck.track
  const isSameDeckTrack = Boolean(
    activeDeck.track && currentTrack && activeDeck.track.id === currentTrack.id
  )
  const currentTime = isSameDeckTrack ? activeDeck.currentTime : 0
  const duration =
    isSameDeckTrack && activeDeck.duration > 0
      ? activeDeck.duration
      : (currentTrack?.duration ?? 0)

  const nowPlaying: PartyNowPlayingSnapshot | null = currentTrack
    ? {
        trackId: currentTrack.id,
        title: currentTrack.title,
        artist: currentTrack.artist,
        album: currentTrack.album,
        artworkPath: currentTrack.artworkPath,
        duration,
        currentTime,
        isPlaying,
        bpm: currentTrack.bpm,
        camelotKey: currentTrack.camelotKey,
        updatedAtMs: Date.now()
      }
    : null

  const upNext: PartyQueueTrackSnapshot[] = autoDjQueue.map((item) => ({
    trackId: item.track.id,
    title: item.track.title,
    artist: item.track.artist,
    album: item.track.album,
    artworkPath: item.track.artworkPath,
    duration: item.track.duration,
    bpm: item.track.bpm,
    camelotKey: item.track.camelotKey,
    locked: item.locked
  }))

  return { nowPlaying, upNext }
}

function getQueueSignature(playerState: ReturnType<typeof usePlayerStore.getState>): string {
  return playerState.autoDjQueue
    .map((item) => `${item.track.id}:${item.locked ? 1 : 0}`)
    .join(',')
}

export const usePartyStore = create<PartyState>((set, get) => {
  const processQueuedRequests = (requests: PartyGuestRequest[]) => {
    const pendingToEnqueue = requests.filter(
      (req) =>
        (req.status === 'approved' || req.status === 'queued') &&
        req.trackId != null &&
        !req.enqueuedInRenderer &&
        !consumedRequestIds.has(req.id)
    )

    if (pendingToEnqueue.length === 0) return

    for (const req of pendingToEnqueue) {
      consumedRequestIds.add(req.id)
    }

    enqueueSerialChain = enqueueSerialChain.then(async () => {
      for (const req of pendingToEnqueue) {
        if (req.trackId == null) continue
        try {
          const allTracks = useLibraryStore.getState().allTracks
          const track =
            allTracks.find((t) => t.id === req.trackId) ??
            (await window.api.tracks.getById(req.trackId))

          if (!track || track.isMissing) {
            consumedRequestIds.delete(req.id)
            continue
          }

          const player = usePlayerStore.getState()
          if (!player.activeTrack) {
            await player.playTrack(track)
          } else {
            player.addTrackToAutoDjQueue(track)
          }

          const currentSession = get().session
          if (currentSession?.active) {
            usePlayerStore
              .getState()
              .reorderPartyQueueByVotes(currentSession.votesByTrackId)
          }

          await window.api.party.moderateRequest(req.id, 'mark-enqueued')
        } catch {
          consumedRequestIds.delete(req.id)
        }
      }
    })
  }

  let lastHandledRecapSessionId: string | null = null

  const applySessionState = (nextState: PartySessionState) => {
    // Prune consumed IDs once main process confirms enqueuedInRenderer or removes the request
    const activeQueuedIds = new Set(
      nextState.requests
        .filter(
          (req) =>
            (req.status === 'approved' || req.status === 'queued') && !req.enqueuedInRenderer
        )
        .map((req) => req.id)
    )
    for (const id of consumedRequestIds) {
      if (!activeQueuedIds.has(id)) {
        consumedRequestIds.delete(id)
      }
    }

    const prevActive = Boolean(get().session?.active)

    if (nextState.active) {
      const nextStartedAt = !prevActive ? Date.now() : (get().sessionStartedAt ?? Date.now())
      const isNewSession = !prevActive && nextState.active
      const nextRecapModalOpen = isNewSession ? false : get().recapModalOpen
      const nextActiveRecap = nextRecapModalOpen
        ? buildLiveRecapFromSession(nextState, nextStartedAt)
        : (nextState.lastRecap ?? null)

      set({
        session: nextState,
        sessionStartedAt: nextStartedAt,
        recapModalOpen: nextRecapModalOpen,
        activeRecap: nextActiveRecap
      })
    } else if (
      nextState.lastRecap &&
      nextState.lastRecap.sessionId !== lastHandledRecapSessionId
    ) {
      lastHandledRecapSessionId = nextState.lastRecap.sessionId
      set({
        session: nextState,
        sessionStartedAt: null,
        activeRecap: nextState.lastRecap,
        recapModalOpen: true,
        tvModeOpen: false
      })
    } else {
      set((state) => ({
        session: nextState,
        sessionStartedAt: null,
        activeRecap: nextState.lastRecap ?? state.activeRecap,
        tvModeOpen: false
      }))
    }

    if (nextState.active) {
      usePlayerStore.getState().reorderPartyQueueByVotes(nextState.votesByTrackId)
    }

    processQueuedRequests(nextState.requests)
  }

  return {
    session: null,
    sessionStartedAt: null,
    isStarting: false,
    setupModalOpen: false,
    pendingStartAfterSetup: false,
    enlargedQrOpen: false,
    tvModeOpen: false,
    recapModalOpen: false,
    activeRecap: null,
    errorMessage: null,

    init: () => {
      let disposed = false
      let lastSyncedTrackId: number | null = null
      let lastSyncedIsPlaying = false
      let lastSyncedQueueSig = ''
      let lastSyncedTimeSec = 0
      let lastSyncedAtMs = 0

      const pushPlaybackSnapshot = (force = false) => {
        if (disposed || (!get().session?.active && !get().tvModeOpen)) return

        const playerState = usePlayerStore.getState()
        const activeDeck = playerState.telemetry.decks[playerState.telemetry.activeDeckId]
        const currentTrack = playerState.activeTrack ?? activeDeck.track
        const trackId = currentTrack?.id ?? null
        const isPlaying = playerState.isPlaying
        const queueSig = getQueueSignature(playerState)
        const currentTime =
          activeDeck.track && trackId !== null && activeDeck.track.id === trackId
            ? activeDeck.currentTime
            : 0
        const now = Date.now()

        const structuralChanged =
          trackId !== lastSyncedTrackId ||
          isPlaying !== lastSyncedIsPlaying ||
          queueSig !== lastSyncedQueueSig

        const expectedElapsedSec = lastSyncedIsPlaying ? (now - lastSyncedAtMs) / 1000 : 0
        const seekDeltaSec = Math.abs(currentTime - lastSyncedTimeSec - expectedElapsedSec)
        const seekJump =
          trackId === lastSyncedTrackId &&
          seekDeltaSec > 2 &&
          now - lastSyncedAtMs > 150

        const periodicHeartbeat = isPlaying && now - lastSyncedAtMs >= 4000

        if (!force && !structuralChanged && !seekJump && !periodicHeartbeat) {
          return
        }

        lastSyncedTrackId = trackId
        lastSyncedIsPlaying = isPlaying
        lastSyncedQueueSig = queueSig
        lastSyncedTimeSec = currentTime
        lastSyncedAtMs = now

        window.api.party.syncPlayback(buildPlaybackSnapshot(playerState))
      }

      void window.api.party
        .getState()
        .then((initialState) => {
          if (disposed) return
          applySessionState(initialState)
          if (initialState.active) {
            pushPlaybackSnapshot(true)
          }
        })
        .catch((err) => {
          if (!disposed) {
            set({
              errorMessage:
                err instanceof Error ? err.message : 'Failed to load Party Mode state.'
            })
          }
        })

      void window.api.party
        .isTvWindowOpen()
        .then((open) => {
          if (!disposed) {
            set({ tvModeOpen: open })
            if (open) {
              pushPlaybackSnapshot(true)
            }
          }
        })
        .catch(() => {})

      const unsubParty = window.api.events.onPartyState((nextState) => {
        if (disposed) return
        const wasActive = get().session?.active ?? false
        applySessionState(nextState)
        if (nextState.active && !wasActive) {
          pushPlaybackSnapshot(true)
        }
      })

      const unsubTvState = window.api.events.onPartyTvState((open) => {
        if (disposed) return
        set({ tvModeOpen: open })
        if (open) {
          pushPlaybackSnapshot(true)
        }
      })

      const unsubTvCommand = window.api.events.onPartyTvCommand((cmd) => {
        if (disposed) return
        const player = usePlayerStore.getState()
        if (cmd.type === 'toggle-play-pause') {
          void player.togglePlayPause()
        } else if (cmd.type === 'mix-next') {
          if (player.autoDjConfig.enabled) {
            void player.triggerManualCrossfade()
          } else {
            void player.skipNext()
          }
        } else if (cmd.type === 'seek' && Number.isFinite(cmd.timeSec)) {
          player.seek(Math.max(0, cmd.timeSec))
        }
      })

      const tvSpectrumBuf = new Uint8Array(1024)
      const SPECTRUM_OUT_BARS = 56
      const tvSpectrumOut = new Array<number>(SPECTRUM_OUT_BARS).fill(0)
      const tvSpectrumTimer = setInterval(() => {
        if (disposed || !get().tvModeOpen) return
        const player = usePlayerStore.getState()
        if (!player.isPlaying) return
        const raw = player.getFrequencyData(tvSpectrumBuf)
        const usableBins = Math.min(raw.length, 620)
        for (let i = 0; i < SPECTRUM_OUT_BARS; i++) {
          const t0 = Math.pow(i / SPECTRUM_OUT_BARS, 1.55)
          const t1 = Math.pow((i + 1) / SPECTRUM_OUT_BARS, 1.55)
          const start = Math.max(1, Math.floor(t0 * usableBins))
          const end = Math.max(start + 1, Math.floor(t1 * usableBins))
          let maxVal = 0
          for (let b = start; b < end && b < raw.length; b++) {
            if (raw[b] > maxVal) maxVal = raw[b]
          }
          tvSpectrumOut[i] = maxVal
        }
        window.api.party.sendTvSpectrum(tvSpectrumOut)
      }, 45)

      const unsubPlayer = usePlayerStore.subscribe(() => {
        pushPlaybackSnapshot(false)
      })

      return () => {
        disposed = true
        clearInterval(tvSpectrumTimer)
        unsubParty()
        unsubTvState()
        unsubTvCommand()
        unsubPlayer()
      }
    },

    requestStartParty: async () => {
      set({ isStarting: true, errorMessage: null })
      try {
        let currentSession = get().session
        if (!currentSession) {
          currentSession = await window.api.party.getState()
          applySessionState(currentSession)
        }

        const tools = await window.api.party.checkTools()
        set((state) => ({
          session: state.session ? { ...state.session, tools } : state.session
        }))

        const settings = currentSession?.settings ?? DEFAULT_PARTY_SETTINGS
        if (
          !settings.hasSeenDependencyPrompt &&
          settings.allowMissingDownloads &&
          !tools.spotdl.available &&
          !tools.ytDlp.available
        ) {
          set({
            isStarting: false,
            setupModalOpen: true,
            pendingStartAfterSetup: true
          })
          return
        }

        if (!settings.hasSeenDependencyPrompt) {
          const updated = await window.api.party.updateSettings({
            hasSeenDependencyPrompt: true
          })
          applySessionState(updated)
        }

        await get().startPartyNow()
      } catch (err) {
        set({
          isStarting: false,
          errorMessage:
            err instanceof Error ? err.message : 'Unable to start Party Mode.'
        })
      }
    },

    startPartyNow: async () => {
      set({ isStarting: true, errorMessage: null })
      try {
        const nextState = await window.api.party.start()
        applySessionState(nextState)
        set({
          isStarting: false,
          setupModalOpen: false,
          pendingStartAfterSetup: false
        })
        if (nextState.active) {
          window.api.party.syncPlayback(buildPlaybackSnapshot(usePlayerStore.getState()))
        }
      } catch (err) {
        set({
          isStarting: false,
          errorMessage:
            err instanceof Error ? err.message : 'Unable to start Party Mode server.'
        })
      }
    },

    stopParty: async () => {
      set({ errorMessage: null })
      try {
        const nextState = await window.api.party.stop()
        applySessionState(nextState)
        set({ pendingStartAfterSetup: false, enlargedQrOpen: false, tvModeOpen: false })
      } catch (err) {
        set({
          errorMessage:
            err instanceof Error ? err.message : 'Unable to stop Party Mode server.'
        })
      }
    },

    chooseLocalOnlyAndMaybeStart: async () => {
      const shouldStart = get().pendingStartAfterSetup
      set({ errorMessage: null })
      try {
        const updated = await window.api.party.updateSettings({
          allowMissingDownloads: false,
          hasSeenDependencyPrompt: true
        })
        applySessionState(updated)
        set({ setupModalOpen: false, pendingStartAfterSetup: false })
        if (shouldStart) {
          await get().startPartyNow()
        }
      } catch (err) {
        set({
          errorMessage:
            err instanceof Error ? err.message : 'Failed to update Party Mode settings.'
        })
      }
    },

    dismissSetupAndContinueStart: async () => {
      const shouldStart = get().pendingStartAfterSetup
      set({ errorMessage: null })
      try {
        const updated = await window.api.party.updateSettings({
          hasSeenDependencyPrompt: true
        })
        applySessionState(updated)
        set({ setupModalOpen: false, pendingStartAfterSetup: false })
        if (shouldStart) {
          await get().startPartyNow()
        }
      } catch (err) {
        set({
          errorMessage:
            err instanceof Error ? err.message : 'Failed to update Party Mode settings.'
        })
      }
    },

    openSetupModal: (pendingStart = false) => {
      set({
        setupModalOpen: true,
        pendingStartAfterSetup: pendingStart
      })
      void get().checkTools()
    },

    closeSetupModal: () => {
      set({
        setupModalOpen: false,
        pendingStartAfterSetup: false
      })
    },

    setEnlargedQrOpen: (open) => {
      set({ enlargedQrOpen: open })
    },

    setTvModeOpen: (open) => {
      if (open) {
        void window.api.party
          .openTvWindow()
          .then((opened) => {
            set({ tvModeOpen: Boolean(opened) })
          })
          .catch(() => {})
      } else {
        set({ tvModeOpen: false })
        void window.api.party.closeTvWindow().catch(() => {})
      }
    },

    openRecapModal: () => {
      const recap = get().activeRecap ?? get().session?.lastRecap ?? null
      if (!recap) return
      lastHandledRecapSessionId = recap.sessionId
      set({ activeRecap: recap, recapModalOpen: true })
    },

    openExportRecap: () => {
      const { session, sessionStartedAt, activeRecap } = get()
      if (session?.active) {
        const liveRecap = buildLiveRecapFromSession(session, sessionStartedAt)
        set({ activeRecap: liveRecap, recapModalOpen: true })
        return
      }
      const fallback = activeRecap ?? session?.lastRecap ?? null
      if (!fallback) return
      lastHandledRecapSessionId = fallback.sessionId
      set({ activeRecap: fallback, recapModalOpen: true })
    },

    dismissRecap: () => {
      const current = get().activeRecap ?? get().session?.lastRecap ?? null
      if (current) {
        lastHandledRecapSessionId = current.sessionId
      }
      set({ recapModalOpen: false })
    },

    updatePartySettings: async (patch) => {
      set({ errorMessage: null })
      try {
        const nextState = await window.api.party.updateSettings(patch)
        applySessionState(nextState)
      } catch (err) {
        set({
          errorMessage:
            err instanceof Error ? err.message : 'Failed to save Party Mode settings.'
        })
      }
    },

    regeneratePin: async () => {
      set({ errorMessage: null })
      try {
        const nextState = await window.api.party.regeneratePin()
        applySessionState(nextState)
      } catch (err) {
        set({
          errorMessage:
            err instanceof Error ? err.message : 'Failed to regenerate Party PIN.'
        })
      }
    },

    checkTools: async () => {
      try {
        const tools = await window.api.party.checkTools()
        set((state) => ({
          session: state.session ? { ...state.session, tools } : state.session
        }))
        return tools
      } catch (err) {
        set({
          errorMessage:
            err instanceof Error ? err.message : 'Failed to check external download tools.'
        })
        return null
      }
    },

    moderateRequest: async (requestId, action) => {
      set({ errorMessage: null })
      try {
        const nextState = await window.api.party.moderateRequest(requestId, action)
        applySessionState(nextState)
      } catch (err) {
        set({
          errorMessage:
            err instanceof Error ? err.message : 'Failed to update guest request.'
        })
      }
    },

    clearRequests: async (scope) => {
      set({ errorMessage: null })
      try {
        const nextState = await window.api.party.clearRequests(scope)
        applySessionState(nextState)
      } catch (err) {
        set({
          errorMessage:
            err instanceof Error ? err.message : 'Failed to clear guest requests.'
        })
      }
    },

    cleanDownloads: async () => {
      set({ errorMessage: null })
      try {
        const nextState = await window.api.party.cleanDownloads()
        applySessionState(nextState)
      } catch (err) {
        set({
          errorMessage:
            err instanceof Error ? err.message : 'Failed to clean downloaded party files.'
        })
      }
    },

    clearError: () => {
      set({ errorMessage: null })
    }
  }
})
