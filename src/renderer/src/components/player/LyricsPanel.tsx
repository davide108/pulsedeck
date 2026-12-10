import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent
} from 'react'
import {
  Edit3,
  FileUp,
  Loader2,
  Mic2,
  MoreHorizontal,
  Music2,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Trash2,
  X
} from 'lucide-react'
import {
  findActiveLyricIndex,
  isSyncedLrc,
  parseLrc,
  stripLrcTimestamps
} from '@shared/lrcParser'
import type {
  LyricsFetchOptions,
  LyricsLine,
  LyricsSource,
  TrackLyricsRecord
} from '@shared/types'
import { usePlayerStore } from '@/store/usePlayerStore'
import { formatDuration } from '@/utils/format'

const OFFSET_MIN_MS = -15000
const OFFSET_MAX_MS = 15000
const OFFSET_STEP_MS = 500
const AUTO_SCROLL_PAUSE_MS = 4000

const STAGE_FADE_MASK_STYLE = {
  maskImage: 'linear-gradient(to bottom, transparent 0%, black 10%, black 90%, transparent 100%)',
  WebkitMaskImage:
    'linear-gradient(to bottom, transparent 0%, black 10%, black 90%, transparent 100%)'
} as const

function formatSourceLabel(source: LyricsSource): string {
  switch (source) {
    case 'lrclib':
      return 'LRCLIB'
    case 'sidecar':
      return 'Local File'
    case 'embedded':
      return 'Embedded'
    case 'user':
      return 'Imported'
  }
}

function formatOffsetSeconds(offsetMs: number): string {
  const sec = offsetMs / 1000
  if (Math.abs(sec) < 0.05) {
    return '+0.0s'
  }
  const sign = sec > 0 ? '+' : ''
  return `${sign}${sec.toFixed(1)}s`
}

function getLyricsScrollBehavior(reducedEffects: boolean): ScrollBehavior {
  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  return reducedEffects || prefersReducedMotion ? 'auto' : 'smooth'
}

interface LyricsPanelProps {
  compact?: boolean
  embedded?: boolean
}

export function LyricsPanel({ compact = false, embedded = false }: LyricsPanelProps) {
  const activeTrack = usePlayerStore((s) => s.activeTrack)
  const telemetry = usePlayerStore((s) => s.telemetry)
  const seek = usePlayerStore((s) => s.seek)
  const autoFetchLyrics = usePlayerStore((s) => s.librarySettings.autoFetchLyrics)
  const reducedEffects = usePlayerStore((s) => s.appearanceSettings.reducedEffects)
  const pushToast = usePlayerStore((s) => s.pushToast)

  const [lyrics, setLyrics] = useState<TrackLyricsRecord | null>(null)
  const [loading, setLoading] = useState(false)
  const [busyAction, setBusyAction] = useState<'import' | 'save' | 'clear' | 'offset' | null>(null)
  const [hasCheckedTrack, setHasCheckedTrack] = useState(false)

  const [showCustomSearch, setShowCustomSearch] = useState(false)
  const [showManageMenu, setShowManageMenu] = useState(false)
  const [customTitle, setCustomTitle] = useState('')
  const [customArtist, setCustomArtist] = useState('')

  const [isEditing, setIsEditing] = useState(false)
  const [draftText, setDraftText] = useState('')
  const [autoScrollPaused, setAutoScrollPaused] = useState(false)

  const requestSeqRef = useRef(0)
  const activeTrackIdRef = useRef<number | null>(activeTrack?.id ?? null)
  const offsetMsRef = useRef(0)
  const scrollContainerRef = useRef<HTMLDivElement | null>(null)
  const activeLineRef = useRef<HTMLButtonElement | null>(null)
  const manageMenuRef = useRef<HTMLDivElement | null>(null)
  const pauseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastScrolledKeyRef = useRef<string>('')

  activeTrackIdRef.current = activeTrack?.id ?? null
  offsetMsRef.current = lyrics?.offsetMs ?? 0

  const clearPauseTimer = useCallback(() => {
    if (pauseTimerRef.current !== null) {
      clearTimeout(pauseTimerRef.current)
      pauseTimerRef.current = null
    }
  }, [])

  const pauseAutoScrollTemporarily = useCallback(() => {
    clearPauseTimer()
    lastScrolledKeyRef.current = ''
    setAutoScrollPaused(true)
    pauseTimerRef.current = setTimeout(() => {
      pauseTimerRef.current = null
      setAutoScrollPaused(false)
    }, AUTO_SCROLL_PAUSE_MS)
  }, [clearPauseTimer])

  useEffect(() => {
    return () => {
      clearPauseTimer()
    }
  }, [clearPauseTimer])

  // Close Manage Lyrics popover on outside pointerdown or Escape
  useEffect(() => {
    if (!showManageMenu) return

    const handlePointerDown = (event: globalThis.PointerEvent) => {
      if (manageMenuRef.current && !manageMenuRef.current.contains(event.target as Node)) {
        setShowManageMenu(false)
      }
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        setShowManageMenu(false)
      }
    }

    window.addEventListener('pointerdown', handlePointerDown)
    window.addEventListener('keydown', handleKeyDown, true)
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown)
      window.removeEventListener('keydown', handleKeyDown, true)
    }
  }, [showManageMenu])

  const fetchLyricsForTrack = useCallback(
    async (trackId: number, options: LyricsFetchOptions, notifyWhenMissing: boolean) => {
      const seq = ++requestSeqRef.current
      setLoading(true)
      try {
        const result = await window.api.lyrics.getForTrack(trackId, options)
        if (requestSeqRef.current !== seq) return null
        setLyrics(result)
        setHasCheckedTrack(true)
        if (!result && notifyWhenMissing) {
          pushToast({
            type: 'info',
            title: 'Lyrics Not Found',
            message: 'No matching lyrics found on LRCLIB. Try Search Lyrics or import an .lrc file.'
          })
        }
        return result
      } catch (err) {
        if (requestSeqRef.current !== seq) return null
        setHasCheckedTrack(true)
        if (notifyWhenMissing) {
          pushToast({
            type: 'error',
            title: 'Lyrics Lookup Failed',
            message: err instanceof Error ? err.message : 'Unable to fetch lyrics.'
          })
        }
        return null
      } finally {
        if (requestSeqRef.current === seq) {
          setLoading(false)
        }
      }
    },
    [pushToast]
  )

  // Fetch cached/local/online lyrics whenever active track changes
  useEffect(() => {
    clearPauseTimer()
    setAutoScrollPaused(false)
    setIsEditing(false)
    setShowCustomSearch(false)
    setShowManageMenu(false)
    setHasCheckedTrack(false)
    lastScrolledKeyRef.current = ''

    if (!activeTrack) {
      requestSeqRef.current += 1
      setLyrics(null)
      setLoading(false)
      setCustomTitle('')
      setCustomArtist('')
      return
    }

    setLyrics(null)
    setCustomTitle(activeTrack.title)
    setCustomArtist(activeTrack.artist)

    const allowOnline = usePlayerStore.getState().librarySettings.autoFetchLyrics
    void fetchLyricsForTrack(activeTrack.id, { allowOnline }, false)
  }, [activeTrack?.id, clearPauseTimer, fetchLyricsForTrack])

  const parsedLines = useMemo<LyricsLine[]>(() => {
    if (!lyrics?.syncedLyrics) return []
    return parseLrc(lyrics.syncedLyrics)
  }, [lyrics?.syncedLyrics])

  const plainText = useMemo(() => {
    if (lyrics?.plainLyrics && lyrics.plainLyrics.trim().length > 0) {
      return lyrics.plainLyrics.trim()
    }
    if (lyrics?.syncedLyrics && parsedLines.length === 0) {
      return stripLrcTimestamps(lyrics.syncedLyrics).trim()
    }
    return ''
  }, [lyrics?.plainLyrics, lyrics?.syncedLyrics, parsedLines.length])

  const isSyncedMode = parsedLines.length > 0
  const isInstrumentalMode =
    Boolean(lyrics?.isInstrumental) && !isSyncedMode && plainText.length === 0
  const hasDisplayableLyrics = isSyncedMode || plainText.length > 0 || isInstrumentalMode

  const activeDeck = telemetry.decks[telemetry.activeDeckId]
  const currentTime = activeDeck.currentTime || 0
  const offsetMs = lyrics?.offsetMs ?? 0

  const activeIndex = useMemo(() => {
    if (!isSyncedMode) return -1
    return findActiveLyricIndex(parsedLines, currentTime, offsetMs)
  }, [isSyncedMode, parsedLines, currentTime, offsetMs])

  // Smoothly auto-scroll active line to center unless user manually paused scrolling
  useEffect(() => {
    if (!isSyncedMode || isEditing || autoScrollPaused || activeIndex < 0) return
    const scrollKey = `${activeTrack?.id ?? 'none'}:${activeIndex}`
    if (lastScrolledKeyRef.current === scrollKey) return
    lastScrolledKeyRef.current = scrollKey
    activeLineRef.current?.scrollIntoView({
      behavior: getLyricsScrollBehavior(reducedEffects),
      block: 'center'
    })
  }, [activeTrack?.id, activeIndex, autoScrollPaused, isEditing, isSyncedMode, reducedEffects])

  const sourceBadge = useMemo(() => {
    if (!lyrics) return null
    const mode = isSyncedMode ? 'Synced' : isInstrumentalMode ? 'Instrumental' : 'Static'
    return `${mode} · ${formatSourceLabel(lyrics.source)}`
  }, [lyrics, isSyncedMode, isInstrumentalMode])

  const draftDetectedSynced = useMemo(() => isSyncedLrc(draftText), [draftText])

  const handleRefetchOnline = () => {
    if (!activeTrack || loading) return
    setShowManageMenu(false)
    void fetchLyricsForTrack(activeTrack.id, { forceRefresh: true, allowOnline: true }, true)
  }

  const handleCustomSearchSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!activeTrack || loading) return
    const title = customTitle.trim()
    const artist = customArtist.trim()
    if (!title) {
      pushToast({
        type: 'info',
        title: 'Title Required',
        message: 'Enter a song title before searching LRCLIB.'
      })
      return
    }
    const found = await fetchLyricsForTrack(
      activeTrack.id,
      {
        forceRefresh: true,
        allowOnline: true,
        customTitle: title,
        customArtist: artist
      },
      true
    )
    if (found) {
      setShowCustomSearch(false)
    }
  }

  const handleImportFile = async () => {
    if (!activeTrack || busyAction) return
    setShowManageMenu(false)
    const trackId = activeTrack.id
    const seq = ++requestSeqRef.current
    setBusyAction('import')
    try {
      const imported = await window.api.lyrics.importFile(trackId)
      if (requestSeqRef.current !== seq || activeTrackIdRef.current !== trackId) return
      if (imported) {
        setLyrics(imported)
        setIsEditing(false)
        setShowCustomSearch(false)
        setHasCheckedTrack(true)
        pushToast({
          type: 'info',
          title: 'Lyrics Imported',
          message: isSyncedLrc(imported.syncedLyrics)
            ? 'Imported synced LRC timestamps for this track.'
            : 'Imported plain text lyrics for this track.'
        })
      }
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Import Failed',
        message: err instanceof Error ? err.message : 'Could not import lyrics file.'
      })
    } finally {
      setBusyAction(null)
    }
  }

  const handleOpenEditor = () => {
    setDraftText(lyrics?.syncedLyrics ?? lyrics?.plainLyrics ?? '')
    setShowCustomSearch(false)
    setShowManageMenu(false)
    setIsEditing(true)
  }

  const handleSaveDraft = async () => {
    if (!activeTrack || busyAction) return
    const trimmed = draftText.trim()
    if (!trimmed) return

    const trackId = activeTrack.id
    const seq = ++requestSeqRef.current
    setBusyAction('save')
    try {
      const synced = isSyncedLrc(trimmed)
      const saved = await window.api.lyrics.save({
        trackId,
        syncedLyrics: synced ? trimmed : null,
        plainLyrics: synced ? stripLrcTimestamps(trimmed) || null : trimmed,
        source: 'user',
        isInstrumental: false,
        offsetMs: lyrics?.offsetMs ?? 0
      })
      if (requestSeqRef.current !== seq || activeTrackIdRef.current !== trackId) return
      setLyrics(saved)
      setIsEditing(false)
      setHasCheckedTrack(true)
      pushToast({
        type: 'info',
        title: 'Lyrics Saved',
        message: synced ? 'Saved as synced LRC lyrics.' : 'Saved as static lyrics.'
      })
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Save Failed',
        message: err instanceof Error ? err.message : 'Unable to save lyrics.'
      })
    } finally {
      setBusyAction(null)
    }
  }

  const handleClearLyrics = async () => {
    if (!activeTrack || !lyrics || busyAction) return
    setShowManageMenu(false)
    const trackId = activeTrack.id
    const seq = ++requestSeqRef.current
    setBusyAction('clear')
    try {
      await window.api.lyrics.delete(trackId)
      if (requestSeqRef.current !== seq || activeTrackIdRef.current !== trackId) return
      setLyrics(null)
      setIsEditing(false)
      pushToast({
        type: 'info',
        title: 'Lyrics Cleared',
        message: `Removed lyrics for "${activeTrack.title}".`
      })
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Clear Failed',
        message: err instanceof Error ? err.message : 'Unable to clear lyrics.'
      })
    } finally {
      setBusyAction(null)
    }
  }

  const handleUpdateOffset = async (nextOffsetMs: number) => {
    if (!activeTrack || !lyrics) return
    const trackId = activeTrack.id
    const clamped = Math.max(OFFSET_MIN_MS, Math.min(OFFSET_MAX_MS, Math.round(nextOffsetMs)))
    offsetMsRef.current = clamped
    setLyrics((prev) => (prev ? { ...prev, offsetMs: clamped } : prev))
    try {
      const updated = await window.api.lyrics.updateOffset(trackId, clamped)
      if (activeTrackIdRef.current !== trackId) return
      if (updated) {
        setLyrics(updated)
      }
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Offset Update Failed',
        message: err instanceof Error ? err.message : 'Could not update lyric timing offset.'
      })
    }
  }

  const handleSeekLine = (line: LyricsLine) => {
    clearPauseTimer()
    setAutoScrollPaused(false)
    seek(Math.max(0, line.timeSec - offsetMs / 1000))
  }

  const handleResumeAutoScroll = () => {
    clearPauseTimer()
    setAutoScrollPaused(false)
    lastScrolledKeyRef.current = ''
    activeLineRef.current?.scrollIntoView({
      behavior: getLyricsScrollBehavior(reducedEffects),
      block: 'center'
    })
  }

  const handleContainerPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.target === e.currentTarget) {
      pauseAutoScrollTemporarily()
    }
  }

  if (!activeTrack) {
    if (embedded) {
      return (
        <div className="flex flex-1 flex-col items-start justify-center p-2 text-left">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            <Mic2 className="h-3.5 w-3.5 text-accentGlow" />
            <span>Lyrics</span>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Play a track to load synced lyrics or search LRCLIB.
          </p>
        </div>
      )
    }

    return (
      <div
        className={`mx-auto flex h-full max-w-2xl flex-col items-start justify-center ${
          compact ? 'p-4' : 'p-6'
        }`}
      >
        <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
          <Mic2 className="h-4 w-4 text-accentGlow" />
          <span>Lyrics Stage</span>
        </div>
        <h2
          className={`mt-2 font-bold tracking-tight text-white ${
            compact ? 'text-lg' : 'text-xl'
          }`}
        >
          No Track Playing
        </h2>
        <p className="mt-1.5 max-w-md text-xs text-slate-400">
          Select and play a song from your library to read synced timestamps, search LRCLIB, or
          import local `.lrc` lyrics.
        </p>
      </div>
    )
  }

  return (
    <div
      className={
        compact
          ? 'flex h-full min-h-0 w-full flex-col'
          : 'mx-auto flex h-full min-h-0 w-full max-w-3xl flex-col'
      }
    >
      {/* Clean Editorial Header */}
      <div
        className={`relative z-20 flex shrink-0 flex-wrap items-center justify-between border-b border-white/[0.08] ${
          embedded ? 'gap-1.5 pb-2' : compact ? 'gap-2 pb-2.5' : 'gap-3 pb-3.5'
        }`}
      >
        {embedded ? (
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
              Lyrics
            </span>
            {sourceBadge && (
              <span
                title={
                  lyrics?.providerTrackName
                    ? `Matched: ${lyrics.providerTrackName}${
                        lyrics.providerArtistName ? ` by ${lyrics.providerArtistName}` : ''
                      }`
                    : undefined
                }
                className="inline-flex items-center gap-1 rounded-full border border-accent/35 bg-accent/15 px-2 py-0.5 text-[11px] font-semibold text-accentGlow"
              >
                <Sparkles className="h-2.5 w-2.5" />
                <span>{sourceBadge}</span>
              </span>
            )}
            {loading && lyrics && (
              <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                <Loader2 className="h-3 w-3 animate-spin text-accentGlow" />
                <span>Updating...</span>
              </span>
            )}
          </div>
        ) : (
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2
                className={`truncate font-bold tracking-tight text-white ${
                  compact ? 'text-sm' : 'text-base'
                }`}
              >
                {activeTrack.title}
              </h2>
              {sourceBadge && (
                <span
                  title={
                    lyrics?.providerTrackName
                      ? `Matched: ${lyrics.providerTrackName}${
                          lyrics.providerArtistName ? ` by ${lyrics.providerArtistName}` : ''
                        }`
                      : undefined
                  }
                  className="inline-flex items-center gap-1 rounded-full border border-accent/35 bg-accent/15 px-2 py-0.5 text-[11px] font-semibold text-accentGlow"
                >
                  <Sparkles className="h-3 w-3" />
                  <span>{sourceBadge}</span>
                </span>
              )}
              {loading && lyrics && (
                <span className="inline-flex items-center gap-1.5 text-xs text-slate-400">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-accentGlow" />
                  <span>Updating...</span>
                </span>
              )}
            </div>
            <p className="mt-0.5 truncate text-xs text-slate-400">
              {activeTrack.artist}
              {activeTrack.album ? ` · ${activeTrack.album}` : ''}
            </p>
          </div>
        )}

        {/* Decluttered Primary Action + Manage Lyrics Popover */}
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setShowManageMenu(false)
              setShowCustomSearch((prev) => !prev)
            }}
            title="Search LRCLIB by title or artist"
            className={`inline-flex items-center gap-1.5 rounded-lg border font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
              embedded
                ? 'h-7 px-2 text-[11px]'
                : compact
                  ? 'h-8 px-2.5 text-xs'
                  : 'h-8 px-3 text-xs'
            } ${
              showCustomSearch
                ? 'border-accent/50 bg-accent/20 text-white'
                : 'border-white/[0.08] bg-surface2 text-slate-200 hover:border-white/[0.14] hover:text-white'
            }`}
          >
            <Search className={embedded ? 'h-3 w-3' : 'h-3.5 w-3.5'} />
            <span>Search Lyrics</span>
          </button>

          <div ref={manageMenuRef} className="relative">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={showManageMenu}
              aria-label="Manage lyrics"
              title="Manage lyrics (Refetch, Import, Edit, Clear)"
              onClick={() => setShowManageMenu((prev) => !prev)}
              className={`inline-flex items-center gap-1 rounded-lg border font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                embedded ? 'h-7 px-2 text-[11px]' : 'h-8 px-2.5 text-xs'
              } ${
                showManageMenu || isEditing
                  ? 'border-accent/50 bg-accent/20 text-white'
                  : 'border-white/[0.08] bg-surface2 text-slate-300 hover:border-white/[0.14] hover:text-white'
              }`}
            >
              <MoreHorizontal className={embedded ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
              <span>Manage</span>
            </button>

            {showManageMenu && (
              <div
                role="menu"
                aria-label="Manage lyrics actions"
                className="absolute right-0 top-full z-30 mt-1.5 w-52 rounded-xl border border-white/[0.14] bg-surface2 p-1.5 shadow-2xl"
              >
                <button
                  type="button"
                  role="menuitem"
                  disabled={loading}
                  onClick={handleRefetchOnline}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-200 hover:bg-white/[0.07] hover:text-white disabled:opacity-45 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 text-slate-400 ${loading ? 'animate-spin text-accentGlow' : ''}`}
                  />
                  <span>Refetch from LRCLIB</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  disabled={busyAction !== null}
                  onClick={() => void handleImportFile()}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-200 hover:bg-white/[0.07] hover:text-white disabled:opacity-45 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <FileUp className="h-3.5 w-3.5 text-slate-400" />
                  <span>Import .lrc / .txt</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    if (isEditing) {
                      setIsEditing(false)
                      setShowManageMenu(false)
                    } else {
                      handleOpenEditor()
                    }
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-200 hover:bg-white/[0.07] hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <Edit3 className="h-3.5 w-3.5 text-slate-400" />
                  <span>{isEditing ? 'Exit Lyrics Editor' : 'Paste / Edit Lyrics'}</span>
                </button>

                <div className="my-1 border-t border-white/[0.08]" />

                <button
                  type="button"
                  role="menuitem"
                  disabled={!lyrics || busyAction !== null}
                  onClick={() => void handleClearLyrics()}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-rose-300 hover:bg-rose-500/15 hover:text-rose-200 disabled:cursor-not-allowed disabled:opacity-40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Clear Saved Lyrics</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Collapsible Inline Search Bar */}
      {showCustomSearch && (
        <form
          onSubmit={(e) => void handleCustomSearchSubmit(e)}
          className="flex flex-wrap items-center gap-2 border-b border-white/[0.07] py-3"
        >
          <input
            type="text"
            value={customTitle}
            onChange={(e) => setCustomTitle(e.target.value)}
            placeholder="Track title..."
            aria-label="Custom lyrics search title"
            className="h-8 min-w-[180px] flex-1 rounded-lg border border-white/10 bg-surfaceInset px-3 text-xs text-white placeholder:text-slate-400 focus:border-accent/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          />
          <input
            type="text"
            value={customArtist}
            onChange={(e) => setCustomArtist(e.target.value)}
            placeholder="Artist name..."
            aria-label="Custom lyrics search artist"
            className="h-8 min-w-[160px] flex-1 rounded-lg border border-white/10 bg-surfaceInset px-3 text-xs text-white placeholder:text-slate-400 focus:border-accent/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          />
          <button
            type="submit"
            disabled={loading || !customTitle.trim()}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-accent px-3.5 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-50 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {loading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Search className="h-3.5 w-3.5" />
            )}
            <span>Search LRCLIB</span>
          </button>
          <button
            type="button"
            onClick={() => setShowCustomSearch(false)}
            aria-label="Close lyrics search"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-slate-400 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </form>
      )}

      {/* Full-Height Editorial Lyrics Stage (Zero Nested Card Box) */}
      <div className="relative flex flex-1 min-h-0 flex-col overflow-hidden">
        {isEditing ? (
          <div className="flex flex-1 flex-col gap-3 overflow-hidden py-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-white">Paste or Edit Lyrics</span>
                <span className="rounded-full border border-white/10 bg-white/[0.05] px-2.5 py-0.5 text-[11px] font-medium text-slate-300">
                  {draftText.trim().length === 0
                    ? 'Supports [mm:ss.xx] LRC or plain text'
                    : draftDetectedSynced
                      ? 'Auto-detected: Synced LRC'
                      : 'Auto-detected: Plain Static Lyrics'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsEditing(false)}
                  className="h-8 rounded-lg border border-white/10 bg-white/[0.04] px-3 text-xs font-medium text-slate-300 hover:bg-white/10 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!draftText.trim() || busyAction === 'save'}
                  onClick={() => void handleSaveDraft()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-accent px-3.5 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-45 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  {busyAction === 'save' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  <span>Save Lyrics</span>
                </button>
              </div>
            </div>

            <textarea
              value={draftText}
              onChange={(e) => setDraftText(e.target.value)}
              placeholder={
                '[00:12.50] First synced line...\n[00:17.20] Second synced line...\n\nOr paste plain static lyrics here.'
              }
              spellCheck={false}
              className="flex-1 resize-none rounded-xl border border-white/10 bg-surfaceInset p-4 font-mono text-xs leading-relaxed text-slate-100 placeholder:text-slate-400 focus:border-accent/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            />
          </div>
        ) : loading && !hasDisplayableLyrics ? (
          <div className={`flex flex-1 flex-col items-start justify-center gap-2 ${embedded ? 'py-3' : 'py-8'}`}>
            <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-accentGlow">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Searching Lyrics</span>
            </div>
            <p className="text-xs text-slate-400">
              Checking local cache, embedded tags, and LRCLIB for &ldquo;{activeTrack.title}&rdquo;...
            </p>
          </div>
        ) : isInstrumentalMode ? (
          <div className={`flex flex-1 flex-col items-start justify-center gap-2 ${embedded ? 'py-3' : 'py-8'}`}>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/35 bg-accent/15 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-accentGlow">
              <Music2 className="h-3.5 w-3.5" />
              <span>Instrumental Track</span>
            </span>
            <h3 className={`mt-1 font-bold tracking-tight text-white ${embedded ? 'text-base' : 'text-xl'}`}>
              No Spoken Vocals
            </h3>
            <p className="max-w-md text-xs text-slate-400">
              This track is marked as instrumental. If it contains vocals, use Search Lyrics, import
              an `.lrc` file, or paste lyrics from the Manage menu.
            </p>
          </div>
        ) : isSyncedMode ? (
          <>
            <div
              ref={scrollContainerRef}
              onWheel={pauseAutoScrollTemporarily}
              onTouchMove={pauseAutoScrollTemporarily}
              onPointerDown={handleContainerPointerDown}
              style={STAGE_FADE_MASK_STYLE}
              className={`flex-1 overflow-y-auto overflow-x-hidden ${
                embedded ? 'py-2.5 pr-1.5' : compact ? 'py-6 pr-2' : 'py-16 pr-3'
              }`}
            >
              <div className={`flex flex-col items-start ${embedded ? 'gap-2.5' : compact ? 'gap-3.5' : 'gap-5'}`}>
                {parsedLines.map((line, index) => {
                  const isActive = index === activeIndex
                  const isPast = activeIndex !== -1 && index < activeIndex
                  return (
                    <button
                      key={`${line.timeSec}-${index}`}
                      ref={isActive ? activeLineRef : undefined}
                      type="button"
                      onClick={() => handleSeekLine(line)}
                      title={`Seek to ${formatDuration(Math.max(0, line.timeSec - offsetMs / 1000))}`}
                      className={`group flex w-full origin-left cursor-pointer items-baseline rounded-lg py-0.5 text-left font-bold tracking-tight transition-[color,opacity,transform] duration-300 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                        embedded
                          ? 'gap-2 text-sm font-semibold'
                          : compact
                            ? 'gap-2.5 text-base md:text-lg'
                            : 'gap-3 text-xl md:text-2xl'
                      } ${
                        isActive
                          ? 'scale-100 text-white opacity-100'
                          : isPast
                            ? 'scale-[0.96] text-slate-400 opacity-50 hover:text-slate-200 hover:opacity-85'
                            : 'scale-[0.96] text-slate-300 opacity-65 hover:text-white hover:opacity-95'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`h-2 w-2 shrink-0 self-center rounded-full transition-all duration-300 ${
                          isActive ? 'scale-100 bg-accent opacity-100' : 'scale-50 bg-transparent opacity-0'
                        }`}
                      />
                      <span className="leading-snug">
                        {line.text}
                        <span className="ml-2.5 inline-block align-middle font-mono text-xs font-normal tabular-nums text-slate-400 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                          {formatDuration(line.timeSec)}
                        </span>
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>

            {autoScrollPaused && (
              <button
                type="button"
                onClick={handleResumeAutoScroll}
                className="absolute bottom-4 left-1/2 z-10 -translate-x-1/2 inline-flex items-center gap-1.5 rounded-full border border-white/[0.14] bg-surface2 px-4 py-1.5 text-xs font-semibold text-white shadow-xl hover:bg-surface2/90 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <Sparkles className="h-3.5 w-3.5 text-accentGlow" />
                <span>Sync to Playback</span>
              </button>
            )}
          </>
        ) : plainText.length > 0 ? (
          <div
            style={STAGE_FADE_MASK_STYLE}
            className={`flex-1 overflow-y-auto ${
              embedded ? 'py-2.5 pr-1.5' : compact ? 'py-6 pr-2' : 'py-10 pr-3'
            }`}
          >
            <div className="max-w-2xl">
              <p className="mb-3 text-xs font-medium text-slate-400">
                Static Lyrics · Scroll manually or import an `.lrc` file for timed sync
              </p>
              <p
                className={`whitespace-pre-wrap leading-relaxed text-slate-200 ${
                  embedded
                    ? 'text-xs md:text-sm'
                    : compact
                      ? 'text-sm md:text-base'
                      : 'text-lg md:text-xl'
                }`}
              >
                {plainText}
              </p>
            </div>
          </div>
        ) : (
          <div className={`flex flex-1 flex-col items-start justify-center ${embedded ? 'gap-2.5 py-2' : 'gap-4 py-8'}`}>
            <div>
              <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
                <Mic2 className="h-3.5 w-3.5 text-accentGlow" />
                <span>{hasCheckedTrack ? 'No Match Found' : 'Lyrics Unavailable'}</span>
              </div>
              <h3 className={`mt-1 font-bold tracking-tight text-white ${embedded ? 'text-sm' : 'mt-1.5 text-xl'}`}>
                {hasCheckedTrack ? 'No Lyrics Found for This Track' : 'Lyrics Not Loaded Yet'}
              </h3>
              <p className={`mt-1 max-w-md text-slate-400 ${embedded ? 'text-xs' : 'text-sm'}`}>
                {!autoFetchLyrics
                  ? 'Automatic online lookup is disabled in Settings. Search LRCLIB manually, import a local .lrc/.txt file, or paste lyrics.'
                  : 'No local, embedded, or cached LRCLIB lyrics were matched automatically.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={loading}
                onClick={() =>
                  void fetchLyricsForTrack(
                    activeTrack.id,
                    { forceRefresh: true, allowOnline: true },
                    true
                  )
                }
                className={`inline-flex items-center gap-1.5 rounded-lg bg-accent font-semibold text-white hover:brightness-110 disabled:opacity-50 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  embedded ? 'h-8 px-3 text-[11px]' : 'h-9 px-4 text-xs'
                }`}
              >
                <Search className="h-3.5 w-3.5" />
                <span>Search LRCLIB</span>
              </button>

              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleImportFile()}
                className={`inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.05] font-semibold text-slate-200 hover:bg-white/10 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  embedded ? 'h-8 px-3 text-[11px]' : 'h-9 px-4 text-xs'
                }`}
              >
                <FileUp className="h-3.5 w-3.5" />
                <span>Import .lrc / .txt</span>
              </button>

              <button
                type="button"
                onClick={handleOpenEditor}
                className={`inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.05] font-semibold text-slate-200 hover:bg-white/10 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  embedded ? 'h-8 px-3 text-[11px]' : 'h-9 px-4 text-xs'
                }`}
              >
                <Edit3 className="h-3.5 w-3.5" />
                <span>Paste Lyrics</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Inline Timing Offset Footer (Synced Mode) */}
      {isSyncedMode && !isEditing && (
        <div
          className={`flex flex-wrap items-center justify-between border-t border-white/[0.08] ${
            compact ? 'gap-2 pt-2.5' : 'gap-3 pt-3'
          }`}
        >
          <div className="flex items-center gap-2 text-xs">
            <span className="font-semibold text-slate-200">Timing Offset</span>
            {!compact && (
              <span className="hidden text-slate-400 sm:inline">
                Click any lyric line to seek playback
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={offsetMs <= OFFSET_MIN_MS}
              onClick={() => void handleUpdateOffset(offsetMsRef.current - OFFSET_STEP_MS)}
              title="Delay lyrics by 0.5s"
              className="h-7 rounded-lg border border-white/[0.08] bg-surface2 px-2.5 font-mono text-xs font-semibold tabular-nums text-slate-200 hover:border-white/[0.14] hover:text-white disabled:opacity-35 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              -0.5s
            </button>

            <span className="min-w-[60px] rounded-lg border border-white/[0.08] bg-surfaceInset px-2.5 py-1 text-center font-mono text-xs font-semibold tabular-nums text-accentGlow">
              {formatOffsetSeconds(offsetMs)}
            </span>

            <button
              type="button"
              disabled={offsetMs >= OFFSET_MAX_MS}
              onClick={() => void handleUpdateOffset(offsetMsRef.current + OFFSET_STEP_MS)}
              title="Advance lyrics by 0.5s"
              className="h-7 rounded-lg border border-white/[0.08] bg-surface2 px-2.5 font-mono text-xs font-semibold tabular-nums text-slate-200 hover:border-white/[0.14] hover:text-white disabled:opacity-35 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              +0.5s
            </button>

            <button
              type="button"
              disabled={offsetMs === 0}
              onClick={() => void handleUpdateOffset(0)}
              title="Reset timing offset to 0s"
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-white/[0.08] bg-surface2 px-2.5 font-mono text-xs font-medium tabular-nums text-slate-300 hover:border-white/[0.14] hover:text-white disabled:opacity-35 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <RotateCcw className="h-3 w-3" />
              <span>0s</span>
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
