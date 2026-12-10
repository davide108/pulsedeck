import { useEffect } from 'react'
import type { HotCueIndex } from '@shared/types'
import { useLibraryStore } from '@/store/useLibraryStore'
import { usePartyStore } from '@/store/usePartyStore'
import { usePlayerStore } from '@/store/usePlayerStore'
import { getArtworkUrl } from '@/utils/format'

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  return target.isContentEditable
}

export function useMediaKeys(): void {
  const activeTrack = usePlayerStore((s) => s.activeTrack)
  const isPlaying = usePlayerStore((s) => s.isPlaying)

  // Electron globalShortcut IPC media commands
  useEffect(() => {
    const unsub = window.api.events.onMediaCommand((command) => {
      const store = usePlayerStore.getState()
      switch (command) {
        case 'play-pause':
          void store.togglePlayPause()
          break
        case 'next':
          void store.skipNext()
          break
        case 'previous':
          void store.previousTrack()
          break
        case 'stop':
          void store.stopPlayback()
          break
      }
    })
    return unsub
  }, [])

  // Browser / OS MediaSession metadata & transport handlers
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return

    const artUrl = getArtworkUrl(activeTrack?.artworkPath)
    try {
      if (activeTrack) {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: activeTrack.title,
          artist: activeTrack.artist,
          album: activeTrack.album,
          artwork: artUrl ? [{ src: artUrl }] : []
        })
      } else {
        navigator.mediaSession.metadata = null
      }
      navigator.mediaSession.playbackState = isPlaying
        ? 'playing'
        : activeTrack
          ? 'paused'
          : 'none'
    } catch {
      // Ignore MediaMetadata failures in environments without full mediaSession support
    }
  }, [activeTrack, isPlaying])

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return

    const safeSetHandler = (
      action: MediaSessionAction,
      handler: MediaSessionActionHandler | null
    ) => {
      try {
        navigator.mediaSession.setActionHandler(action, handler)
      } catch {
        // Unsupported MediaSessionAction in this runtime
      }
    }

    safeSetHandler('play', () => {
      const store = usePlayerStore.getState()
      if (!store.isPlaying) {
        void store.togglePlayPause()
      }
    })
    safeSetHandler('pause', () => {
      void usePlayerStore.getState().pausePlayback()
    })
    safeSetHandler('previoustrack', () => {
      void usePlayerStore.getState().previousTrack()
    })
    safeSetHandler('nexttrack', () => {
      void usePlayerStore.getState().skipNext()
    })
    safeSetHandler('stop', () => {
      void usePlayerStore.getState().stopPlayback()
    })
    safeSetHandler('seekto', (details) => {
      if (typeof details.seekTime === 'number') {
        usePlayerStore.getState().seek(details.seekTime)
      }
    })

    return () => {
      safeSetHandler('play', null)
      safeSetHandler('pause', null)
      safeSetHandler('previoustrack', null)
      safeSetHandler('nexttrack', null)
      safeSetHandler('stop', null)
      safeSetHandler('seekto', null)
    }
  }, [])

  // Keyboard shortcuts
  useEffect(() => {
    const focusLibrarySearch = () => {
      const player = usePlayerStore.getState()
      if (player.nowPlayingOpen) {
        player.setNowPlayingOpen(false)
      }
      const library = useLibraryStore.getState()
      if (
        library.activeView === 'settings' ||
        library.activeView === 'folders' ||
        library.activeView === 'autodj'
      ) {
        library.setView('tracks')
      } else if (library.activeView === 'albums' && library.selectedAlbum !== null) {
        library.setSelectedAlbum(null)
      }
      library.triggerFocusSearch()
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      const editable = isEditableElement(e.target)
      const player = usePlayerStore.getState()
      const library = useLibraryStore.getState()
      const party = usePartyStore.getState()

      const hasPartyModal =
        (party.recapModalOpen && party.activeRecap !== null) ||
        party.setupModalOpen ||
        party.enlargedQrOpen

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        if (library.editingTrack || hasPartyModal) return
        e.preventDefault()
        library.toggleCommandPalette()
        return
      }

      if (library.commandPaletteOpen) {
        return
      }

      if (e.key === 'Escape') {
        if (editable && e.target instanceof HTMLElement) {
          e.target.blur()
          return
        }
        // Let active Party modals handle Escape without closing underlying views
        if (hasPartyModal) {
          return
        }
        if (library.editingTrack) {
          e.preventDefault()
          library.closeTrackInfo()
          return
        }
        if (player.nowPlayingOpen) {
          e.preventDefault()
          player.setNowPlayingOpen(false)
        }
        return
      }

      if (editable) return

      // Block global shortcuts while a modal dialog is open
      if (library.editingTrack || hasPartyModal) return

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        focusLibrarySearch()
        return
      }

      if ((e.ctrlKey || e.metaKey) && e.key === ',') {
        e.preventDefault()
        player.setNowPlayingOpen(false)
        library.setView('settings')
        return
      }

      if (e.ctrlKey || e.metaKey || e.altKey) return

      const inTrackTable =
        e.target instanceof HTMLElement && Boolean(e.target.closest('[data-track-table]'))
      if (
        inTrackTable &&
        (e.code === 'ArrowUp' || e.code === 'ArrowDown' || e.code === 'Space')
      ) {
        return
      }

      const activeDeck = player.telemetry.decks[player.telemetry.activeDeckId]
      const duration = activeDeck.duration || player.activeTrack?.duration || 0
      const stepSec = Math.max(1, player.audioSettings.seekStepSec || 5)
      const seekDelta = e.shiftKey ? stepSec * 3 : stepSec

      switch (e.code) {
        case 'Space': {
          e.preventDefault()
          void player.togglePlayPause()
          break
        }
        case 'ArrowLeft': {
          e.preventDefault()
          if (duration > 0) {
            player.seek(Math.max(0, activeDeck.currentTime - seekDelta))
          }
          break
        }
        case 'ArrowRight': {
          e.preventDefault()
          if (duration > 0) {
            player.seek(Math.min(duration, activeDeck.currentTime + seekDelta))
          }
          break
        }
        case 'ArrowUp': {
          e.preventDefault()
          player.setVolume(Math.min(1, player.volume + 0.05))
          break
        }
        case 'ArrowDown': {
          e.preventDefault()
          player.setVolume(Math.max(0, player.volume - 0.05))
          break
        }
        case 'Digit1':
        case 'Digit2':
        case 'Digit3':
        case 'Digit4': {
          const slot = (Number(e.code.slice(5)) - 1) as HotCueIndex
          if (activeDeck.track) {
            e.preventDefault()
            if (e.shiftKey) {
              void player.clearDeckHotCue(player.telemetry.activeDeckId, slot)
            } else {
              void player.jumpDeckHotCue(player.telemetry.activeDeckId, slot)
            }
          }
          break
        }
        default: {
          const lower = e.key.toLowerCase()
          if (lower === 'm') {
            e.preventDefault()
            player.toggleMute()
          } else if (lower === 's') {
            e.preventDefault()
            player.toggleShuffle()
          } else if (lower === 'r') {
            e.preventDefault()
            player.cycleRepeatMode()
          } else if (lower === 'd') {
            e.preventDefault()
            player.toggleAutoDj()
          } else if (lower === 'l') {
            e.preventDefault()
            if (player.nowPlayingOpen && player.nowPlayingTab === 'lyrics') {
              player.setNowPlayingOpen(false)
            } else {
              player.setNowPlayingOpen(true, 'lyrics')
            }
          } else if (lower === 'i') {
            e.preventDefault()
            if (player.activeTrack) {
              useLibraryStore.getState().openTrackInfo(player.activeTrack)
            }
          } else if (lower === 'h') {
            if (player.activeTrack) {
              e.preventDefault()
              void useLibraryStore.getState().toggleTrackLike(player.activeTrack.id)
            }
          } else if (lower === 'f') {
            e.preventDefault()
            focusLibrarySearch()
          }
          break
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])
}
