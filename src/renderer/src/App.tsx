import { Suspense, lazy, useEffect, useRef } from 'react'
import { AlertCircle, Info, X } from 'lucide-react'
import { MotionConfig, motion } from 'motion/react'
import { MiniPlayer } from '@/components/layout/MiniPlayer'
import { Sidebar } from '@/components/layout/Sidebar'
import { TitleBar } from '@/components/layout/TitleBar'
import { FilterBar } from '@/components/library/FilterBar'
import { OnlineSearchResults } from '@/components/library/OnlineSearchResults'
import { TrackTable } from '@/components/library/TrackTable'
import { PlayerBar } from '@/components/player/PlayerBar'
import { useDynamicTheme } from '@/hooks/useDynamicTheme'
import { useMediaKeys } from '@/hooks/useMediaKeys'
import { useDownloadStore } from '@/store/useDownloadStore'
import { useLibraryStore } from '@/store/useLibraryStore'
import { usePartyStore } from '@/store/usePartyStore'
import { usePlayerStore } from '@/store/usePlayerStore'

const AlbumGrid = lazy(() =>
  import('@/components/library/AlbumGrid').then((m) => ({ default: m.AlbumGrid }))
)
const ArtistView = lazy(() =>
  import('@/components/library/ArtistView').then((m) => ({ default: m.ArtistView }))
)
const CrateView = lazy(() =>
  import('@/components/crate/CrateView').then((m) => ({ default: m.CrateView }))
)
const ListenRightDrawer = lazy(() =>
  import('@/components/player/ListenRightDrawer').then((m) => ({ default: m.ListenRightDrawer }))
)
const PartyHubView = lazy(() =>
  import('@/components/party/PartyHubView').then((m) => ({ default: m.PartyHubView }))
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
const CommandPalette = lazy(() =>
  import('@/components/common/CommandPalette').then((m) => ({ default: m.CommandPalette }))
)

export function App() {
  const isPartyTvWindow =
    typeof window !== 'undefined' && window.location.hash === '#party-tv'
  const reducedEffects = usePlayerStore((s) => s.appearanceSettings.reducedEffects)

  if (isPartyTvWindow) {
    return (
      <MotionConfig reducedMotion={reducedEffects ? 'always' : 'user'}>
        <Suspense fallback={<div className="h-screen w-screen bg-surface0" />}>
          <PartyTvOverlay />
        </Suspense>
      </MotionConfig>
    )
  }

  return (
    <MotionConfig reducedMotion={reducedEffects ? 'always' : 'user'}>
      <MainApp />
    </MotionConfig>
  )
}

function MainApp() {
  const activeView = useLibraryStore((s) => s.activeView)
  const workspaceMode = useLibraryStore((s) => s.workspaceMode)
  const listenDrawerOpen = useLibraryStore((s) => s.listenDrawerOpen)
  const djPanelTab = useLibraryStore((s) => s.djPanelTab)
  const setDjPanelTab = useLibraryStore((s) => s.setDjPanelTab)
  const commandPaletteOpen = useLibraryStore((s) => s.commandPaletteOpen)
  const filterSearch = useLibraryStore((s) => s.filter.search ?? '')
  const tracksCount = useLibraryStore((s) => s.tracks.length)
  const allTracks = useLibraryStore((s) => s.allTracks)
  const playlists = useLibraryStore((s) => s.playlists)
  const isInitialized = useLibraryStore((s) => s.isInitialized)
  const hasEditingTrack = useLibraryStore((s) => s.editingTrack !== null)
  const libraryError = useLibraryStore((s) => s.errorMessage)
  const clearLibraryError = useLibraryStore((s) => s.clearError)
  const initLibrary = useLibraryStore((s) => s.init)
  const initDownloads = useDownloadStore((s) => s.init)

  const isMiniPlayer = usePlayerStore((s) => s.isMiniPlayer)
  const hasToggledMiniRef = useRef(false)
  const prevMiniRef = useRef(isMiniPlayer)
  if (prevMiniRef.current !== isMiniPlayer) {
    prevMiniRef.current = isMiniPlayer
    hasToggledMiniRef.current = true
  }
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

  useDynamicTheme()
  useMediaKeys()

  useEffect(() => {
    let cleanupLibrary: (() => void) | undefined
    let cleanupPlayer: (() => void) | undefined
    let cleanupDownloads: (() => void) | undefined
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

    void initDownloads().then((fn) => {
      if (cancelled) fn()
      else cleanupDownloads = fn
    })

    return () => {
      cancelled = true
      cleanupParty()
      cleanupLibrary?.()
      cleanupPlayer?.()
      cleanupDownloads?.()
    }
  }, [initDownloads, initLibrary, initParty, initPlayer])

  useEffect(() => {
    if (!isInitialized) return
    syncLibraryTracks(allTracks)
  }, [isInitialized, allTracks, playlists, syncLibraryTracks])

  if (isMiniPlayer) {
    return (
      <motion.div
        key="mini-shell"
        initial={{ opacity: 0, scale: 0.92, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
        className="h-screen w-screen overflow-hidden bg-surface0"
      >
        <MiniPlayer />
      </motion.div>
    )
  }

  const renderMainView = () => {
    switch (activeView) {
      case 'albums':
        return <AlbumGrid />
      case 'artists':
        return <ArtistView />
      case 'folders':
        return <CrateView />
      case 'playlist':
      case 'smart':
        return <PlaylistView />
      case 'autodj':
        if (workspaceMode === 'party') {
          return <PartyHubView />
        }
        return (
          <div className="flex h-full flex-col overflow-hidden lg:flex-row">
            <div className="min-w-0 flex-1 overflow-y-auto border-b border-white/[0.08] p-5 lg:border-r lg:border-b-0">
              <DualDeckView onOpenPartyTab={() => setDjPanelTab('party')} />
            </div>
            <div className="h-[45%] w-full shrink-0 overflow-hidden bg-surface1 lg:h-full lg:w-[420px] xl:w-[440px]">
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
            <OnlineSearchResults query={filterSearch} localMatchCount={tracksCount} />
            <TrackTable />
          </div>
        )
    }
  }

  const showListenChrome = workspaceMode === 'listen' && activeView !== 'settings'

  return (
    <motion.div
      key="full-shell"
      initial={hasToggledMiniRef.current ? { opacity: 0, scale: 0.975 } : false}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      className="accent-ambient-bg flex h-screen w-screen flex-col overflow-hidden bg-surface0 text-slate-100"
    >
      <TitleBar />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {showListenChrome && <Sidebar />}

        <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden bg-surface0">
          <Suspense fallback={<div className="flex-1 bg-surface0" />}>
            {renderMainView()}
          </Suspense>
        </main>

        {showListenChrome && listenDrawerOpen && (
          <Suspense fallback={null}>
            <ListenRightDrawer />
          </Suspense>
        )}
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
      {commandPaletteOpen && (
        <Suspense fallback={null}>
          <CommandPalette />
        </Suspense>
      )}

      {/* Non-blocking Toasts */}
      {(toasts.length > 0 || libraryError || partyError) && (
        <div className="pointer-events-none fixed right-4 bottom-24 z-50 flex w-80 flex-col gap-2">
          {partyError && (
            <div className="pointer-events-auto flex items-start gap-2.5 rounded-xl border border-rose-500/40 bg-surface2 p-3 text-xs shadow-2xl">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-white">Party Mode Notice</p>
                <p className="mt-0.5 text-slate-300">{partyError}</p>
              </div>
              <button
                type="button"
                onClick={clearPartyError}
                aria-label="Dismiss party notice"
                className="text-slate-400 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          {libraryError && (
            <div className="pointer-events-auto flex items-start gap-2.5 rounded-xl border border-rose-500/40 bg-surface2 p-3 text-xs shadow-2xl">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-white">Library Notice</p>
                <p className="mt-0.5 text-slate-300">{libraryError}</p>
              </div>
              <button
                type="button"
                onClick={clearLibraryError}
                aria-label="Dismiss library notice"
                className="text-slate-400 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {toasts.map((toast) => {
            const isClickable = toast.action === 'open-settings'
            const handleToastActivate = () => {
              if (toast.action === 'open-settings') {
                useLibraryStore.getState().openSettingsTab('updates')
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
                className={`pointer-events-auto flex items-start gap-2.5 rounded-xl border bg-surface2 p-3 text-xs shadow-2xl transition-colors ${
                  toast.type === 'error' ? 'border-rose-500/40' : 'border-white/[0.12]'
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
    </motion.div>
  )
}

export default App
