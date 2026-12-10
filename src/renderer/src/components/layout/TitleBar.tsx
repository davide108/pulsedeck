import type { KeyboardEvent } from 'react'
import {
  Activity,
  Copy,
  Disc3,
  Headphones,
  Layers,
  Loader2,
  Minus,
  PictureInPicture2,
  Search,
  Settings,
  Sliders,
  Square,
  Users,
  X
} from 'lucide-react'
import { motion } from 'motion/react'
import { useLibraryStore } from '@/store/useLibraryStore'
import { usePartyStore } from '@/store/usePartyStore'
import { usePlayerStore } from '@/store/usePlayerStore'
import type { WorkspaceMode } from '@shared/types'
import { getModKeyLabel, isMacPlatform } from '@/utils/format'

const WORKSPACE_MODES: Array<{
  id: WorkspaceMode
  label: string
  hint: string
}> = [
  { id: 'listen', label: 'Listen', hint: 'Browse tracks, albums, artists & playlists' },
  { id: 'crate', label: 'Crate', hint: 'Manage watched folders & DSP prep' },
  { id: 'dj', label: 'DJ Booth', hint: 'Dual-deck mixing & Auto-Mix queue' },
  { id: 'party', label: 'Party Hub', hint: 'Host LAN Party Mode & request inbox' }
]

export function TitleBar() {
  const activeView = useLibraryStore((s) => s.activeView)
  const workspaceMode = useLibraryStore((s) => s.workspaceMode)
  const lastListenView = useLibraryStore((s) => s.lastListenView)
  const facets = useLibraryStore((s) => s.facets)
  const scanProgress = useLibraryStore((s) => s.scanProgress)
  const setView = useLibraryStore((s) => s.setView)
  const setWorkspaceMode = useLibraryStore((s) => s.setWorkspaceMode)
  const toggleCommandPalette = useLibraryStore((s) => s.toggleCommandPalette)
  const openSettingsTab = useLibraryStore((s) => s.openSettingsTab)

  const analysisProgress = usePlayerStore((s) => s.analysisProgress)
  const isMaximized = usePlayerStore((s) => s.isMaximized)
  const autoDjEnabled = usePlayerStore((s) => s.autoDjConfig.enabled)
  const transitionActive = usePlayerStore((s) => s.telemetry.transition.active)
  const setMiniPlayer = usePlayerStore((s) => s.setMiniPlayer)
  const setNowPlayingOpen = usePlayerStore((s) => s.setNowPlayingOpen)
  const minimizeWindow = usePlayerStore((s) => s.minimizeWindow)
  const toggleMaximizeWindow = usePlayerStore((s) => s.toggleMaximizeWindow)
  const closeWindow = usePlayerStore((s) => s.closeWindow)

  const partyActive = usePartyStore((s) => s.session?.active ?? false)
  const partyPendingCount = usePartyStore(
    (s) => (s.session?.requests ?? []).filter((r) => r.status === 'pending').length
  )

  const isMac = isMacPlatform()
  const modKey = getModKeyLabel()

  const activeScan = Object.values(scanProgress).find(
    (ev) => ev.phase === 'discovering' || ev.phase === 'indexing'
  )

  const pendingAnalyzeCount = Math.max(0, facets.totalTracks - facets.analyzedTracks)
  const dspLabel =
    analysisProgress.running && analysisProgress.total > 0
      ? `DSP ${analysisProgress.completed}/${analysisProgress.total}`
      : pendingAnalyzeCount > 0
        ? `DSP ${facets.analyzedTracks}/${facets.totalTracks}`
        : 'DSP Ready'

  const renderModeIcon = (id: WorkspaceMode) => {
    switch (id) {
      case 'listen':
        return <Headphones className="h-3.5 w-3.5 shrink-0" />
      case 'crate':
        return <Layers className="h-3.5 w-3.5 shrink-0" />
      case 'dj':
        return <Sliders className="h-3.5 w-3.5 shrink-0" />
      case 'party':
        return <Users className="h-3.5 w-3.5 shrink-0" />
    }
  }

  return (
    <header className="drag-region flex h-11 shrink-0 items-center justify-between gap-2 border-b border-white/[0.08] bg-surface0 px-3 select-none">
      {/* Brand (extra left pad on macOS to clear native traffic-light controls) */}
      <div className={`flex shrink-0 items-center gap-2.5 ${isMac ? 'pl-[76px]' : 'pl-1'}`}>
        <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-accent/35 bg-accent/15 text-accent">
          <Disc3 className="h-4 w-4" />
        </div>
        <span className="text-sm font-bold tracking-tight text-white">PulseDeck</span>
      </div>

      {/* Centered 4-Mode Adaptive Workspace Switcher */}
      <nav
        role="tablist"
        aria-label="Workspace mode"
        className="no-drag flex items-center gap-0.5 rounded-xl border border-white/[0.08] bg-surface1 p-0.5"
      >
        {WORKSPACE_MODES.map((mode, idx) => {
          const isSelected = activeView !== 'settings' && workspaceMode === mode.id
          const handleModeKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
            if (e.key === 'ArrowRight') {
              e.preventDefault()
              const next = WORKSPACE_MODES[(idx + 1) % WORKSPACE_MODES.length]
              setWorkspaceMode(next.id)
            } else if (e.key === 'ArrowLeft') {
              e.preventDefault()
              const prev = WORKSPACE_MODES[(idx - 1 + WORKSPACE_MODES.length) % WORKSPACE_MODES.length]
              setWorkspaceMode(prev.id)
            }
          }
          return (
            <button
              key={mode.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              title={mode.hint}
              onClick={() => setWorkspaceMode(mode.id)}
              onKeyDown={handleModeKeyDown}
              className={`relative inline-flex h-7 items-center gap-1.5 rounded-[9px] px-2.5 text-xs font-medium transition-colors ${
                isSelected
                  ? 'text-white'
                  : 'border border-transparent text-slate-400 hover:bg-white/[0.05] hover:text-slate-100'
              }`}
            >
              {isSelected && (
                <motion.span
                  layoutId="workspace-mode-pill"
                  transition={{ type: 'spring', stiffness: 460, damping: 36, mass: 0.7 }}
                  className="pointer-events-none absolute inset-0 rounded-[9px] border border-white/[0.12] bg-surface2 shadow-sm"
                />
              )}
              <span className="relative z-10 inline-flex items-center gap-1.5">
                {isSelected && <span className="h-1.5 w-1.5 rounded-full bg-accent" />}
                {renderModeIcon(mode.id)}
                <span className="hidden sm:inline">{mode.label}</span>
                {mode.id === 'dj' && (transitionActive || autoDjEnabled) && !isSelected && (
                  <span className="h-1.5 w-1.5 rounded-full bg-accentGlow" />
                )}
                {mode.id === 'party' && partyActive && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/35 bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[11px] leading-none tabular-nums text-emerald-300">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                    {partyPendingCount > 0 ? partyPendingCount : 'Live'}
                  </span>
                )}
              </span>
            </button>
          )
        })}
      </nav>

      {/* Command Palette + DSP Pill + Settings + Window Controls */}
      <div className="no-drag flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={toggleCommandPalette}
          aria-label="Open Command Palette"
          title={`Search tracks, DJ actions, or settings (${modKey}+K)`}
          className="inline-flex h-7 items-center gap-2 rounded-lg border border-white/[0.08] bg-surfaceInset px-2.5 text-[11px] text-slate-300 hover:border-white/[0.16] hover:text-white transition-colors"
        >
          <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          <span className="hidden xl:inline text-slate-400">Search or command...</span>
          <kbd className="rounded border border-white/10 bg-surface2 px-1.5 py-0.5 font-mono text-[11px] leading-none text-slate-300">
            {modKey}+K
          </kbd>
        </button>

        {activeScan ? (
          <button
            type="button"
            onClick={() => {
              setNowPlayingOpen(false)
              setView('folders')
            }}
            className="hidden md:inline-flex h-7 items-center gap-1.5 rounded-lg border border-accent/30 bg-accent/10 px-2.5 text-[11px] text-slate-200 hover:bg-accent/20 transition-colors"
            title="View folder scan progress"
          >
            <Loader2 className="h-3 w-3 animate-spin text-accent" />
            <span className="max-w-[140px] truncate tabular-nums">
              Scanning {activeScan.folderName}
              {activeScan.total > 0 ? ` (${activeScan.scanned}/${activeScan.total})` : ''}
            </span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => openSettingsTab('library')}
            aria-label="DSP analysis status"
            title={
              analysisProgress.currentTitle
                ? `Analyzing BPM, key & waveform: ${analysisProgress.currentTitle} (Click to configure DSP)`
                : `${facets.analyzedTracks} of ${facets.totalTracks} tracks analyzed (Click to open Library & DSP settings)`
            }
            className="hidden lg:inline-flex h-7 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-surface1 px-2.5 text-[11px] text-slate-300 hover:border-white/[0.16] hover:bg-surface2 hover:text-white transition-colors"
          >
            <Activity
              className={`h-3 w-3 ${
                analysisProgress.running
                  ? 'animate-pulse text-accentGlow'
                  : pendingAnalyzeCount > 0
                    ? 'text-accent'
                    : 'text-emerald-400'
              }`}
            />
            <span className="font-mono tabular-nums">{dspLabel}</span>
          </button>
        )}

        {autoDjEnabled && (
          <button
            type="button"
            onClick={() => setWorkspaceMode('dj')}
            title="Auto-Mix enabled — click to open DJ Booth"
            className="hidden xl:inline-flex h-7 items-center gap-1.5 rounded-lg border border-accent/35 bg-accent/15 px-2.5 text-[11px] font-semibold text-accent hover:bg-accent/25 transition-colors"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-accent animate-pulse" />
            <span>Auto-Mix</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            setNowPlayingOpen(false)
            if (activeView === 'settings') {
              setView(lastListenView || 'tracks')
            } else {
              setView('settings')
            }
          }}
          title={`Settings (${modKey}+,)`}
          aria-label="Open Settings"
          aria-pressed={activeView === 'settings'}
          className={`flex h-7 w-7 items-center justify-center rounded-lg border transition-colors ${
            activeView === 'settings'
              ? 'border-accent/40 bg-accent/20 text-accentGlow'
              : 'border-transparent text-slate-400 hover:bg-white/10 hover:text-white'
          }`}
        >
          <Settings className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => void setMiniPlayer(true)}
          title="Switch to Mini-Player"
          aria-label="Switch to Mini-Player"
          className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-white transition-colors"
        >
          <PictureInPicture2 className="h-3.5 w-3.5" />
        </button>

        {!isMac && (
          <>
            <div className="mx-0.5 h-4 w-px bg-white/10" />

            <button
              type="button"
              onClick={minimizeWindow}
              aria-label="Minimize window"
              className="flex h-7 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-white/10 hover:text-white transition-colors"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={toggleMaximizeWindow}
              aria-label={isMaximized ? 'Restore window' : 'Maximize window'}
              className="flex h-7 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-white/10 hover:text-white transition-colors"
            >
              {isMaximized ? <Copy className="h-3 w-3" /> : <Square className="h-3 w-3" />}
            </button>

            <button
              type="button"
              onClick={closeWindow}
              aria-label="Close window"
              className="flex h-7 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-rose-500/80 hover:text-white transition-colors"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </>
        )}
      </div>
    </header>
  )
}
