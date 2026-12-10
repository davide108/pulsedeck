import type { KeyboardEvent } from 'react'
import { Disc3, Gauge, Heart, Info, Maximize2, PanelRightClose, Radio } from 'lucide-react'
import { motion } from 'motion/react'
import { ArtworkCover } from '@/components/common/ArtworkCover'
import { EnergyMeter } from '@/components/common/EnergyMeter'
import { KeyBadge } from '@/components/common/KeyBadge'
import { AutoDjQueuePanel } from '@/components/player/AutoDjQueuePanel'
import { LyricsPanel } from '@/components/player/LyricsPanel'
import { useLibraryStore } from '@/store/useLibraryStore'
import { usePlayerStore } from '@/store/usePlayerStore'
import { formatBpm } from '@/utils/format'
import type { ListenDrawerTab } from '@shared/types'

const DRAWER_TABS: Array<{ id: ListenDrawerTab; label: string }> = [
  { id: 'now-playing', label: 'Now Playing' },
  { id: 'queue', label: 'Queue' }
]

export function ListenRightDrawer() {
  const listenDrawerTab = useLibraryStore((s) => s.listenDrawerTab)
  const setListenDrawerTab = useLibraryStore((s) => s.setListenDrawerTab)
  const setListenDrawerOpen = useLibraryStore((s) => s.setListenDrawerOpen)
  const toggleTrackLike = useLibraryStore((s) => s.toggleTrackLike)
  const openTrackInfo = useLibraryStore((s) => s.openTrackInfo)

  const activeTrack = usePlayerStore((s) => s.activeTrack)
  const telemetry = usePlayerStore((s) => s.telemetry)
  const autoDjEnabled = usePlayerStore((s) => s.autoDjConfig.enabled)
  const queueLength = usePlayerStore((s) => s.autoDjQueue.length)
  const setNowPlayingOpen = usePlayerStore((s) => s.setNowPlayingOpen)

  const handleTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault()
      const next = DRAWER_TABS[(idx + 1) % DRAWER_TABS.length]
      setListenDrawerTab(next.id)
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault()
      const prev = DRAWER_TABS[(idx - 1 + DRAWER_TABS.length) % DRAWER_TABS.length]
      setListenDrawerTab(prev.id)
    }
  }

  const activeTabDomId = `listen-drawer-tab-${listenDrawerTab}`
  const isDeckA = telemetry.activeDeckId === 'A'

  return (
    <motion.aside
      aria-label="Listen right drawer"
      initial={{ opacity: 0, x: 18 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ type: 'spring', stiffness: 420, damping: 36, mass: 0.75 }}
      className="hidden lg:flex w-[340px] xl:w-[380px] shrink-0 flex-col border-l border-white/[0.08] bg-surface1 overflow-hidden"
    >
      {/* 2-Tab Header + Collapse Button */}
      <div className="flex items-center justify-between border-b border-white/[0.08] bg-surface1 px-2">
        <div
          role="tablist"
          aria-label="Right drawer sections"
          className="flex flex-1 items-stretch gap-1"
        >
          {DRAWER_TABS.map((tab, idx) => {
            const isSelected = listenDrawerTab === tab.id
            return (
              <button
                key={tab.id}
                id={`listen-drawer-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={isSelected}
                aria-controls="listen-drawer-panel"
                onClick={() => setListenDrawerTab(tab.id)}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
                className={`relative inline-flex items-center justify-center gap-1.5 border-b-2 px-2.5 py-2.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  isSelected
                    ? 'border-accent text-white'
                    : 'border-transparent text-slate-400 hover:text-slate-100'
                }`}
              >
                <span className="relative z-10">{tab.label}</span>
                {tab.id === 'queue' && queueLength > 0 && (
                  <span
                    className={`relative z-10 rounded-full px-1.5 py-0.5 font-mono text-[11px] leading-none tabular-nums ${
                      isSelected
                        ? 'bg-accent/20 text-accentGlow'
                        : 'bg-surface2 text-slate-300'
                    }`}
                  >
                    {queueLength}
                  </span>
                )}
                {isSelected && (
                  <motion.span
                    layoutId="listen-drawer-tab-indicator"
                    transition={{ type: 'spring', stiffness: 480, damping: 36, mass: 0.7 }}
                    className="pointer-events-none absolute inset-x-1 top-1 bottom-1 rounded-md bg-white/[0.05]"
                  />
                )}
              </button>
            )
          })}
        </div>

        <button
          type="button"
          onClick={() => setListenDrawerOpen(false)}
          title="Close right drawer"
          aria-label="Close right drawer"
          className="ml-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-transparent text-slate-400 hover:border-white/[0.08] hover:bg-surface2 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <PanelRightClose className="h-4 w-4" />
        </button>
      </div>

      {/* Active Tabpanel */}
      <div
        id="listen-drawer-panel"
        role="tabpanel"
        aria-labelledby={activeTabDomId}
        className="flex flex-1 min-h-0 flex-col overflow-hidden"
      >
        {listenDrawerTab === 'now-playing' ? (
          <div className="flex flex-1 min-h-0 flex-col gap-3 overflow-hidden p-3.5">
            {/* Compact Track Hero */}
            <div className="flex shrink-0 items-center gap-3">
              <ArtworkCover
                artworkPath={activeTrack?.artworkPath}
                alt={activeTrack?.album || 'No track loaded'}
                className="h-16 w-16 shrink-0 shadow-lg ring-1 ring-white/10"
                iconClassName="h-7 w-7"
                roundedClassName="rounded-xl"
              />

              <div className="min-w-0 flex-1 text-left">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums ${
                      isDeckA
                        ? 'border-deckA/40 bg-deckA/15 text-deckA'
                        : 'border-deckB/40 bg-deckB/15 text-deckB'
                    }`}
                  >
                    <Radio className="h-2.5 w-2.5" />
                    <span>Deck {telemetry.activeDeckId}</span>
                  </span>
                  {autoDjEnabled && (
                    <span className="inline-flex items-center rounded-full border border-accent/35 bg-accent/15 px-2 py-0.5 text-[11px] font-semibold text-accentGlow">
                      Auto-Mix
                    </span>
                  )}
                </div>

                <h2 className="mt-1 truncate text-sm font-bold tracking-tight text-white">
                  {activeTrack?.title ?? 'Ready to Play'}
                </h2>
                <p className="truncate text-xs font-medium text-slate-300">
                  {activeTrack?.artist ?? 'Select a track from your library'}
                </p>
                {activeTrack?.album && (
                  <p className="truncate text-[11px] text-slate-400">
                    {activeTrack.album}
                    {activeTrack.year ? ` · ${activeTrack.year}` : ''}
                  </p>
                )}
              </div>
            </div>

            {/* Compact DSP Pills */}
            {activeTrack ? (
              <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] bg-surface2 px-2 py-0.5 font-mono text-[11px] tabular-nums text-slate-100">
                  <Gauge className="h-3 w-3 text-accentGlow" />
                  <span>{formatBpm(activeTrack.bpm)} BPM</span>
                </span>

                <KeyBadge
                  camelotKey={activeTrack.camelotKey}
                  musicalKey={activeTrack.musicalKey}
                  showMusicalName
                  size="sm"
                />

                <div className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-surface2 px-2 py-0.5">
                  <span className="text-[11px] uppercase tracking-wider text-slate-400">
                    Energy
                  </span>
                  <EnergyMeter energy={activeTrack.energy} size="sm" />
                </div>

                <span className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] bg-surface2 px-2 py-0.5 font-mono text-[11px] uppercase text-slate-300">
                  <Disc3 className="h-3 w-3 text-slate-400" />
                  <span>{activeTrack.format}</span>
                </span>
              </div>
            ) : (
              <div className="shrink-0 rounded-xl border border-dashed border-white/[0.08] bg-surfaceInset px-3 py-2.5 text-center text-xs text-slate-400">
                Play any track to inspect live BPM, harmonic key, energy, and lyrics.
              </div>
            )}

            {/* Compact Action Strip */}
            <div className="flex shrink-0 items-center gap-1.5">
              {activeTrack && (
                <>
                  <button
                    type="button"
                    onClick={() => void toggleTrackLike(activeTrack.id)}
                    aria-label={
                      activeTrack.isLiked ? 'Remove from Liked Songs' : 'Save to Liked Songs'
                    }
                    className={`inline-flex h-7 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                      activeTrack.isLiked
                        ? 'border-rose-500/40 bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
                        : 'border-white/[0.08] bg-surface2 text-slate-200 hover:border-white/[0.14] hover:text-white'
                    }`}
                  >
                    <Heart
                      className={`h-3 w-3 ${activeTrack.isLiked ? 'fill-rose-400 text-rose-400' : ''}`}
                    />
                    <span>{activeTrack.isLiked ? 'Liked' : 'Like'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => openTrackInfo(activeTrack)}
                    aria-label="Track Info & Edit Metadata"
                    className="inline-flex h-7 items-center justify-center gap-1.5 rounded-lg border border-white/[0.08] bg-surface2 px-2.5 text-xs font-medium text-slate-200 hover:border-white/[0.14] hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    <Info className="h-3 w-3" />
                    <span>Track Info</span>
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => setNowPlayingOpen(true, 'visualizer')}
                className="ml-auto inline-flex h-7 items-center justify-center gap-1.5 rounded-lg bg-accent px-3 text-xs font-semibold text-white hover:brightness-110 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <Maximize2 className="h-3 w-3" />
                <span>Expand Stage</span>
              </button>
            </div>

            {/* Embedded Synced Lyrics */}
            <div className="flex flex-1 min-h-[180px] flex-col overflow-hidden rounded-xl border border-white/[0.08] bg-surfaceInset/60 p-3">
              <LyricsPanel compact embedded />
            </div>
          </div>
        ) : (
          <div className="flex flex-1 min-h-0 flex-col overflow-hidden">
            <AutoDjQueuePanel compact showDeckControls={false} />
          </div>
        )}
      </div>
    </motion.aside>
  )
}
