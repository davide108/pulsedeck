import {
  Heart,
  Info,
  Loader2,
  Maximize2,
  Mic2,
  PanelRight,
  Pause,
  Play,
  Radio,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume1,
  Volume2,
  VolumeX,
  Wand2
} from 'lucide-react'
import { ArtworkCover } from '@/components/common/ArtworkCover'
import { KeyBadge } from '@/components/common/KeyBadge'
import { WaveformScrubber } from '@/components/player/WaveformScrubber'
import { useLibraryStore } from '@/store/useLibraryStore'
import { usePlayerStore } from '@/store/usePlayerStore'
import { formatBpm, formatDuration } from '@/utils/format'

export function PlayerBar() {
  const activeTrack = usePlayerStore((s) => s.activeTrack)
  const isPlaying = usePlayerStore((s) => s.isPlaying)
  const telemetry = usePlayerStore((s) => s.telemetry)
  const autoDjEnabled = usePlayerStore((s) => s.autoDjConfig.enabled)
  const shuffle = usePlayerStore((s) => s.shuffle)
  const repeatMode = usePlayerStore((s) => s.repeatMode)
  const showWaveformCues = usePlayerStore((s) => s.appearanceSettings.showWaveformCues)
  const queueLength = usePlayerStore((s) => s.autoDjQueue.length)
  const volume = usePlayerStore((s) => s.volume)
  const muted = usePlayerStore((s) => s.muted)

  const nowPlayingOpen = usePlayerStore((s) => s.nowPlayingOpen)
  const nowPlayingTab = usePlayerStore((s) => s.nowPlayingTab)
  const activeView = useLibraryStore((s) => s.activeView)
  const workspaceMode = useLibraryStore((s) => s.workspaceMode)
  const listenDrawerOpen = useLibraryStore((s) => s.listenDrawerOpen)
  const listenDrawerTab = useLibraryStore((s) => s.listenDrawerTab)
  const setListenDrawerOpen = useLibraryStore((s) => s.setListenDrawerOpen)
  const toggleListenDrawer = useLibraryStore((s) => s.toggleListenDrawer)
  const setListenDrawerTab = useLibraryStore((s) => s.setListenDrawerTab)
  const setWorkspaceMode = useLibraryStore((s) => s.setWorkspaceMode)

  const togglePlayPause = usePlayerStore((s) => s.togglePlayPause)
  const skipNext = usePlayerStore((s) => s.skipNext)
  const previousTrack = usePlayerStore((s) => s.previousTrack)
  const seek = usePlayerStore((s) => s.seek)
  const setVolume = usePlayerStore((s) => s.setVolume)
  const toggleMute = usePlayerStore((s) => s.toggleMute)
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle)
  const cycleRepeatMode = usePlayerStore((s) => s.cycleRepeatMode)
  const toggleAutoDj = usePlayerStore((s) => s.toggleAutoDj)
  const triggerManualCrossfade = usePlayerStore((s) => s.triggerManualCrossfade)
  const setNowPlayingOpen = usePlayerStore((s) => s.setNowPlayingOpen)
  const openTrackInfo = useLibraryStore((s) => s.openTrackInfo)
  const toggleTrackLike = useLibraryStore((s) => s.toggleTrackLike)

  const activeDeck = telemetry.decks[telemetry.activeDeckId]
  const duration = activeDeck.duration || activeTrack?.duration || 0
  const currentTime = activeDeck.currentTime || 0
  const isLoading = activeDeck.status === 'loading'
  const tr = telemetry.transition

  const VolumeIcon = muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2
  const effectiveVolumePct = Math.round((muted ? 0 : volume) * 100)

  const handleNowPlayingTrackClick = () => {
    if (nowPlayingOpen) {
      setNowPlayingOpen(false)
    }
    if (workspaceMode === 'listen' && activeView !== 'settings') {
      if (listenDrawerOpen && listenDrawerTab === 'now-playing') {
        setListenDrawerOpen(false)
      } else {
        setListenDrawerTab('now-playing')
        setListenDrawerOpen(true)
      }
      return
    }
    setWorkspaceMode('listen')
    setListenDrawerTab('now-playing')
    setListenDrawerOpen(true)
  }

  return (
    <footer className="relative z-30 flex h-[88px] shrink-0 items-center justify-between gap-3 border-t border-white/[0.08] bg-surface2 px-3 select-none lg:gap-5 lg:px-5">
      {/* Left: Track Info */}
      <div className="flex min-w-0 flex-1 max-w-[340px] items-center gap-1.5 xl:w-[27%] xl:flex-none">
        <button
          type="button"
          onClick={handleNowPlayingTrackClick}
          title="Toggle Now Playing panel"
          aria-label="Toggle Now Playing panel"
          className="group flex min-w-0 flex-1 items-center gap-3 rounded-xl p-1.5 text-left hover:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition-colors"
        >
          <ArtworkCover
            artworkPath={activeTrack?.artworkPath}
            alt={activeTrack?.album || 'No track loaded'}
            className={`h-12 w-12 transition-shadow ${isPlaying ? 'shadow-glow' : ''}`}
            iconClassName="h-5 w-5"
            roundedClassName="rounded-xl"
          />

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <p className="truncate text-xs font-semibold text-white group-hover:text-accentGlow transition-colors">
                {activeTrack?.title ?? 'Ready to Play'}
              </p>
              {activeTrack && (
                <span
                  className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[11px] leading-none font-bold ${
                    telemetry.activeDeckId === 'A'
                      ? 'border-deckA/40 bg-deckA/15 text-deckA'
                      : 'border-deckB/40 bg-deckB/15 text-deckB'
                  }`}
                  title={`Active deck: Deck ${telemetry.activeDeckId}`}
                >
                  {telemetry.activeDeckId}
                </span>
              )}
            </div>
            <p className="truncate text-[11px] text-slate-400">
              {activeTrack?.artist ?? 'Select a track from your library'}
            </p>
            {activeTrack && (
              <div className="mt-1 flex items-center gap-1.5">
                <span className="font-mono text-[11px] tabular-nums text-slate-400">
                  {formatBpm(activeTrack.bpm)} BPM
                </span>
                <KeyBadge camelotKey={activeTrack.camelotKey} size="xs" />
              </div>
            )}
          </div>
        </button>

        {activeTrack && (
          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              onClick={() => void toggleTrackLike(activeTrack.id)}
              title={
                activeTrack.isLiked
                  ? 'Remove from Liked Songs (H)'
                  : 'Save to Liked Songs (H)'
              }
              aria-label={
                activeTrack.isLiked ? 'Remove from Liked Songs' : 'Save to Liked Songs'
              }
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-all ${
                activeTrack.isLiked
                  ? 'text-rose-400 hover:bg-rose-500/15 hover:text-rose-300 opacity-100'
                  : 'text-slate-400 opacity-75 hover:bg-white/10 hover:text-rose-400 hover:opacity-100'
              }`}
            >
              <Heart className={`h-3.5 w-3.5 ${activeTrack.isLiked ? 'fill-rose-400' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => openTrackInfo(activeTrack)}
              title="Track Info & Edit Metadata (I)"
              aria-label="Track Info & Edit Metadata"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 opacity-75 hover:bg-white/10 hover:text-white hover:opacity-100 transition-all"
            >
              <Info className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Center: Transport + Waveform Scrubber */}
      <div className="flex min-w-0 flex-[1.35] max-w-3xl flex-col items-center gap-1">
        {/* Controls & Live Transition Indicator */}
        <div className="flex w-full min-w-0 items-center justify-center gap-2 lg:gap-3">
          <div className="flex min-w-0 flex-1 items-center justify-end">
            {tr.active && (
              <button
                type="button"
                onClick={() => {
                  useLibraryStore.getState().setView('autodj')
                  setNowPlayingOpen(false)
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-accentGlow/40 bg-accentGlow/15 px-2.5 py-0.5 text-[11px] font-semibold text-accentGlow animate-pulse"
                title="Open DJ Booth"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-accentGlow" />
                <span className="font-mono tabular-nums">
                  {tr.fromDeck}→{tr.toDeck} · {Math.round(tr.progress * 100)}%
                </span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={toggleShuffle}
              title={
                autoDjEnabled
                  ? `Shuffle: ${shuffle ? 'On' : 'Off'} (Auto-Mix chooses queued tracks while enabled)`
                  : shuffle
                    ? 'Shuffle: On (S)'
                    : 'Shuffle: Off (S)'
              }
              aria-label={shuffle ? 'Disable shuffle' : 'Enable shuffle'}
              className={`flex h-7 w-7 items-center justify-center rounded-full border transition-colors ${
                shuffle
                  ? 'border-accent/40 bg-accent/20 text-accentGlow'
                  : 'border-transparent text-slate-400 hover:bg-white/10 hover:text-white'
              } ${autoDjEnabled ? 'opacity-45' : ''}`}
            >
              <Shuffle className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={() => void previousTrack()}
              title="Previous track"
              aria-label="Previous track"
              className="flex h-8 w-8 items-center justify-center rounded-full text-slate-300 hover:bg-white/10 hover:text-white transition-colors"
            >
              <SkipBack className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => void togglePlayPause()}
              title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-accent text-white shadow-glow hover:brightness-110 active:scale-95 transition-all"
            >
              {isLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : isPlaying ? (
                <Pause className="h-4 w-4" />
              ) : (
                <Play className="ml-0.5 h-4 w-4" />
              )}
            </button>

            <button
              type="button"
              onClick={() => void skipNext()}
              title="Next track"
              aria-label="Next track"
              className="flex h-8 w-8 items-center justify-center rounded-full text-slate-300 hover:bg-white/10 hover:text-white transition-colors"
            >
              <SkipForward className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={cycleRepeatMode}
              title={
                repeatMode === 'off'
                  ? 'Repeat: Off (R)'
                  : repeatMode === 'all'
                    ? 'Repeat All: Replay list at end (R)'
                    : 'Repeat One: Replay same song (R)'
              }
              aria-label={`Repeat mode: ${repeatMode}`}
              className={`relative flex h-7 w-7 items-center justify-center rounded-full border transition-colors ${
                repeatMode !== 'off'
                  ? 'border-accent/40 bg-accent/20 text-accentGlow'
                  : 'border-transparent text-slate-400 hover:bg-white/10 hover:text-white'
              }`}
            >
              {repeatMode === 'one' ? (
                <Repeat1 className="h-3.5 w-3.5" />
              ) : (
                <Repeat className="h-3.5 w-3.5" />
              )}
            </button>
          </div>

          <div className="flex min-w-0 flex-1 items-center justify-start">
            {autoDjEnabled && (
              <button
                type="button"
                disabled={!activeTrack || queueLength === 0}
                onClick={() => void triggerManualCrossfade()}
                title="Crossfade into next Auto-Mix track now"
                className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-white/10 bg-white/[0.05] px-2 text-[11px] font-semibold text-slate-200 hover:border-accent/40 hover:bg-accent/15 hover:text-white disabled:opacity-35 transition-colors xl:px-2.5"
              >
                <Wand2 className="h-3 w-3 shrink-0 text-accentGlow" />
                <span>Mix Next</span>
              </button>
            )}
          </div>
        </div>

        {/* Waveform Scrubber Row */}
        <div className="flex w-full items-center gap-2.5">
          <span className="w-11 text-right font-mono text-[11px] tabular-nums text-slate-400">
            {formatDuration(currentTime)}
          </span>
          <WaveformScrubber
            peaks={activeTrack?.waveformPeaks}
            duration={duration}
            currentTime={currentTime}
            introCueSec={activeTrack?.introCueSec}
            outroCueSec={activeTrack?.outroCueSec}
            showCueMarkers={showWaveformCues}
            onSeek={seek}
            height={34}
            className="flex-1"
          />
          <span className="w-11 font-mono text-[11px] tabular-nums text-slate-400">
            {formatDuration(duration)}
          </span>
        </div>
      </div>

      {/* Right: Auto-Mix, Volume, Drawer / Lyrics / Expand */}
      <div className="flex shrink-0 items-center justify-end gap-1.5 xl:gap-2">
        <button
          type="button"
          onClick={toggleAutoDj}
          title="Toggle Auto-Mix harmonic transitions (D)"
          className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 text-[11px] font-semibold transition-colors xl:px-3 ${
            autoDjEnabled
              ? 'border-accent/50 bg-accent/20 text-white'
              : 'border-white/10 bg-surfaceInset text-slate-300 hover:border-white/20 hover:text-white'
          }`}
        >
          <Radio className={`h-3.5 w-3.5 shrink-0 ${autoDjEnabled ? 'text-accentGlow animate-pulse' : 'text-slate-400'}`} />
          <span>Auto-Mix</span>
          <kbd className="hidden rounded border border-white/10 bg-surface0/70 px-1.5 py-0.5 font-mono text-[11px] leading-none text-slate-300 xl:inline-block">
            D
          </kbd>
        </button>

        {/* Volume */}
        <div className="group/vol relative flex shrink-0 items-center gap-1.5 rounded-xl border border-white/10 bg-surfaceInset px-2 py-1.5 hover:border-white/20 transition-colors xl:gap-2 xl:px-2.5">
          <button
            type="button"
            onClick={toggleMute}
            title={muted ? 'Unmute (M)' : 'Mute (M)'}
            aria-label={muted ? 'Unmute' : 'Mute'}
            className="text-slate-300 hover:text-white transition-colors"
          >
            <VolumeIcon className="h-4 w-4" />
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={muted ? 0 : volume}
            onChange={(e) => setVolume(Number(e.target.value))}
            aria-label="Master volume"
            title={`Master volume: ${effectiveVolumePct}%`}
            className="studio-range w-14 cursor-pointer xl:w-20"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -top-7 left-1/2 -translate-x-1/2 rounded-md border border-white/10 bg-surface2 px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-slate-200 opacity-0 shadow-md transition-opacity group-hover/vol:opacity-100 group-focus-within/vol:opacity-100"
          >
            {effectiveVolumePct}%
          </span>
        </div>

        {workspaceMode === 'listen' && (
          <button
            type="button"
            onClick={toggleListenDrawer}
            title={listenDrawerOpen ? 'Hide right drawer' : 'Show right drawer'}
            aria-label="Toggle Listen right drawer"
            aria-pressed={listenDrawerOpen}
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
              listenDrawerOpen
                ? 'border-accent/50 bg-accent/20 text-white'
                : 'border-white/10 bg-surfaceInset text-slate-300 hover:border-accent/40 hover:bg-accent/15 hover:text-white'
            }`}
          >
            <PanelRight className="h-4 w-4" />
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            if (nowPlayingOpen && nowPlayingTab === 'lyrics') {
              setNowPlayingOpen(false)
            } else {
              setNowPlayingOpen(true, 'lyrics')
            }
          }}
          title="Lyrics (L)"
          aria-label="Open Lyrics"
          aria-pressed={nowPlayingOpen && nowPlayingTab === 'lyrics'}
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
            nowPlayingOpen && nowPlayingTab === 'lyrics'
              ? 'border-accent/50 bg-accent/20 text-white'
              : 'border-white/10 bg-surfaceInset text-slate-300 hover:border-accent/40 hover:bg-accent/15 hover:text-white'
          }`}
        >
          <Mic2 className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={() => {
            if (nowPlayingOpen && nowPlayingTab === 'visualizer') {
              setNowPlayingOpen(false)
            } else {
              setNowPlayingOpen(true, 'visualizer')
            }
          }}
          title="Expand Now Playing view"
          aria-label="Expand Now Playing view"
          aria-pressed={nowPlayingOpen && nowPlayingTab === 'visualizer'}
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
            nowPlayingOpen && nowPlayingTab === 'visualizer'
              ? 'border-accent/50 bg-accent/20 text-white'
              : 'border-white/10 bg-surfaceInset text-slate-300 hover:border-accent/40 hover:bg-accent/15 hover:text-white'
          }`}
        >
          <Maximize2 className="h-4 w-4" />
        </button>
      </div>
    </footer>
  )
}
