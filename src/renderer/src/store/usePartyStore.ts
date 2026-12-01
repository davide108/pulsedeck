import { create } from 'zustand'
import { useLibraryStore } from '@/store/useLibraryStore'
import { usePlayerStore } from '@/store/usePlayerStore'
import {
  DEFAULT_PARTY_SETTINGS,
  type PartyClearScope,
  type PartyGuestRequest,
  type PartyModerationAction,
  type PartyNowPlayingSnapshot,
  type PartyPlaybackSnapshot,
  type PartyQueueTrackSnapshot,
  type PartySessionState,
  type PartySettings,
  type PartyToolStatus
} from '@shared/types'

interface PartyState {
  session: PartySessionState | null
  isStarting: boolean
  setupModalOpen: boolean
  pendingStartAfterSetup: boolean
  enlargedQrOpen: boolean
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

    set({ session: nextState })

    if (nextState.active) {
      usePlayerStore.getState().reorderPartyQueueByVotes(nextState.votesByTrackId)
    }

    processQueuedRequests(nextState.requests)
  }

  return {
    session: null,
    isStarting: false,
    setupModalOpen: false,
    pendingStartAfterSetup: false,
    enlargedQrOpen: false,
    errorMessage: null,

    init: () => {
      let disposed = false
      let lastSyncedTrackId: number | null = null
      let lastSyncedIsPlaying = false
      let lastSyncedQueueSig = ''
      let lastSyncedTimeSec = 0
      let lastSyncedAtMs = 0

      const pushPlaybackSnapshot = (force = false) => {
        if (disposed || !get().session?.active) return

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

      const unsubParty = window.api.events.onPartyState((nextState) => {
        if (disposed) return
        const wasActive = get().session?.active ?? false
        applySessionState(nextState)
        if (nextState.active && !wasActive) {
          pushPlaybackSnapshot(true)
        }
      })

      const unsubPlayer = usePlayerStore.subscribe(() => {
        pushPlaybackSnapshot(false)
      })

      return () => {
        disposed = true
        unsubParty()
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
        set({ pendingStartAfterSetup: false, enlargedQrOpen: false })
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
