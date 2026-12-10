import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent
} from 'react'
import {
  ArrowUp,
  Disc3,
  Gauge,
  KeyRound,
  Loader2,
  Maximize,
  Mic2,
  Minimize,
  Music2,
  Pause,
  Play,
  QrCode,
  Radio,
  Search,
  Sparkles,
  Users,
  Wand2,
  X
} from 'lucide-react'
import {
  findActiveLyricIndex,
  parseLrc,
  stripLrcTimestamps
} from '@shared/lrcParser'
import {
  DEFAULT_THEME_PALETTE,
  type AppearanceSettings,
  type LyricsLine,
  type PartyPlaybackSnapshot,
  type PartySessionState,
  type TrackLyricsRecord
} from '@shared/types'
import { ArtworkCover } from '@/components/common/ArtworkCover'
import { KeyBadge } from '@/components/common/KeyBadge'
import { SpectrumVisualizer } from '@/components/player/SpectrumVisualizer'
import { extractThemeFromArtworkUrl } from '@/theme/colorExtractor'
import { formatBpm, formatDuration, getArtworkUrl } from '@/utils/format'

type TvViewTab = 'now-playing' | 'lyrics'

const LYRICS_AUTO_SCROLL_PAUSE_MS = 4000
const PROGRESS_INTERPOLATION_MS = 150
const CHROME_IDLE_TIMEOUT_MS = 3000

const LYRICS_FADE_MASK_STYLE = {
  maskImage:
    'linear-gradient(to bottom, transparent 0%, black 14%, black 86%, transparent 100%)',
  WebkitMaskImage:
    'linear-gradient(to bottom, transparent 0%, black 14%, black 86%, transparent 100%)'
} as const

/**
 * Standalone Party Mode Big-Screen Display rendered inside its own Electron window (`#party-tv`),
 * synced over IPC so the host can drag it onto a second display or TV while managing DJ decks
 * and guest requests in the main PulseDeck window.
 */
export function PartyTvOverlay() {
  const [session, setSession] = useState<PartySessionState | null>(null)
  const [playback, setPlayback] = useState<PartyPlaybackSnapshot>({
    nowPlaying: null,
    upNext: []
  })
  const [appearance, setAppearance] = useState<Pick<
    AppearanceSettings,
    'dynamicThemeEnabled' | 'customAccentRgb' | 'customAccentGlowRgb' | 'reducedEffects'
  >>({
    dynamicThemeEnabled: true,
    customAccentRgb: DEFAULT_THEME_PALETTE.accentRgb,
    customAccentGlowRgb: DEFAULT_THEME_PALETTE.accentGlowRgb,
    reducedEffects: false
  })
  const [autoFetchLyrics, setAutoFetchLyrics] = useState(true)
  const [interpolatedTimeSec, setInterpolatedTimeSec] = useState(0)

  const [tvTab, setTvTab] = useState<TvViewTab>('now-playing')
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [isChromeIdle, setIsChromeIdle] = useState(false)

  // Lyrics state (loaded on demand when Lyrics tab is active)
  const [lyrics, setLyrics] = useState<TrackLyricsRecord | null>(null)
  const [lyricsLoading, setLyricsLoading] = useState(false)
  const [hasCheckedLyrics, setHasCheckedLyrics] = useState(false)
  const [autoScrollPaused, setAutoScrollPaused] = useState(false)

  const spectrumBinsRef = useRef<Uint8Array | null>(new Uint8Array(56))
  const lyricsSeqRef = useRef(0)
  const activeLyricRef = useRef<HTMLButtonElement | null>(null)
  const pauseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastScrolledKeyRef = useRef('')

  const reducedEffects = appearance.reducedEffects
  const nowPlaying = playback.nowPlaying
  const isPlaying = Boolean(nowPlaying?.isPlaying)
  const currentTrackId = nowPlaying?.trackId ?? null

  // 3-second idle timer to auto-hide top-right window chrome and bottom-left transport pill
  useEffect(() => {
    const resetIdleTimer = () => {
      setIsChromeIdle(false)
      if (idleTimerRef.current !== null) {
        clearTimeout(idleTimerRef.current)
      }
      idleTimerRef.current = setTimeout(() => {
        idleTimerRef.current = null
        setIsChromeIdle(true)
      }, CHROME_IDLE_TIMEOUT_MS)
    }

    resetIdleTimer()

    window.addEventListener('pointermove', resetIdleTimer, { passive: true })
    window.addEventListener('pointerdown', resetIdleTimer, { passive: true })
    window.addEventListener('keydown', resetIdleTimer)
    window.addEventListener('focusin', resetIdleTimer)
    window.addEventListener('wheel', resetIdleTimer, { passive: true })
    window.addEventListener('touchstart', resetIdleTimer, { passive: true })

    return () => {
      if (idleTimerRef.current !== null) {
        clearTimeout(idleTimerRef.current)
        idleTimerRef.current = null
      }
      window.removeEventListener('pointermove', resetIdleTimer)
      window.removeEventListener('pointerdown', resetIdleTimer)
      window.removeEventListener('keydown', resetIdleTimer)
      window.removeEventListener('focusin', resetIdleTimer)
      window.removeEventListener('wheel', resetIdleTimer)
      window.removeEventListener('touchstart', resetIdleTimer)
    }
  }, [])

  const clearScrollPauseTimer = useCallback(() => {
    if (pauseTimerRef.current !== null) {
      clearTimeout(pauseTimerRef.current)
      pauseTimerRef.current = null
    }
  }, [])

  const pauseAutoScrollTemporarily = useCallback(() => {
    clearScrollPauseTimer()
    lastScrolledKeyRef.current = ''
    setAutoScrollPaused(true)
    pauseTimerRef.current = setTimeout(() => {
      pauseTimerRef.current = null
      setAutoScrollPaused(false)
    }, LYRICS_AUTO_SCROLL_PAUSE_MS)
  }, [clearScrollPauseTimer])

  const closeTvWindow = useCallback(() => {
    if (typeof document !== 'undefined' && document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {})
    }
    void window.api.party.closeTvWindow()
  }, [])

  const toggleFullscreen = useCallback(async () => {
    if (typeof document === 'undefined') return
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen()
      } else {
        await document.documentElement.requestFullscreen()
      }
    } catch {
      // Ignore fullscreen permission errors
    }
  }, [])

  // Subscribe to initial state & live Main Process broadcasts
  useEffect(() => {
    let disposed = false

    void window.api.party
      .getState()
      .then((s) => {
        if (!disposed) setSession(s)
      })
      .catch(() => {})

    void window.api.party
      .getPlaybackSnapshot()
      .then((snap) => {
        if (!disposed && snap) {
          setPlayback(snap)
        }
      })
      .catch(() => {})

    void window.api.settings
      .getAll()
      .then((all) => {
        if (disposed) return
        setAppearance({
          dynamicThemeEnabled: all.appearance.dynamicThemeEnabled,
          customAccentRgb: all.appearance.customAccentRgb,
          customAccentGlowRgb: all.appearance.customAccentGlowRgb,
          reducedEffects: all.appearance.reducedEffects
        })
        setAutoFetchLyrics(all.library.autoFetchLyrics)
      })
      .catch(() => {})

    const unsubParty = window.api.events.onPartyState((nextState) => {
      if (!disposed) setSession(nextState)
    })

    const unsubPlayback = window.api.events.onPartyPlayback((snap) => {
      if (!disposed) setPlayback(snap)
    })

    const unsubSpectrum = window.api.events.onPartySpectrum((bins) => {
      if (disposed) return
      let target = spectrumBinsRef.current
      if (!target || target.length !== bins.length) {
        target = new Uint8Array(bins.length)
        spectrumBinsRef.current = target
      }
      for (let i = 0; i < bins.length; i++) {
        target[i] = bins[i] ?? 0
      }
    })

    return () => {
      disposed = true
      unsubParty()
      unsubPlayback()
      unsubSpectrum()
    }
  }, [])

  // Sync dynamic theme colors to album art in standalone TV window
  useEffect(() => {
    document.documentElement.classList.toggle('reduced-effects', reducedEffects)
  }, [reducedEffects])

  useEffect(() => {
    let cancelled = false
    const applyPalette = (accentRgb: string, glowRgb: string) => {
      const root = document.documentElement
      root.style.setProperty('--accent-rgb', accentRgb)
      root.style.setProperty('--accent-glow-rgb', glowRgb)
    }

    const artUrl = getArtworkUrl(nowPlaying?.artworkPath)
    if (!appearance.dynamicThemeEnabled || !artUrl) {
      applyPalette(appearance.customAccentRgb, appearance.customAccentGlowRgb)
      return
    }

    void extractThemeFromArtworkUrl(artUrl)
      .then((palette) => {
        if (cancelled) return
        applyPalette(palette.accentRgb, palette.accentGlowRgb)
      })
      .catch(() => {
        if (!cancelled) {
          applyPalette(appearance.customAccentRgb, appearance.customAccentGlowRgb)
        }
      })

    return () => {
      cancelled = true
    }
  }, [
    nowPlaying?.artworkPath,
    appearance.dynamicThemeEnabled,
    appearance.customAccentRgb,
    appearance.customAccentGlowRgb
  ])

  // Smoothly interpolate playback clock between IPC snapshots
  useEffect(() => {
    const computeTime = () => {
      if (!nowPlaying) return 0
      const base = Number.isFinite(nowPlaying.currentTime) ? nowPlaying.currentTime : 0
      const elapsed = nowPlaying.isPlaying
        ? base + Math.max(0, (Date.now() - nowPlaying.updatedAtMs) / 1000)
        : base
      if (nowPlaying.duration > 0) {
        return Math.min(nowPlaying.duration, Math.max(0, elapsed))
      }
      return Math.max(0, elapsed)
    }

    setInterpolatedTimeSec(computeTime())

    if (!nowPlaying?.isPlaying) return
    const timer = setInterval(() => {
      setInterpolatedTimeSec(computeTime())
    }, PROGRESS_INTERPOLATION_MS)
    return () => clearInterval(timer)
  }, [nowPlaying])

  // Track native browser fullscreen changes and exit fullscreen on unmount
  useEffect(() => {
    if (typeof document === 'undefined') return
    const syncFs = () => setIsFullscreen(Boolean(document.fullscreenElement))
    syncFs()
    document.addEventListener('fullscreenchange', syncFs)
    return () => {
      document.removeEventListener('fullscreenchange', syncFs)
      if (document.fullscreenElement) {
        void document.exitFullscreen().catch(() => {})
      }
    }
  }, [])

  // Keyboard shortcuts inside TV window: Esc exits fullscreen or closes TV window, L toggles Lyrics, Space toggles play/pause
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const tag = target?.tagName
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target?.isContentEditable
      ) {
        return
      }

      if (e.key === 'Escape') {
        e.preventDefault()
        if (document.fullscreenElement) {
          void document.exitFullscreen().catch(() => {})
        } else {
          closeTvWindow()
        }
      } else if (
        (e.key === 'l' || e.key === 'L') &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey
      ) {
        e.preventDefault()
        setTvTab((prev) => (prev === 'now-playing' ? 'lyrics' : 'now-playing'))
      } else if (e.code === 'Space' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault()
        window.api.party.sendTvCommand({ type: 'toggle-play-pause' })
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [closeTvWindow])

  useEffect(() => {
    return () => clearScrollPauseTimer()
  }, [clearScrollPauseTimer])

  const fetchLyrics = useCallback(
    async (trackId: number, options: { allowOnline: boolean; forceRefresh?: boolean }) => {
      const seq = ++lyricsSeqRef.current
      setLyricsLoading(true)
      try {
        const result = await window.api.lyrics.getForTrack(trackId, options)
        if (lyricsSeqRef.current !== seq) return
        setLyrics(result)
        setHasCheckedLyrics(true)
      } catch {
        if (lyricsSeqRef.current !== seq) return
        setLyrics(null)
        setHasCheckedLyrics(true)
      } finally {
        if (lyricsSeqRef.current === seq) {
          setLyricsLoading(false)
        }
      }
    },
    []
  )

  useEffect(() => {
    clearScrollPauseTimer()
    setAutoScrollPaused(false)
    lastScrolledKeyRef.current = ''

    if (tvTab !== 'lyrics') return

    if (currentTrackId === null) {
      lyricsSeqRef.current += 1
      setLyrics(null)
      setLyricsLoading(false)
      setHasCheckedLyrics(false)
      return
    }

    setLyrics(null)
    setHasCheckedLyrics(false)
    void fetchLyrics(currentTrackId, { allowOnline: autoFetchLyrics })
  }, [tvTab, currentTrackId, autoFetchLyrics, clearScrollPauseTimer, fetchLyrics])

  const parsedLines = useMemo<LyricsLine[]>(() => {
    if (!lyrics?.syncedLyrics) return []
    return parseLrc(lyrics.syncedLyrics)
  }, [lyrics?.syncedLyrics])

  const plainLyricsText = useMemo(() => {
    if (lyrics?.plainLyrics && lyrics.plainLyrics.trim().length > 0) {
      return lyrics.plainLyrics.trim()
    }
    if (lyrics?.syncedLyrics && parsedLines.length === 0) {
      return stripLrcTimestamps(lyrics.syncedLyrics).trim()
    }
    return ''
  }, [lyrics?.plainLyrics, lyrics?.syncedLyrics, parsedLines.length])

  const isSyncedLyrics = parsedLines.length > 0
  const isInstrumentalLyrics =
    Boolean(lyrics?.isInstrumental) && !isSyncedLyrics && plainLyricsText.length === 0

  const duration = nowPlaying?.duration ?? 0
  const currentTime = interpolatedTimeSec
  const progressPct =
    duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0
  const offsetMs = lyrics?.offsetMs ?? 0

  const activeLyricIndex = useMemo(() => {
    if (!isSyncedLyrics) return -1
    return findActiveLyricIndex(parsedLines, currentTime, offsetMs)
  }, [isSyncedLyrics, parsedLines, currentTime, offsetMs])

  useEffect(() => {
    if (
      tvTab !== 'lyrics' ||
      !isSyncedLyrics ||
      autoScrollPaused ||
      activeLyricIndex < 0
    ) {
      return
    }
    const key = `${currentTrackId ?? 'none'}:${activeLyricIndex}`
    if (lastScrolledKeyRef.current === key) return
    lastScrolledKeyRef.current = key
    activeLyricRef.current?.scrollIntoView({
      behavior: reducedEffects ? 'auto' : 'smooth',
      block: 'center'
    })
  }, [tvTab, isSyncedLyrics, autoScrollPaused, activeLyricIndex, currentTrackId, reducedEffects])

  const artworkUrl = getArtworkUrl(nowPlaying?.artworkPath)
  const connectedGuests = session?.connectedGuests ?? 0
  const votesByTrackId = session?.votesByTrackId ?? {}
  const requesterByTrackId = session?.requesterByTrackId ?? {}
  const currentRequester =
    nowPlaying?.trackId != null ? requesterByTrackId[nowPlaying.trackId] ?? null : null
  const currentVotes =
    nowPlaying?.trackId != null ? votesByTrackId[nowPlaying.trackId] ?? 0 : 0
  const upNextTopThree = playback.upNext.slice(0, 3)

  const handleTogglePlayPause = () => {
    window.api.party.sendTvCommand({ type: 'toggle-play-pause' })
  }

  const handleMixNext = () => {
    window.api.party.sendTvCommand({ type: 'mix-next' })
  }

  const handleProgressBarSeek = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (!nowPlaying || duration <= 0) return
    const rect = e.currentTarget.getBoundingClientRect()
    if (rect.width <= 0) return
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width))
    const timeSec = ratio * duration
    setInterpolatedTimeSec(timeSec)
    window.api.party.sendTvCommand({ type: 'seek', timeSec })
  }

  const handleProgressBarKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!nowPlaying || duration <= 0) return
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault()
      const delta = e.key === 'ArrowRight' ? 5 : -5
      const timeSec = Math.min(duration, Math.max(0, currentTime + delta))
      setInterpolatedTimeSec(timeSec)
      window.api.party.sendTvCommand({ type: 'seek', timeSec })
    }
  }

  const handleSeekLyricLine = (line: LyricsLine) => {
    clearScrollPauseTimer()
    setAutoScrollPaused(false)
    window.api.party.sendTvCommand({
      type: 'seek',
      timeSec: Math.max(0, line.timeSec - offsetMs / 1000)
    })
  }

  const handleResumeLyricSync = () => {
    clearScrollPauseTimer()
    setAutoScrollPaused(false)
    lastScrolledKeyRef.current = ''
    activeLyricRef.current?.scrollIntoView({
      behavior: reducedEffects ? 'auto' : 'smooth',
      block: 'center'
    })
  }

  return (
    <div
      className={`flex h-screen w-screen flex-col overflow-hidden bg-surface0 text-slate-100 select-none ${
        isChromeIdle ? 'cursor-none' : ''
      }`}
      aria-label="Party Mode TV Big-Screen Display"
    >
      {/* Ambient Blurred Album-Art Backdrop */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        {artworkUrl && !reducedEffects && (
          <img
            src={artworkUrl}
            alt=""
            aria-hidden="true"
            className="h-full w-full scale-110 object-cover opacity-35 blur-3xl saturate-150 transition-all duration-700"
          />
        )}
        <div
          className="absolute inset-0"
          style={{
            background: reducedEffects
              ? 'radial-gradient(circle at 20% 20%, rgb(var(--accent-rgb) / 0.14), transparent 55%), linear-gradient(145deg, #07080e 0%, #0b0d17 55%, #05060b 100%)'
              : 'radial-gradient(circle at 18% 22%, rgb(var(--accent-rgb) / 0.24), transparent 50%), radial-gradient(circle at 82% 80%, rgb(var(--accent-glow-rgb) / 0.18), transparent 48%), linear-gradient(145deg, rgba(6, 7, 13, 0.86) 0%, rgba(9, 11, 20, 0.78) 52%, rgba(5, 6, 11, 0.94) 100%)'
          }}
        />
      </div>

      {/* Top Bar */}
      <header className="relative z-10 flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] bg-surface1/95 px-6 py-4">
        {/* Live Party Indicator */}
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 text-sm font-bold tracking-wide text-white">
            <Radio className="h-5 w-5 text-accentGlow" />
            <span>PulseDeck Party</span>
          </div>

          <div
            className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1 text-xs font-bold tracking-wider shadow-sm ${
              session?.active
                ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200'
                : 'border-white/15 bg-white/10 text-slate-300'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                session?.active ? 'bg-emerald-400' : 'bg-slate-400'
              }`}
            />
            <span>{session?.active ? 'LIVE' : 'STANDBY'}</span>
            <span className="opacity-60">·</span>
            <span className="inline-flex items-center gap-1 font-semibold">
              <Users className="h-3.5 w-3.5" />
              {connectedGuests} {connectedGuests === 1 ? 'Guest' : 'Guests'}
            </span>
          </div>
        </div>

        {/* Center View Switcher: Now Playing / Lyrics */}
        <div className="inline-flex rounded-xl border border-white/10 bg-black/40 p-1">
          <button
            type="button"
            onClick={() => setTvTab('now-playing')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-1.5 text-xs font-semibold transition-all ${
              tvTab === 'now-playing'
                ? 'bg-accent text-white shadow-glow'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Now Playing</span>
          </button>
          <button
            type="button"
            onClick={() => setTvTab('lyrics')}
            title="Switch to Big-Screen Karaoke Lyrics (L)"
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-1.5 text-xs font-semibold transition-all ${
              tvTab === 'lyrics'
                ? 'bg-accent text-white shadow-glow'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <Mic2 className="h-3.5 w-3.5" />
            <span>Lyrics</span>
          </button>
        </div>

        {/* Right Window Controls — Auto-hide after 3s idle for clean broadcast TV presentation */}
        <div
          className={`flex items-center gap-2 transition-opacity duration-300 ${
            isChromeIdle ? 'opacity-0 pointer-events-none' : 'opacity-100'
          }`}
        >
          <button
            type="button"
            tabIndex={isChromeIdle ? -1 : 0}
            onClick={() => void toggleFullscreen()}
            title={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen (F11 / button)'}
            className="inline-flex h-9 items-center gap-2 rounded-xl border border-white/12 bg-white/[0.06] px-3.5 text-xs font-semibold text-slate-200 transition hover:bg-white/15 hover:text-white"
          >
            {isFullscreen ? (
              <>
                <Minimize className="h-4 w-4" />
                <span>Windowed</span>
              </>
            ) : (
              <>
                <Maximize className="h-4 w-4" />
                <span>Fullscreen</span>
              </>
            )}
          </button>

          <button
            type="button"
            tabIndex={isChromeIdle ? -1 : 0}
            onClick={closeTvWindow}
            title="Close TV Window (Esc)"
            className="inline-flex h-9 items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3.5 text-xs font-semibold text-white transition hover:bg-white/20"
          >
            <X className="h-4 w-4" />
            <span>Close TV</span>
            <kbd className="hidden rounded border border-white/15 bg-black/40 px-1.5 py-0.5 font-mono text-[11px] text-slate-300 sm:inline">
              Esc
            </kbd>
          </button>
        </div>
      </header>

      {/* Main Two-Column Big-Screen Layout */}
      <main className="relative z-10 flex min-h-0 flex-1 flex-col gap-6 overflow-hidden p-6 lg:flex-row lg:gap-8 lg:p-8 xl:p-10">
        {/* Left / Center Stage: Now Playing Hero OR Full-Bleed Karaoke Lyrics */}
        <section className="relative flex min-h-0 flex-1 flex-col justify-between overflow-hidden">
          {tvTab === 'now-playing' ? (
            <div className="flex min-h-0 flex-1 flex-col justify-between gap-6">
              {/* Hero Artwork + Metadata */}
              <div className="flex flex-1 flex-col items-center justify-center gap-8 md:flex-row md:items-center lg:gap-10">
                <div className="relative shrink-0">
                  {!reducedEffects && (
                    <div
                      className="absolute -inset-6 rounded-[2rem] opacity-55 blur-3xl transition-opacity duration-700"
                      style={{
                        background:
                          'radial-gradient(circle, rgb(var(--accent-rgb) / 0.72), rgb(var(--accent-glow-rgb) / 0.35), transparent 72%)'
                      }}
                    />
                  )}
                  <ArtworkCover
                    artworkPath={nowPlaying?.artworkPath}
                    alt={nowPlaying?.album || 'Now Playing'}
                    className="relative h-56 w-56 shadow-[0_24px_70px_-15px_rgba(0,0,0,0.85)] ring-1 ring-white/15 md:h-64 md:w-64 lg:h-72 lg:w-72 xl:h-80 xl:w-80"
                    iconClassName="h-24 w-24"
                    roundedClassName="rounded-3xl"
                  />
                </div>

                <div className="min-w-0 flex-1 text-center md:text-left">
                  <div className="flex flex-wrap items-center justify-center gap-2 md:justify-start">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/40 bg-accent/20 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.16em] text-accentGlow">
                      <Disc3
                        className={`h-3.5 w-3.5 ${
                          isPlaying && !reducedEffects ? 'animate-spin' : ''
                        }`}
                      />
                      <span>{isPlaying ? 'Now Playing' : nowPlaying ? 'Paused' : 'Standby'}</span>
                    </span>

                    {currentRequester && (
                      <span className="inline-flex items-center rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-semibold text-slate-100">
                        Requested by @{currentRequester}
                      </span>
                    )}

                    {currentVotes > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-accent/40 bg-accent/15 px-3 py-1 font-mono text-xs font-bold text-white">
                        <ArrowUp className="h-3.5 w-3.5 text-accentGlow" />
                        {currentVotes}
                      </span>
                    )}
                  </div>

                  <h1 className="mt-4 line-clamp-2 text-3xl font-extrabold tracking-tight text-white drop-shadow-sm md:text-4xl lg:text-5xl xl:text-[3.25rem] xl:leading-[1.12]">
                    {nowPlaying?.title ?? 'Ready to Play'}
                  </h1>

                  <p className="mt-2.5 truncate text-xl font-semibold text-slate-200 lg:text-2xl xl:text-3xl">
                    {nowPlaying?.artist ?? 'Scan the QR code to start requesting songs'}
                  </p>

                  {nowPlaying?.album && (
                    <p className="mt-1.5 truncate text-sm font-medium text-slate-400 lg:text-base">
                      {nowPlaying.album}
                    </p>
                  )}

                  {/* BPM + Camelot Key Badges */}
                  {nowPlaying && (
                    <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5 md:justify-start">
                      <span className="inline-flex items-center gap-2 rounded-xl border border-white/12 bg-white/[0.06] px-3.5 py-1.5 font-mono text-sm font-semibold text-slate-100">
                        <Gauge className="h-4 w-4 text-accentGlow" />
                        <span>{formatBpm(nowPlaying.bpm)} BPM</span>
                      </span>

                      <KeyBadge
                        camelotKey={nowPlaying.camelotKey}
                        showMusicalName
                        size="md"
                        className="!rounded-xl !px-3.5 !py-1.5 !text-sm"
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* Clickable Progress Bar + Live Spectrum Visualizer */}
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <div
                    role="slider"
                    tabIndex={duration > 0 ? 0 : -1}
                    aria-label="Seek playback position"
                    aria-valuemin={0}
                    aria-valuemax={Math.round(duration)}
                    aria-valuenow={Math.round(currentTime)}
                    aria-valuetext={`${formatDuration(currentTime)} of ${formatDuration(duration)}`}
                    onClick={handleProgressBarSeek}
                    onKeyDown={handleProgressBarKeyDown}
                    title={duration > 0 ? 'Click to seek' : undefined}
                    className={`group rounded-full py-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${duration > 0 ? 'cursor-pointer' : ''}`}
                  >
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/12 ring-1 ring-white/[0.06] transition-all group-hover:h-3 group-hover:bg-white/20">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-accent via-accentGlow to-white/95 transition-[width] duration-150 ease-linear"
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-between font-mono text-xs font-medium tabular-nums text-slate-300">
                    <span>{formatDuration(currentTime)}</span>
                    <span>{formatDuration(duration)}</span>
                  </div>
                </div>

                {/* Live Spectrum Visualizer fed via IPC */}
                <div className="overflow-hidden rounded-3xl border border-white/[0.1] bg-surface2 px-5 py-4 shadow-2xl">
                  <SpectrumVisualizer
                    height={124}
                    barCount={72}
                    externalBinsRef={spectrumBinsRef}
                    externalIsPlaying={isPlaying}
                  />
                </div>
              </div>
            </div>
          ) : (
            /* Apple Music Sing–Style Full-Bleed Big-Screen Karaoke Lyrics Stage */
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <div className="flex shrink-0 items-center justify-between gap-4 border-b border-white/[0.08] pb-3.5">
                <div className="flex min-w-0 items-center gap-3.5">
                  <ArtworkCover
                    artworkPath={nowPlaying?.artworkPath}
                    alt={nowPlaying?.album || 'Now Playing'}
                    className="h-14 w-14 shadow-lg"
                    iconClassName="h-6 w-6"
                    roundedClassName="rounded-xl"
                  />
                  <div className="min-w-0">
                    <div className="truncate text-lg font-bold text-white">
                      {nowPlaying?.title ?? 'No Track Playing'}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-sm text-slate-300">
                      <span className="truncate">{nowPlaying?.artist ?? ''}</span>
                      {currentRequester && (
                        <span className="text-xs font-semibold text-accentGlow">
                          · @{currentRequester}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="hidden shrink-0 items-center gap-3 sm:flex">
                  {nowPlaying?.bpm && (
                    <span className="rounded-lg border border-white/12 bg-white/[0.05] px-2.5 py-1 font-mono text-xs text-slate-200">
                      {formatBpm(nowPlaying.bpm)} BPM
                    </span>
                  )}
                  {nowPlaying?.camelotKey && (
                    <KeyBadge camelotKey={nowPlaying.camelotKey} size="sm" />
                  )}
                  <span className="font-mono text-xs tabular-nums text-slate-300">
                    {formatDuration(currentTime)} / {formatDuration(duration)}
                  </span>
                </div>
              </div>

              {/* Full-Bleed Karaoke Lyrics Viewport (zero outer box-in-box borders) */}
              <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
                {!nowPlaying ? (
                  <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
                    <Mic2 className="h-12 w-12 text-slate-400" />
                    <p className="text-xl font-bold text-white">No Track Playing</p>
                    <p className="text-sm text-slate-400">
                      Start playing a song to display big-screen synced lyrics.
                    </p>
                  </div>
                ) : lyricsLoading && !isSyncedLyrics && plainLyricsText.length === 0 ? (
                  <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
                    <Loader2 className="h-10 w-10 animate-spin text-accentGlow" />
                    <div>
                      <p className="text-lg font-bold text-white">Loading Lyrics</p>
                      <p className="mt-1 text-sm text-slate-400">
                        Checking embedded tags, local files, and LRCLIB...
                      </p>
                    </div>
                  </div>
                ) : isInstrumentalLyrics ? (
                  <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
                    <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-accent/35 bg-accent/15 text-accentGlow shadow-glow">
                      <Music2 className="h-8 w-8" />
                    </div>
                    <div>
                      <span className="rounded-full border border-accent/35 bg-accent/15 px-3 py-1 text-xs font-bold uppercase tracking-wider text-accentGlow">
                        Instrumental
                      </span>
                      <p className="mt-3 text-xl font-bold text-white">No Spoken Vocals</p>
                      <p className="mt-1 text-sm text-slate-400">
                        Enjoy the beat — switch back to Now Playing for the live spectrum visualizer.
                      </p>
                    </div>
                  </div>
                ) : isSyncedLyrics ? (
                  <>
                    <div
                      onWheel={pauseAutoScrollTemporarily}
                      onTouchMove={pauseAutoScrollTemporarily}
                      style={LYRICS_FADE_MASK_STYLE}
                      className="flex-1 overflow-y-auto overflow-x-hidden px-4 py-28 sm:px-8"
                    >
                      <div className="mx-auto flex max-w-4xl flex-col items-start gap-7 text-left">
                        {parsedLines.map((line, index) => {
                          const isActive = index === activeLyricIndex
                          const isPast = activeLyricIndex !== -1 && index < activeLyricIndex
                          return (
                            <button
                              key={`${line.timeSec}-${index}`}
                              ref={isActive ? activeLyricRef : undefined}
                              type="button"
                              onClick={() => handleSeekLyricLine(line)}
                              className={`w-full origin-left py-1 text-left text-2xl font-extrabold leading-tight tracking-tight transition-[color,opacity,transform] duration-300 ease-out cursor-pointer lg:text-4xl lg:leading-[1.18] ${
                                isActive
                                  ? 'scale-100 text-white'
                                  : isPast
                                    ? 'scale-[0.94] text-white/30 hover:text-white/75'
                                    : 'scale-[0.94] text-white/50 hover:text-white/90'
                              }`}
                            >
                              {line.text}
                            </button>
                          )
                        })}
                      </div>
                    </div>

                    {autoScrollPaused && (
                      <button
                        type="button"
                        onClick={handleResumeLyricSync}
                        className="absolute bottom-6 left-1/2 z-10 -translate-x-1/2 inline-flex items-center gap-2 rounded-full border border-accentGlow/45 bg-accent/95 px-4 py-2 text-xs font-bold text-white shadow-glow transition hover:brightness-110"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>Sync to Playback</span>
                      </button>
                    )}
                  </>
                ) : plainLyricsText.length > 0 ? (
                  <div
                    style={LYRICS_FADE_MASK_STYLE}
                    className="flex-1 overflow-y-auto px-4 py-12 sm:px-8"
                  >
                    <div className="mx-auto max-w-3xl text-left">
                      <span className="mb-6 inline-flex items-center rounded-full border border-white/12 bg-white/[0.06] px-3.5 py-1 text-xs font-medium text-slate-300">
                        Static Lyrics
                      </span>
                      <p className="whitespace-pre-wrap text-2xl font-semibold leading-relaxed text-white/90 lg:text-3xl lg:leading-relaxed">
                        {plainLyricsText}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
                    <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.05] text-slate-400">
                      <Mic2 className="h-8 w-8" />
                    </div>
                    <div>
                      <p className="text-xl font-bold text-white">
                        {hasCheckedLyrics ? 'No Lyrics Found' : 'Lyrics Unavailable'}
                      </p>
                      <p className="mt-1.5 max-w-md text-sm text-slate-400">
                        No synced or static lyrics were matched for &ldquo;{nowPlaying.title}&rdquo;.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={lyricsLoading}
                      onClick={() =>
                        void fetchLyrics(nowPlaying.trackId, {
                          allowOnline: true,
                          forceRefresh: true
                        })
                      }
                      className="inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-white shadow-glow transition hover:brightness-110 disabled:opacity-50"
                    >
                      <Search className="h-3.5 w-3.5" />
                      <span>Search Online (LRCLIB)</span>
                    </button>
                  </div>
                )}

                <div
                  role="slider"
                  tabIndex={duration > 0 ? 0 : -1}
                  aria-label="Seek playback position"
                  aria-valuemin={0}
                  aria-valuemax={Math.round(duration)}
                  aria-valuenow={Math.round(currentTime)}
                  aria-valuetext={`${formatDuration(currentTime)} of ${formatDuration(duration)}`}
                  onClick={handleProgressBarSeek}
                  onKeyDown={handleProgressBarKeyDown}
                  title={duration > 0 ? 'Click to seek' : undefined}
                  className={`group shrink-0 rounded-full py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${duration > 0 ? 'cursor-pointer' : ''}`}
                >
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/12 transition-all group-hover:h-2.5">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-accent to-accentGlow transition-[width] duration-150 ease-linear"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Bottom-Left Host Transport Pill — Auto-hides smoothly when idle */}
          <div
            className={`mt-4 flex shrink-0 items-center justify-start transition-opacity duration-300 ${
              isChromeIdle ? 'opacity-0 pointer-events-none' : 'opacity-100'
            }`}
          >
            <div className="inline-flex items-center gap-2 rounded-2xl border border-white/12 bg-surface2/95 p-1.5">
              <button
                type="button"
                tabIndex={isChromeIdle ? -1 : 0}
                onClick={handleTogglePlayPause}
                title={isPlaying ? 'Pause' : 'Play'}
                aria-label={isPlaying ? 'Pause playback' : 'Resume playback'}
                className="inline-flex h-9 items-center gap-2 rounded-xl bg-accent px-3.5 text-xs font-semibold text-white shadow-glow transition hover:brightness-110"
              >
                {isPlaying ? (
                  <>
                    <Pause className="h-4 w-4" />
                    <span>Pause</span>
                  </>
                ) : (
                  <>
                    <Play className="h-4 w-4 fill-current" />
                    <span>Play</span>
                  </>
                )}
              </button>

              <button
                type="button"
                tabIndex={isChromeIdle ? -1 : 0}
                onClick={handleMixNext}
                title="Mix to next track"
                className="inline-flex h-9 items-center gap-2 rounded-xl border border-white/12 bg-white/[0.06] px-3.5 text-xs font-semibold text-slate-100 transition hover:bg-white/15"
              >
                <Wand2 className="h-4 w-4 text-accentGlow" />
                <span>Mix Next</span>
              </button>
            </div>
          </div>
        </section>

        {/* Right Column: Scan to Join QR Card + Flattened 10-Foot Up Next List */}
        <aside className="flex w-full shrink-0 flex-col gap-5 lg:w-[360px] xl:w-[400px]">
          <div className="flex flex-col items-center rounded-3xl border border-white/[0.1] bg-surface2 p-5 text-center">
            <div className="flex w-full items-center justify-between">
              <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.16em] text-accentGlow">
                <QrCode className="h-4 w-4" />
                <span>Scan to Join</span>
              </div>
              <span className="rounded-full border border-white/10 bg-white/[0.06] px-2.5 py-0.5 text-[11px] font-medium text-slate-300">
                Request &amp; Vote
              </span>
            </div>

            {session?.qrSvgDataUrl ? (
              <div className="mt-4 rounded-2xl bg-white p-3.5 shadow-2xl ring-4 ring-white/10">
                <img
                  src={session.qrSvgDataUrl}
                  alt="Scan to join PulseDeck Party Mode"
                  className="h-44 w-44 select-none xl:h-52 xl:w-52"
                />
              </div>
            ) : (
              <div className="mt-4 flex h-44 w-44 items-center justify-center rounded-2xl border border-dashed border-white/15 bg-black/30 text-xs text-slate-400">
                QR Unavailable
              </div>
            )}

            <div className="mt-4 w-full">
              {session?.settings.requirePin ? (
                <div className="inline-flex items-center justify-center gap-2.5 rounded-2xl border border-accent/45 bg-accent/15 px-5 py-2 font-mono text-xl font-extrabold tracking-[0.18em] text-white shadow-glow">
                  <KeyRound className="h-5 w-5 text-accentGlow" />
                  <span>PIN: {session.pin}</span>
                </div>
              ) : (
                <div className="inline-flex items-center justify-center rounded-2xl border border-emerald-400/30 bg-emerald-500/15 px-4 py-1.5 text-sm font-bold text-emerald-200">
                  Open Room · No PIN
                </div>
              )}
            </div>

            {session?.primaryUrl && (
              <div className="mt-3 w-full truncate rounded-xl border border-white/10 bg-black/40 px-3.5 py-2 font-mono text-xs font-medium text-slate-200">
                {session.primaryUrl}
              </div>
            )}
          </div>

          <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-3xl border border-white/[0.1] bg-surface2 p-5">
            <div className="mb-3 flex items-center justify-between border-b border-white/[0.08] pb-3">
              <h2 className="text-xs font-bold uppercase tracking-[0.16em] text-slate-200">
                Up Next
              </h2>
              <span className="rounded-full border border-white/10 bg-white/[0.06] px-2.5 py-0.5 text-[11px] font-semibold text-slate-300">
                Top {Math.min(3, upNextTopThree.length)}
              </span>
            </div>

            {upNextTopThree.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-white/10 bg-black/20 px-4 py-6 text-center">
                <p className="text-sm font-semibold text-slate-300">Queue is open</p>
                <p className="mt-1 text-xs text-slate-400">
                  Scan the QR code to request and upvote the next tracks!
                </p>
              </div>
            ) : (
              <div className="flex flex-1 flex-col justify-center divide-y divide-white/[0.08]">
                {upNextTopThree.map((item, idx) => {
                  const requester = requesterByTrackId[item.trackId] ?? null
                  const votes = votesByTrackId[item.trackId] ?? 0
                  return (
                    <div
                      key={`${item.trackId}-${idx}`}
                      className="flex items-center gap-3.5 py-3.5 first:pt-1 last:pb-1"
                    >
                      <span
                        className={`w-6 shrink-0 font-mono text-sm font-extrabold ${
                          idx === 0 ? 'text-accentGlow' : 'text-slate-400'
                        }`}
                      >
                        #{idx + 1}
                      </span>

                      <ArtworkCover
                        artworkPath={item.artworkPath}
                        alt={item.album || item.title}
                        className="h-12 w-12 shrink-0"
                        iconClassName="h-5 w-5"
                        roundedClassName="rounded-xl"
                      />

                      <div className="min-w-0 flex-1">
                        <div className="truncate text-base font-bold text-white">
                          {item.title}
                        </div>
                        <div className="mt-0.5 truncate text-xs font-medium text-slate-300">
                          {item.artist}
                        </div>
                        {requester && (
                          <div className="mt-0.5 truncate text-xs font-semibold text-accentGlow">
                            @{requester}
                          </div>
                        )}
                      </div>

                      {votes > 0 && (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-white/15 bg-white/[0.08] px-2.5 py-1 font-mono text-xs font-bold text-white">
                          <span className="text-accentGlow">▲</span>
                          <span>{votes}</span>
                        </span>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </aside>
      </main>
    </div>
  )
}
