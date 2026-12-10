import {
  ChevronDown,
  Disc3,
  Gauge,
  Heart,
  Info,
  Mic2,
  PictureInPicture2,
  Radio,
  Sparkles,
  Volume2
} from 'lucide-react'
import { ArtworkCover } from '@/components/common/ArtworkCover'
import { EnergyMeter } from '@/components/common/EnergyMeter'
import { KeyBadge } from '@/components/common/KeyBadge'
import { AutoDjQueuePanel } from '@/components/player/AutoDjQueuePanel'
import { LyricsPanel } from '@/components/player/LyricsPanel'
import { SpectrumVisualizer } from '@/components/player/SpectrumVisualizer'
import { useLibraryStore } from '@/store/useLibraryStore'
import { usePlayerStore } from '@/store/usePlayerStore'
import { formatBpm, formatReplayGain } from '@/utils/format'

export function NowPlayingOverlay() {
  const open = usePlayerStore((s) => s.nowPlayingOpen)
  const tab = usePlayerStore((s) => s.nowPlayingTab)
  const activeTrack = usePlayerStore((s) => s.activeTrack)
  const telemetry = usePlayerStore((s) => s.telemetry)
  const autoDjEnabled = usePlayerStore((s) => s.autoDjConfig.enabled)
  const shuffle = usePlayerStore((s) => s.shuffle)
  const repeatMode = usePlayerStore((s) => s.repeatMode)

  const setNowPlayingOpen = usePlayerStore((s) => s.setNowPlayingOpen)
  const setNowPlayingTab = usePlayerStore((s) => s.setNowPlayingTab)
  const setMiniPlayer = usePlayerStore((s) => s.setMiniPlayer)
  const toggleTrackLike = useLibraryStore((s) => s.toggleTrackLike)

  if (!open) return null

  const activeTabId =
    tab === 'lyrics' ? 'now-playing-tab-lyrics' : 'now-playing-tab-visualizer'

  return (
    <div
      data-now-playing-overlay="true"
      className="fixed inset-x-0 top-11 bottom-[88px] z-40 flex flex-col overflow-hidden border-b border-white/[0.08] bg-surface0"
    >
      <div className="pointer-events-none absolute inset-0 accent-ambient-bg" aria-hidden="true" />

      {/* Top Overlay Header */}
      <div className="relative z-10 flex items-center justify-between border-b border-white/[0.08] bg-surface1/80 px-6 py-3">
        <div
          role="tablist"
          aria-label="Now Playing stage view"
          className="inline-flex rounded-xl border border-white/[0.08] bg-surfaceInset p-1"
        >
          <button
            id="now-playing-tab-visualizer"
            type="button"
            role="tab"
            aria-selected={tab === 'visualizer'}
            aria-controls="now-playing-stage-panel"
            onClick={() => setNowPlayingTab('visualizer')}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
              tab === 'visualizer'
                ? 'bg-accent text-white'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Now Playing</span>
          </button>

          <button
            id="now-playing-tab-lyrics"
            type="button"
            role="tab"
            aria-selected={tab === 'lyrics'}
            aria-controls="now-playing-stage-panel"
            onClick={() => setNowPlayingTab('lyrics')}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
              tab === 'lyrics'
                ? 'bg-accent text-white'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Mic2 className="h-3.5 w-3.5" />
            <span>Lyrics</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          {activeTrack && (
            <button
              type="button"
              onClick={() => void toggleTrackLike(activeTrack.id)}
              title="Toggle Liked Song (H)"
              aria-label={
                activeTrack.isLiked ? 'Remove from Liked Songs' : 'Save to Liked Songs'
              }
              className={`inline-flex h-8 items-center gap-1.5 rounded-xl border px-3 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                activeTrack.isLiked
                  ? 'border-rose-500/40 bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
                  : 'border-white/[0.08] bg-surface2 text-slate-300 hover:border-white/[0.14] hover:text-white'
              }`}
            >
              <Heart
                className={`h-3.5 w-3.5 ${activeTrack.isLiked ? 'fill-rose-400 text-rose-400' : ''}`}
              />
              <span>{activeTrack.isLiked ? 'Liked' : 'Like'}</span>
            </button>
          )}

          {activeTrack && (
            <button
              type="button"
              onClick={() => useLibraryStore.getState().openTrackInfo(activeTrack)}
              title="Track Info & Edit Metadata (I)"
              aria-label="Track Info & Edit Metadata"
              className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-white/[0.08] bg-surface2 px-3 text-xs text-slate-300 hover:border-white/[0.14] hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Info className="h-3.5 w-3.5" />
              <span>Track Info</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => void setMiniPlayer(true)}
            title="Switch to Mini-Player"
            aria-label="Switch to Mini-Player"
            className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-white/[0.08] bg-surface2 px-3 text-xs text-slate-300 hover:border-white/[0.14] hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <PictureInPicture2 className="h-3.5 w-3.5" />
            <span>Mini-Player</span>
          </button>

          <button
            type="button"
            onClick={() => setNowPlayingOpen(false)}
            title="Close overlay (Esc)"
            aria-label="Minimize Now Playing overlay"
            className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-white/[0.08] bg-surface2 px-3 text-xs font-medium text-slate-200 hover:border-white/[0.14] hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <ChevronDown className="h-4 w-4" />
            <span>Minimize</span>
          </button>
        </div>
      </div>

      {/* Main Content Split */}
      <div className="relative z-10 flex flex-1 overflow-hidden">
        {/* Left Stage */}
        <div
          id="now-playing-stage-panel"
          role="tabpanel"
          aria-labelledby={activeTabId}
          className={`flex-1 ${
            tab === 'lyrics' ? 'flex flex-col overflow-hidden px-6 py-4' : 'overflow-y-auto p-6'
          }`}
        >
          {tab === 'lyrics' ? (
            <LyricsPanel />
          ) : (
            <div className="mx-auto flex h-full max-w-3xl flex-col justify-center gap-6">
              {/* Centerpiece Artwork + Track Info + DSP Pills */}
              <div className="flex flex-col items-center gap-6 md:flex-row md:items-end">
                <div className="relative shrink-0">
                  <ArtworkCover
                    artworkPath={activeTrack?.artworkPath}
                    alt={activeTrack?.album || 'Now Playing'}
                    className="relative h-56 w-56 shadow-2xl ring-1 ring-white/10 md:h-64 md:w-64"
                    iconClassName="h-20 w-20"
                    roundedClassName="rounded-3xl"
                  />
                </div>

                <div className="min-w-0 flex-1 text-center md:text-left">
                  <div className="inline-flex items-center gap-2 rounded-full border border-white/[0.08] bg-surface1 px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-wider tabular-nums text-accentGlow">
                    <Radio className="h-3 w-3" />
                    <span>
                      Deck {telemetry.activeDeckId} ·{' '}
                      {autoDjEnabled
                        ? 'Auto-Mix Active'
                        : `Normal Mode${shuffle ? ' · Shuffle' : ''}${
                            repeatMode === 'all'
                              ? ' · Repeat All'
                              : repeatMode === 'one'
                                ? ' · Repeat One'
                                : ''
                          }`}
                    </span>
                  </div>

                  <h1 className="mt-3 truncate text-2xl font-bold tracking-tight text-white md:text-3xl">
                    {activeTrack?.title ?? 'No Track Selected'}
                  </h1>
                  <p className="mt-1 truncate text-base font-medium text-slate-300">
                    {activeTrack?.artist ?? 'Choose a song from your library to play'}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-slate-400">
                    {activeTrack?.album ?? ''}
                    {activeTrack?.year ? ` · ${activeTrack.year}` : ''}
                    {activeTrack?.genre ? ` · ${activeTrack.genre}` : ''}
                  </p>

                  {/* Track DSP Pills */}
                  {activeTrack && (
                    <div className="mt-4 flex flex-wrap items-center justify-center gap-2 md:justify-start">
                      <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-surface1 px-2.5 py-1 font-mono text-xs tabular-nums text-slate-100">
                        <Gauge className="h-3.5 w-3.5 text-accentGlow" />
                        <span>{formatBpm(activeTrack.bpm)} BPM</span>
                        {activeTrack.bpmSource && (
                          <span className="text-[11px] uppercase text-slate-400">
                            ({activeTrack.bpmSource})
                          </span>
                        )}
                      </span>

                      <KeyBadge
                        camelotKey={activeTrack.camelotKey}
                        musicalKey={activeTrack.musicalKey}
                        showMusicalName
                        size="md"
                      />

                      <div className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-surface1 px-2.5 py-1">
                        <span className="text-[11px] uppercase tracking-wider text-slate-400">
                          Energy
                        </span>
                        <EnergyMeter energy={activeTrack.energy} size="md" />
                      </div>

                      <span className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] bg-surface1 px-2.5 py-1 font-mono text-xs tabular-nums text-slate-300">
                        <Volume2 className="h-3.5 w-3.5 text-slate-400" />
                        RG {formatReplayGain(activeTrack.replaygainDb)}
                      </span>

                      <span className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] bg-surface1 px-2.5 py-1 font-mono text-xs uppercase text-slate-300">
                        <Disc3 className="h-3.5 w-3.5 text-slate-400" />
                        {activeTrack.format}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* 60fps AnalyserNode Spectrum Visualizer */}
              <div className="rounded-2xl border border-white/[0.08] bg-surface1 p-4">
                <SpectrumVisualizer height={140} barCount={64} />
              </div>
            </div>
          )}
        </div>

        {/* Right Column: Auto-DJ / Up Next Queue */}
        <aside className="hidden w-96 shrink-0 border-l border-white/[0.08] bg-surface1 lg:flex lg:flex-col">
          <AutoDjQueuePanel compact showDeckControls={false} />
        </aside>
      </div>
    </div>
  )
}
