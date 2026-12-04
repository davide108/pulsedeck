import { Suspense, lazy, useEffect, useState } from 'react'
import { AlertCircle, Info, X } from 'lucide-react'
import type { DjPanelTab } from '@/components/player/AutoDjQueuePanel'
import { Sidebar } from '@/components/layout/Sidebar'
import { TitleBar } from '@/components/layout/TitleBar'
import { FilterBar } from '@/components/library/FilterBar'
import { TrackTable } from '@/components/library/TrackTable'
import { PlayerBar } from '@/components/player/PlayerBar'
import { useDynamicTheme } from '@/hooks/useDynamicTheme'
import { useMediaKeys } from '@/hooks/useMediaKeys'
import { useLibraryStore } from '@/store/useLibraryStore'
import { usePartyStore } from '@/store/usePartyStore'
import { usePlayerStore } from '@/store/usePlayerStore'

const MiniPlayer = lazy(() =>
  import('@/components/layout/MiniPlayer').then((m) => ({ default: m.MiniPlayer }))
)
const AlbumGrid = lazy(() =>
  import('@/components/library/AlbumGrid').then((m) => ({ default: m.AlbumGrid }))
)
const ArtistView = lazy(() =>
  import('@/components/library/ArtistView').then((m) => ({ default: m.ArtistView }))
)
const FolderManager = lazy(() =>
  import('@/components/library/FolderManager').then((m) => ({ default: m.FolderManager }))
)
const PlaylistView = lazy(() =>
  import('@/components/library/PlaylistView').then((m) => ({ default: m.PlaylistView }))
)
const TrackInfoModal = lazy(() =>
  import('@/components/library/TrackInfoModal').then((m) => ({ default: m.TrackInfoModal }))
)
const AutoDjQueuePanel = lazy(() =>
  import('@/components/player/AutoDjQueuePanel').then((m) => ({ default: m.AutoDjQueuePanel }))
)
const DualDeckView = lazy(() =>
  import('@/components/player/DualDeckView').then((m) => ({ default: m.DualDeckView }))
)
const NowPlayingOverlay = lazy(() =>
  import('@/components/player/NowPlayingOverlay').then((m) => ({ default: m.NowPlayingOverlay }))
)
const SettingsView = lazy(() =>
  import('@/components/settings/SettingsView').then((m) => ({ default: m.SettingsView }))
)
const PartySetupModal = lazy(() =>
  import('@/components/party/PartySetupModal').then((m) => ({ default: m.PartySetupModal }))
)
const EnlargedQrModal = lazy(() =>
  import('@/components/party/PartyModePanel').then((m) => ({ default: m.EnlargedQrModal }))
)
const PartyTvOverlay = lazy(() =>
  import('@/components/party/PartyTvOverlay').then((m) => ({ default: m.PartyTvOverlay }))
)
const PartyRecapModal = lazy(() =>
  import('@/components/party/PartyRecapModal').then((m) => ({ default: m.PartyRecapModal }))
)

export function App() {
  const isPartyTvWindow =
    typeof window !== 'undefined' && window.location.hash === '#party-tv'

  if (isPartyTvWindow) {
    return (
      <Suspense fallback={<div className="h-screen w-screen bg-obsidian" />}>
        <PartyTvOverlay />
      </Suspense>
    )
  }

  return <MainApp />
}

function MainApp() {
  const activeView = useLibraryStore((s) => s.activeView)
  const allTracks = useLibraryStore((s) => s.allTracks)
  const playlists = useLibraryStore((s) => s.playlists)
  const isInitialized = useLibraryStore((s) => s.isInitialized)
  const hasEditingTrack = useLibraryStore((s) => s.editingTrack !== null)
  const libraryError = useLibraryStore((s) => s.errorMessage)
  const clearLibraryError = useLibraryStore((s) => s.clearError)
  const initLibrary = useLibraryStore((s) => s.init)

  const isMiniPlayer = usePlayerStore((s) => s.isMiniPlayer)
  const nowPlayingOpen = usePlayerStore((s) => s.nowPlayingOpen)
  const toasts = usePlayerStore((s) => s.toasts)
  const dismissToast = usePlayerStore((s) => s.dismissToast)
  const initPlayer = usePlayerStore((s) => s.init)
  const syncLibraryTracks = usePlayerStore((s) => s.syncLibraryTracks)
  const initParty = usePartyStore((s) => s.init)
  const setupModalOpen = usePartyStore((s) => s.setupModalOpen)
  const enlargedQrOpen = usePartyStore((s) => s.enlargedQrOpen)
  const recapModalOpen = usePartyStore((s) => s.recapModalOpen)
  const hasActiveRecap = usePartyStore((s) => s.activeRecap !== null)
  const partyError = usePartyStore((s) => s.errorMessage)
  const clearPartyError = usePartyStore((s) => s.clearError)
  const [djPanelTab, setDjPanelTab] = useState<DjPanelTab>('queue')

  useDynamicTheme()
  useMediaKeys()

  useEffect(() => {
    let cleanupLibrary: (() => void) | undefined
    let cleanupPlayer: (() => void) | undefined
    const cleanupParty = initParty()
    let cancelled = false

    void initPlayer().then((fn) => {
      if (cancelled) fn()
      else cleanupPlayer = fn
    })

    void initLibrary().then((fn) => {
      if (cancelled) fn()
      else cleanupLibrary = fn
    })

    return () => {
      cancelled = true
      cleanupParty()
      cleanupLibrary?.()
      cleanupPlayer?.()
    }
  }, [initLibrary, initParty, initPlayer])

  useEffect(() => {
    if (!isInitialized) return
    syncLibraryTracks(allTracks)
  }, [isInitialized, allTracks, playlists, syncLibraryTracks])

  if (isMiniPlayer) {
    return (
      <Suspense fallback={null}>
        <MiniPlayer />
      </Suspense>
    )
  }

  const renderMainView = () => {
    switch (activeView) {
      case 'albums':
        return <AlbumGrid />
      case 'artists':
        return <ArtistView />
      case 'folders':
        return <FolderManager />
      case 'playlist':
      case 'smart':
        return <PlaylistView />
      case 'autodj':
        return (
          <div className="flex h-full flex-col overflow-hidden lg:flex-row">
            <div className="min-w-0 flex-1 overflow-y-auto border-b border-white/[0.07] p-5 lg:border-r lg:border-b-0">
              <DualDeckView onOpenPartyTab={() => setDjPanelTab('party')} />
            </div>
            <div className="h-[45%] w-full shrink-0 overflow-hidden bg-surface/35 lg:h-full lg:w-[420px] xl:w-[440px]">
              <AutoDjQueuePanel
                showDeckControls
                activeTab={djPanelTab}
                onTabChange={setDjPanelTab}
              />
            </div>
          </div>
        )
      case 'settings':
        return <SettingsView />
      case 'tracks':
      default:
        return (
          <div className="flex h-full flex-col overflow-hidden">
            <FilterBar />
            <TrackTable />
          </div>
        )
    }
  }

  return (
    <div className="accent-ambient-bg flex h-screen w-screen flex-col overflow-hidden bg-obsidian text-slate-100">
      <TitleBar />

      <div className="flex flex-1 overflow-hidden">
        <Sidebar />

        <main className="relative flex flex-1 flex-col overflow-hidden bg-obsidian/45">
          <Suspense fallback={<div className="flex-1 bg-obsidian" />}>
            {renderMainView()}
          </Suspense>
        </main>
      </div>

      <PlayerBar />
      {nowPlayingOpen && (
        <Suspense fallback={null}>
          <NowPlayingOverlay />
        </Suspense>
      )}
      {hasEditingTrack && (
        <Suspense fallback={null}>
          <TrackInfoModal />
        </Suspense>
      )}
      {setupModalOpen && (
        <Suspense fallback={null}>
          <PartySetupModal />
        </Suspense>
      )}
      {enlargedQrOpen && (
        <Suspense fallback={null}>
          <EnlargedQrModal />
        </Suspense>
      )}
      {recapModalOpen && hasActiveRecap && (
        <Suspense fallback={null}>
          <PartyRecapModal />
        </Suspense>
      )}

      {/* Non-blocking Toasts */}
      {(toasts.length > 0 || libraryError || partyError) && (
        <div className="pointer-events-none fixed right-4 bottom-24 z-50 flex w-80 flex-col gap-2">
          {partyError && (
            <div className="pointer-events-auto flex items-start gap-2.5 rounded-xl glass-elevated border border-rose-500/40 p-3 text-xs shadow-2xl">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-white">Party Mode Notice</p>
                <p className="mt-0.5 text-slate-300">{partyError}</p>
              </div>
              <button
                type="button"
                onClick={clearPartyError}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          {libraryError && (
            <div className="pointer-events-auto flex items-start gap-2.5 rounded-xl glass-elevated border border-rose-500/40 p-3 text-xs shadow-2xl">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-white">Library Notice</p>
                <p className="mt-0.5 text-slate-300">{libraryError}</p>
              </div>
              <button
                type="button"
                onClick={clearLibraryError}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {toasts.map((toast) => {
            const isClickable = toast.action === 'open-settings'
            const handleToastActivate = () => {
              if (toast.action === 'open-settings') {
                usePlayerStore.getState().setNowPlayingOpen(false)
                useLibraryStore.getState().setView('settings')
                dismissToast(toast.id)
              }
            }

            return (
              <div
                key={toast.id}
                role={isClickable ? 'button' : undefined}
                tabIndex={isClickable ? 0 : undefined}
                onClick={isClickable ? handleToastActivate : undefined}
                onKeyDown={
                  isClickable
                    ? (e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          handleToastActivate()
                        }
                      }
                    : undefined
                }
                className={`pointer-events-auto flex items-start gap-2.5 rounded-xl glass-elevated p-3 text-xs shadow-2xl transition-colors ${
                  toast.type === 'error' ? 'border-rose-500/40' : 'border-accent/40'
                } ${isClickable ? 'cursor-pointer hover:border-accent/70 hover:bg-white/[0.08]' : ''}`}
              >
                {toast.type === 'error' ? (
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                ) : (
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-accentGlow" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-white">{toast.title}</p>
                  <p className="mt-0.5 text-slate-300">{toast.message}</p>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    dismissToast(toast.id)
                  }}
                  aria-label="Dismiss notification"
                  className="text-slate-400 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

export default App
