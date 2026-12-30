import {
  useRef,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent
} from 'react'
import { motion } from 'motion/react'
import {
  Heart,
  Maximize2,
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
  VolumeX
} from 'lucide-react'
import { ArtworkCover } from '@/components/common/ArtworkCover'
import { KeyBadge } from '@/components/common/KeyBadge'
import { useLibraryStore } from '@/store/useLibraryStore'
import { usePlayerStore } from '@/store/usePlayerStore'
import { formatBpm, formatDuration } from '@/utils/format'

export function MiniPlayer() {
  const activeTrack = usePlayerStore((s) => s.activeTrack)
  const isPlaying = usePlayerStore((s) => s.isPlaying)
  const telemetry = usePlayerStore((s) => s.telemetry)
  const autoDjEnabled = usePlayerStore((s) => s.autoDjConfig.enabled)
  const shuffle = usePlayerStore((s) => s.shuffle)
  const repeatMode = usePlayerStore((s) => s.repeatMode)
  const volume = usePlayerStore((s) => s.volume)
  const muted = usePlayerStore((s) => s.muted)
  const seekStepSec = usePlayerStore((s) => s.audioSettings?.seekStepSec ?? 5)

  const togglePlayPause = usePlayerStore((s) => s.togglePlayPause)
  const skipNext = usePlayerStore((s) => s.skipNext)
  const previousTrack = usePlayerStore((s) => s.previousTrack)
  const seek = usePlayerStore((s) => s.seek)
  const setVolume = usePlayerStore((s) => s.setVolume)
  const toggleMute = usePlayerStore((s) => s.toggleMute)
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle)
  const cycleRepeatMode = usePlayerStore((s) => s.cycleRepeatMode)
  const toggleAutoDj = usePlayerStore((s) => s.toggleAutoDj)
  const setMiniPlayer = usePlayerStore((s) => s.setMiniPlayer)
  const toggleTrackLike = useLibraryStore((s) => s.toggleTrackLike)

  const isDraggingRef = useRef(false)
  const activePointerIdRef = useRef<number | null>(null)

  const activeDeck = telemetry.decks[telemetry.activeDeckId]
  const duration = activeDeck.duration || activeTrack?.duration || 0
  const currentTime = activeDeck.currentTime || 0
  const progressPct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0
  const VolumeIcon = muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2
  const effectiveVolumePct = Math.round((muted ? 0 : volume) * 100)

  const seekFromClientX = (el: HTMLDivElement, clientX: number) => {
    if (duration <= 0) return
    const rect = el.getBoundingClientRect()
    if (rect.width <= 0) return
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
    seek(ratio * duration)
  }

  const handleProgressClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    seekFromClientX(e.currentTarget, e.clientX)
  }

  const handleProgressPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (duration <= 0) return
    isDraggingRef.current = true
    activePointerIdRef.current = e.pointerId
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // Ignore pointer capture errors in headless/JSDOM environments
    }
    seekFromClientX(e.currentTarget, e.clientX)
  }

  const handleProgressPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current || duration <= 0) return
    seekFromClientX(e.currentTarget, e.clientX)
  }

  const handleProgressPointerEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current) return
    isDraggingRef.current = false
    if (activePointerIdRef.current !== null) {
      try {
        if (e.currentTarget.hasPointerCapture?.(activePointerIdRef.current)) {
          e.currentTarget.releasePointerCapture(activePointerIdRef.current)
        }
      } catch {
        // Ignore pointer capture errors in headless/JSDOM environments
      }
      activePointerIdRef.current = null
    }
  }

  const handleProgressKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (duration <= 0) return
    const stepSec = Math.max(1, seekStepSec || 5)
    const delta = e.shiftKey ? stepSec * 3 : stepSec
    switch (e.key) {
      case 'ArrowLeft':
      case 'ArrowDown':
        e.preventDefault()
        e.stopPropagation()
        seek(Math.max(0, currentTime - delta))
        break
      case 'ArrowRight':
      case 'ArrowUp':
        e.preventDefault()
        e.stopPropagation()
        seek(Math.min(duration, currentTime + delta))
        break
      case 'Home':
        e.preventDefault()
        e.stopPropagation()
        seek(0)
        break
      case 'End':
        e.preventDefault()
        e.stopPropagation()
        seek(duration)
        break
    }
  }

  return (
    <div className="drag-region accent-ambient-bg flex h-screen w-screen flex-col justify-between overflow-hidden rounded-xl border border-white/10 bg-surface0 p-3 text-slate-100 select-none">
      {/* Top row: Artwork, Info, Expand */}
      <motion.div
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
        className="flex items-center gap-3"
      >
        <ArtworkCover
          artworkPath={activeTrack?.artworkPath}
          alt={activeTrack?.album || 'PulseDeck'}
          className="h-14 w-14 shadow-glow"
          iconClassName="h-6 w-6"
          roundedClassName="rounded-xl"
        />

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <p className="truncate text-sm font-semibold text-white">
              {activeTrack?.title ?? 'PulseDeck Ready'}
            </p>
          </div>
          <p className="truncate text-xs text-slate-400">
            {activeTrack?.artist ?? 'Select a track to begin'}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            {activeTrack?.bpm && (
              <span className="rounded bg-white/[0.07] px-1.5 py-0.5 font-mono text-[11px] text-slate-300">
                {formatBpm(activeTrack.bpm)} BPM
              </span>
            )}
            {activeTrack?.camelotKey && <KeyBadge camelotKey={activeTrack.camelotKey} size="xs" />}
            {telemetry.transition.active && (
              <span className="rounded bg-accent/25 px-1.5 py-0.5 text-[11px] font-semibold text-accentGlow animate-pulse">
                Mixing
              </span>
            )}
            <span className="rounded bg-white/[0.07] px-1.5 py-0.5 font-mono text-[11px] text-slate-400">
              Deck {telemetry.activeDeckId}
            </span>
          </div>
        </div>

        <div className="no-drag flex shrink-0 items-center gap-1.5">
          {activeTrack && (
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
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                activeTrack.isLiked
                  ? 'border-rose-500/40 bg-rose-500/15 text-rose-400 hover:bg-rose-500/25'
                  : 'border-white/10 bg-white/[0.05] text-slate-300 hover:bg-white/15 hover:text-rose-400'
              }`}
            >
              <Heart className={`h-3.5 w-3.5 ${activeTrack.isLiked ? 'fill-rose-400' : ''}`} />
            </button>
          )}

          <button
            type="button"
            onClick={() => void setMiniPlayer(false)}
            title="Return to Full Player"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.05] text-slate-300 hover:bg-white/15 hover:text-white transition-colors"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </motion.div>

      {/* Mini Clickable Progress Bar */}
      <div className="no-drag space-y-1">
        <div
          onClick={handleProgressClick}
          onPointerDown={handleProgressPointerDown}
          onPointerMove={handleProgressPointerMove}
          onPointerUp={handleProgressPointerEnd}
          onPointerCancel={handleProgressPointerEnd}
          onKeyDown={handleProgressKeyDown}
          role="slider"
          tabIndex={0}
          aria-label="Track progress"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration)}
          aria-valuenow={Math.round(currentTime)}
          aria-valuetext={`${formatDuration(currentTime)} of ${formatDuration(duration)}`}
          className="group relative h-2 w-full cursor-pointer rounded-full bg-white/10 overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <div
            className="h-full rounded-full bg-gradient-to-r from-accent to-accentGlow transition-[width] duration-75"
            style={{ width: `${progressPct}%` }}
          />
        </div>
        <div className="flex justify-between font-mono text-[11px] tabular-nums text-slate-400">
          <span>{formatDuration(currentTime)}</span>
          <span>{formatDuration(duration)}</span>
        </div>
      </div>

      {/* Controls Row */}
      <div className="no-drag flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={toggleAutoDj}
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-all ${
            autoDjEnabled
              ? 'border-accent/50 bg-accent/20 text-white shadow-glow'
              : 'border-white/10 bg-white/[0.04] text-slate-400 hover:text-white'
          }`}
        >
          <Radio className={`h-3 w-3 ${autoDjEnabled ? 'text-accentGlow' : ''}`} />
          <span>Auto-Mix</span>
        </button>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={toggleShuffle}
            title={shuffle ? 'Shuffle: On' : 'Shuffle: Off'}
            aria-label="Toggle shuffle"
            className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors ${
              shuffle
                ? 'bg-accent/20 text-accentGlow'
                : 'text-slate-400 hover:bg-white/10 hover:text-white'
            } ${autoDjEnabled ? 'opacity-45' : ''}`}
          >
            <Shuffle className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => void previousTrack()}
            aria-label="Previous track"
            className="flex h-8 w-8 items-center justify-center rounded-full text-slate-300 hover:bg-white/10 hover:text-white transition-colors"
          >
            <SkipBack className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => void togglePlayPause()}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-accent text-white shadow-glow hover:brightness-110 transition-all"
          >
            {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="ml-0.5 h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={() => void skipNext()}
            aria-label="Next track"
            className="flex h-8 w-8 items-center justify-center rounded-full text-slate-300 hover:bg-white/10 hover:text-white transition-colors"
          >
            <SkipForward className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={cycleRepeatMode}
            title={`Repeat: ${repeatMode}`}
            aria-label={`Repeat mode: ${repeatMode}`}
            className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors ${
              repeatMode !== 'off'
                ? 'bg-accent/20 text-accentGlow'
                : 'text-slate-400 hover:bg-white/10 hover:text-white'
            }`}
          >
            {repeatMode === 'one' ? (
              <Repeat1 className="h-3.5 w-3.5" />
            ) : (
              <Repeat className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={toggleMute}
            title={muted ? 'Unmute (M)' : 'Mute (M)'}
            aria-label={muted ? 'Unmute' : 'Mute'}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-slate-300 hover:bg-white/10 hover:text-white transition-colors"
          >
            <VolumeIcon className="h-3.5 w-3.5" />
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
            className="studio-range w-12 cursor-pointer"
          />
        </div>
      </div>
    </div>
  )
}
