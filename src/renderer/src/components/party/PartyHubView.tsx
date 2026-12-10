import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  KeyRound,
  Loader2,
  Maximize2,
  Mic2,
  Music2,
  Play,
  Radio,
  RefreshCw,
  Sparkles,
  Square,
  Trash2,
  Tv,
  Users,
  Wrench,
  X
} from 'lucide-react'
import {
  findActiveLyricIndex,
  parseLrc,
  stripLrcTimestamps
} from '@shared/lrcParser'
import {
  DEFAULT_PARTY_SETTINGS,
  type LyricsLine,
  type TrackLyricsRecord
} from '@shared/types'
import { ArtworkCover } from '@/components/common/ArtworkCover'
import { KeyBadge } from '@/components/common/KeyBadge'
import { PartyModePanel } from '@/components/party/PartyModePanel'
import { SpectrumVisualizer } from '@/components/player/SpectrumVisualizer'
import { usePartyStore } from '@/store/usePartyStore'
import { usePlayerStore } from '@/store/usePlayerStore'
import { formatBpm, formatDuration } from '@/utils/format'
import { computePartyLiveStats } from '@/utils/partyStats'

type TvPreviewTab = 'now-playing' | 'lyrics'

function SessionSwitchPill({
  label,
  checked,
  onClick
}: {
  label: string
  checked: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={onClick}
      className={`inline-flex items-center gap-2 rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold transition ${
        checked
          ? 'border-accent/45 bg-accent/15 text-white'
          : 'border-white/[0.08] bg-surfaceInset text-slate-300 hover:border-white/[0.14] hover:text-white'
      }`}
    >
      <span>{label}</span>
      <span
        className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full border transition-colors ${
          checked ? 'border-accent bg-accent' : 'border-white/15 bg-white/10'
        }`}
      >
        <span
          className={`inline-block h-2.5 w-2.5 transform rounded-full bg-white transition-transform ${
            checked ? 'translate-x-3.5' : 'translate-x-0.5'
          }`}
        />
      </span>
    </button>
  )
}

export function PartyHubView() {
  const session = usePartyStore((s) => s.session)
  const isStarting = usePartyStore((s) => s.isStarting)
  const tvModeOpen = usePartyStore((s) => s.tvModeOpen)
  const activeRecap = usePartyStore((s) => s.activeRecap)
  const errorMessage = usePartyStore((s) => s.errorMessage)
  const requestStartParty = usePartyStore((s) => s.requestStartParty)
  const stopParty = usePartyStore((s) => s.stopParty)
  const updatePartySettings = usePartyStore((s) => s.updatePartySettings)
  const regeneratePin = usePartyStore((s) => s.regeneratePin)
  const openSetupModal = usePartyStore((s) => s.openSetupModal)
  const setEnlargedQrOpen = usePartyStore((s) => s.setEnlargedQrOpen)
  const setTvModeOpen = usePartyStore((s) => s.setTvModeOpen)
  const cleanDownloads = usePartyStore((s) => s.cleanDownloads)
  const clearError = usePartyStore((s) => s.clearError)
  const openExportRecap = usePartyStore((s) => s.openExportRecap)

  const activeTrack = usePlayerStore((s) => s.activeTrack)
  const telemetry = usePlayerStore((s) => s.telemetry)
  const autoDjQueue = usePlayerStore((s) => s.autoDjQueue)

  const [previewTab, setPreviewTab] = useState<TvPreviewTab>('now-playing')
  const [copiedUrl, setCopiedUrl] = useState(false)
  const [lyrics, setLyrics] = useState<TrackLyricsRecord | null>(null)
  const [lyricsLoading, setLyricsLoading] = useState(false)
  const [hasCheckedLyrics, setHasCheckedLyrics] = useState(false)
  const lyricsSeqRef = useRef(0)

  const isActive = Boolean(session?.active)
  const settings = session?.settings ?? DEFAULT_PARTY_SETTINGS
  const connectedGuests = session?.connectedGuests ?? 0
  const downloadedFilesCount = session?.downloadedFilesCount ?? 0
  const lastRecap = activeRecap ?? session?.lastRecap ?? null

  const activeDeck = telemetry.decks[telemetry.activeDeckId]
  const currentTrack = activeTrack ?? activeDeck.track
  const isSameDeckTrack = Boolean(
    activeDeck.track && currentTrack && activeDeck.track.id === currentTrack.id
  )
  const currentTime = isSameDeckTrack ? activeDeck.currentTime : 0
  const duration =
    isSameDeckTrack && activeDeck.duration > 0
      ? activeDeck.duration
      : (currentTrack?.duration ?? 0)
  const progressPct =
    duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0

  const currentTrackId = currentTrack?.id ?? null
  const votesByTrackId = session?.votesByTrackId ?? {}
  const requesterByTrackId = session?.requesterByTrackId ?? {}
  const currentRequester =
    currentTrackId !== null ? requesterByTrackId[currentTrackId] ?? null : null
  const currentVotes =
    currentTrackId !== null ? votesByTrackId[currentTrackId] ?? 0 : 0

  const upNextTopThree = useMemo(() => autoDjQueue.slice(0, 3), [autoDjQueue])
  const stats = useMemo(
    () => computePartyLiveStats(session, lastRecap),
    [session, lastRecap]
  )

  useEffect(() => {
    if (previewTab !== 'lyrics') return
    if (currentTrackId === null) {
      lyricsSeqRef.current += 1
      setLyrics(null)
      setLyricsLoading(false)
      setHasCheckedLyrics(false)
      return
    }

    const seq = ++lyricsSeqRef.current
    setLyricsLoading(true)
    setLyrics(null)
    setHasCheckedLyrics(false)

    void window.api.lyrics
      .getForTrack(currentTrackId, { allowOnline: false })
      .then((result) => {
        if (lyricsSeqRef.current !== seq) return
        setLyrics(result)
        setHasCheckedLyrics(true)
      })
      .catch(() => {
        if (lyricsSeqRef.current !== seq) return
        setLyrics(null)
        setHasCheckedLyrics(true)
      })
      .finally(() => {
        if (lyricsSeqRef.current === seq) {
          setLyricsLoading(false)
        }
      })
  }, [previewTab, currentTrackId])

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
  const offsetMs = lyrics?.offsetMs ?? 0

  const activeLyricIndex = useMemo(() => {
    if (!isSyncedLyrics) return -1
    return findActiveLyricIndex(parsedLines, currentTime, offsetMs)
  }, [isSyncedLyrics, parsedLines, currentTime, offsetMs])

  const lyricWindow = useMemo(() => {
    if (!isSyncedLyrics) return { prev: null, active: null, next: null }
    if (activeLyricIndex < 0) {
      return {
        prev: null,
        active: null,
        next: parsedLines[0]?.text ?? null
      }
    }
    return {
      prev: activeLyricIndex > 0 ? parsedLines[activeLyricIndex - 1]?.text ?? null : null,
      active: parsedLines[activeLyricIndex]?.text ?? null,
      next: parsedLines[activeLyricIndex + 1]?.text ?? null
    }
  }, [isSyncedLyrics, activeLyricIndex, parsedLines])

  const handleCopyUrl = async () => {
    if (!session?.primaryUrl) return
    try {
      await navigator.clipboard.writeText(session.primaryUrl)
      setCopiedUrl(true)
      setTimeout(() => setCopiedUrl(false), 1500)
    } catch {
      // Ignore clipboard failures
    }
  }

  return (
    <div
      data-testid="party-hub-view"
      className="grid h-full grid-cols-1 gap-4 overflow-hidden bg-surface0 p-4 lg:grid-cols-[minmax(380px,460px)_1fr]"
    >
      {/* Left Column: Session Controls, QR/PIN Join Card, Guest Inbox */}
      <div className="flex min-h-0 flex-col gap-3 overflow-hidden">
        {/* 1. Session Header & Toggles Card */}
        <section
          aria-label="Party Session Controls"
          className="shrink-0 space-y-3 rounded-2xl border border-white/[0.08] bg-surface1 p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              {isActive ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/35 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-bold tracking-wider text-emerald-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  LAN Crowd DJ · LIVE
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-surfaceInset px-2.5 py-1 text-[11px] font-bold tracking-wider text-slate-300">
                  <Radio className="h-3 w-3 text-slate-400" />
                  STANDBY
                </span>
              )}

              <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold tabular-nums text-slate-200">
                <Users className="h-3.5 w-3.5 text-slate-400" />
                {connectedGuests} {connectedGuests === 1 ? 'Guest' : 'Guests'} Connected
              </span>
            </div>

            {isActive ? (
              <button
                type="button"
                onClick={() => void stopParty()}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-rose-400/40 bg-rose-500/20 px-3 py-1.5 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/30"
              >
                <Square className="h-3 w-3 fill-current" />
                Stop Party
              </button>
            ) : (
              <button
                type="button"
                disabled={isStarting}
                onClick={() => void requestStartParty()}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-accent px-3.5 py-1.5 text-xs font-semibold text-white shadow-glow transition hover:brightness-110 disabled:opacity-55"
              >
                {isStarting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Play className="h-3.5 w-3.5 fill-current" />
                )}
                Start Party Mode
              </button>
            )}
          </div>

          {errorMessage && (
            <div className="flex items-start justify-between gap-2 rounded-xl border border-rose-400/35 bg-rose-500/15 px-3 py-2 text-[11px] text-rose-200">
              <div className="flex items-start gap-1.5">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{errorMessage}</span>
              </div>
              <button
                type="button"
                onClick={clearError}
                aria-label="Dismiss error"
                className="shrink-0 text-rose-300 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-1.5">
            <SessionSwitchPill
              label="PIN Required"
              checked={settings.requirePin}
              onClick={() =>
                void updatePartySettings({ requirePin: !settings.requirePin })
              }
            />
            <SessionSwitchPill
              label="Auto-Approve"
              checked={settings.autoApprove}
              onClick={() =>
                void updatePartySettings({ autoApprove: !settings.autoApprove })
              }
            />
            <SessionSwitchPill
              label="Auto-Clean"
              checked={settings.autoCleanDownloads}
              onClick={() =>
                void updatePartySettings({
                  autoCleanDownloads: !settings.autoCleanDownloads
                })
              }
            />
            <SessionSwitchPill
              label="Missing Downloads"
              checked={settings.allowMissingDownloads}
              onClick={() =>
                void updatePartySettings({
                  allowMissingDownloads: !settings.allowMissingDownloads
                })
              }
            />

            <button
              type="button"
              onClick={() => openSetupModal(false)}
              className="inline-flex items-center gap-1 rounded-xl border border-white/[0.08] bg-surfaceInset px-2.5 py-1.5 text-[11px] font-semibold text-accentGlow transition hover:border-white/[0.14] hover:text-white"
            >
              <Wrench className="h-3 w-3" />
              Tools Setup
            </button>

            {downloadedFilesCount > 0 && (
              <button
                type="button"
                onClick={() => void cleanDownloads()}
                className="inline-flex items-center gap-1 rounded-xl border border-white/[0.08] bg-surfaceInset px-2.5 py-1.5 text-[11px] font-semibold tabular-nums text-slate-200 transition hover:border-white/[0.14] hover:text-white"
              >
                <Trash2 className="h-3 w-3" />
                Clean Downloads ({downloadedFilesCount})
              </button>
            )}
          </div>
        </section>

        {/* 2. QR / PIN Join Card */}
        <section
          aria-label="Guest Join Details"
          className="shrink-0 rounded-2xl border border-white/[0.08] bg-surface1 p-4"
        >
          <div className="flex items-center gap-4">
            {isActive && session?.qrSvgDataUrl ? (
              <button
                type="button"
                onClick={() => setEnlargedQrOpen(true)}
                aria-label="Enlarge Party Mode QR code"
                title="Click to enlarge QR code"
                className="group relative h-24 w-24 shrink-0 overflow-hidden rounded-xl bg-white p-1.5 shadow-lg transition hover:scale-[1.03]"
              >
                <img
                  src={session.qrSvgDataUrl}
                  alt="Party Mode QR Code"
                  className="h-full w-full select-none"
                />
                <span className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition group-hover:opacity-100">
                  <Maximize2 className="h-4 w-4 text-white" />
                </span>
              </button>
            ) : (
              <div className="flex h-24 w-24 shrink-0 flex-col items-center justify-center rounded-xl border border-dashed border-white/15 bg-surfaceInset px-2 text-center text-[11px] text-slate-400">
                <span>QR Ready</span>
                <span>on Start</span>
              </div>
            )}

            <div className="min-w-0 flex-1 space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                {settings.requirePin ? (
                  <>
                    <span className="inline-flex items-center gap-1.5 font-mono text-2xl font-extrabold tracking-widest tabular-nums text-white">
                      <KeyRound className="h-4 w-4 text-accentGlow" />
                      {session?.pin ?? settings.pin}
                    </span>
                    <button
                      type="button"
                      disabled={!isActive}
                      onClick={() => void regeneratePin()}
                      className="inline-flex items-center gap-1 rounded-lg border border-white/[0.1] bg-surface2 px-2.5 py-1 text-[11px] font-semibold text-slate-200 transition hover:border-white/[0.18] hover:text-white disabled:pointer-events-none disabled:opacity-45"
                    >
                      <RefreshCw className="h-3 w-3" />
                      New PIN
                    </button>
                  </>
                ) : (
                  <span className="inline-flex items-center rounded-lg border border-white/10 bg-surfaceInset px-2.5 py-1 text-xs font-semibold text-slate-300">
                    Open Room · No PIN Required
                  </span>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-surfaceInset px-2.5 py-1.5">
                <span className="truncate font-mono text-xs text-slate-200">
                  {session?.primaryUrl ?? 'Start Party Mode for LAN join URL'}
                </span>
                <button
                  type="button"
                  disabled={!session?.primaryUrl}
                  onClick={() => void handleCopyUrl()}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-white/10 bg-surface2 px-2 py-0.5 text-[11px] font-semibold text-white transition hover:border-white/20 disabled:pointer-events-none disabled:opacity-45"
                >
                  {copiedUrl ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-300" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      Copy
                    </>
                  )}
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setTvModeOpen(true)}
                  className={`flex flex-1 items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                    tvModeOpen
                      ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                      : 'border-accent/45 bg-accent/20 text-white shadow-glow hover:bg-accent/30'
                  }`}
                >
                  <Tv
                    className={`h-3.5 w-3.5 ${
                      tvModeOpen ? 'text-emerald-300' : 'text-accentGlow'
                    }`}
                  />
                  <span>
                    {tvModeOpen ? 'Focus Party TV Window' : 'Open Party TV Window'}
                  </span>
                </button>

                {tvModeOpen && (
                  <button
                    type="button"
                    onClick={() => setTvModeOpen(false)}
                    className="shrink-0 rounded-xl border border-white/10 bg-surface2 px-3 py-2 text-xs font-semibold text-slate-300 transition hover:text-white"
                  >
                    Close
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* 3. Decluttered Guest Request Inbox */}
        <section
          aria-label="Guest Requests Inbox"
          className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-white/[0.08] bg-surface1"
        >
          <PartyModePanel mode="inbox-only" />
        </section>
      </div>

      {/* Right Column: Live 16:9 Party TV Preview + Real-Time Stats Strip */}
      <div className="flex min-h-0 flex-col gap-3 overflow-hidden">
        {/* 1. Live 16:9 Party TV Karaoke Monitor Preview */}
        <section
          aria-label="Party TV Output Preview"
          className="flex min-h-0 flex-1 flex-col rounded-2xl border border-white/[0.08] bg-surface1 p-4"
        >
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 pb-3">
            <div className="flex items-center gap-2">
              <Tv className="h-4 w-4 text-accentGlow" />
              <h2 className="text-xs font-bold tracking-wide text-white">
                Party TV Output
              </h2>
              <span className="rounded-full border border-white/[0.08] bg-surfaceInset px-2 py-0.5 text-[11px] font-medium text-slate-300">
                16:9 Stage
              </span>
            </div>

            <div className="flex items-center gap-2">
              <div
                role="tablist"
                aria-label="Party TV preview mode"
                className="inline-flex rounded-xl border border-white/[0.08] bg-surfaceInset p-0.5"
              >
                <button
                  type="button"
                  role="tab"
                  id="party-tv-preview-tab-now-playing"
                  aria-controls="party-tv-preview-stage"
                  aria-selected={previewTab === 'now-playing'}
                  onClick={() => setPreviewTab('now-playing')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                    previewTab === 'now-playing'
                      ? 'bg-accent text-white shadow-glow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Sparkles className="h-3 w-3" />
                  <span>Now Playing</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  id="party-tv-preview-tab-lyrics"
                  aria-controls="party-tv-preview-stage"
                  aria-selected={previewTab === 'lyrics'}
                  onClick={() => setPreviewTab('lyrics')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                    previewTab === 'lyrics'
                      ? 'bg-accent text-white shadow-glow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Mic2 className="h-3 w-3" />
                  <span>Karaoke Lyrics</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => setTvModeOpen(true)}
                className="rounded-xl border border-white/[0.1] bg-surface2 px-3 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:border-white/[0.18] hover:text-white"
              >
                {tvModeOpen ? 'Focus TV' : 'Open TV'}
              </button>
            </div>
          </div>

          <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden">
            <div
              role="tabpanel"
              id="party-tv-preview-stage"
              aria-labelledby={
                previewTab === 'lyrics'
                  ? 'party-tv-preview-tab-lyrics'
                  : 'party-tv-preview-tab-now-playing'
              }
              className="mx-auto flex aspect-video max-h-full w-full flex-col justify-between overflow-hidden rounded-xl border border-white/[0.08] bg-surface0 p-4"
            >
              {/* Top Row: Active Track + Requester on Left; Up Next Top 3 + Mini QR on Right */}
              <div className="flex items-start justify-between gap-4">
                <div className="flex min-w-0 items-center gap-3">
                  <ArtworkCover
                    artworkPath={currentTrack?.artworkPath}
                    alt={currentTrack?.album || currentTrack?.title || 'Now Playing'}
                    className="h-12 w-12 shrink-0"
                    iconClassName="h-5 w-5"
                    roundedClassName="rounded-xl"
                  />
                  <div className="min-w-0">
                    <div className="truncate text-sm font-bold text-white">
                      {currentTrack
                        ? `${currentTrack.title} — ${currentTrack.artist}`
                        : 'Ready to Play'}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-300">
                      {currentRequester ? (
                        <span className="font-semibold text-accentGlow">
                          @{currentRequester}
                        </span>
                      ) : (
                        <span className="text-slate-400">
                          {currentTrack ? currentTrack.album : 'Scan QR to request songs'}
                        </span>
                      )}
                      {currentVotes > 0 && (
                        <span className="rounded border border-accent/35 bg-accent/15 px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-white">
                          ▲ {currentVotes}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 items-start gap-3">
                  <div className="hidden min-w-[160px] max-w-[220px] sm:block">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                      Up Next
                    </div>
                    {upNextTopThree.length === 0 ? (
                      <div className="mt-1 text-[11px] text-slate-400">
                        Queue is open
                      </div>
                    ) : (
                      <ol className="mt-1 space-y-0.5 text-[11px] text-slate-300">
                        {upNextTopThree.map((item, idx) => (
                          <li
                            key={`${item.track.id}-${idx}`}
                            className="truncate font-mono tabular-nums"
                          >
                            <span className="text-slate-400">{idx + 1}. </span>
                            <span className="font-sans text-slate-200">
                              {item.track.title} — {item.track.artist}
                            </span>
                          </li>
                        ))}
                      </ol>
                    )}
                  </div>

                  {session?.qrSvgDataUrl ? (
                    <div className="flex flex-col items-center gap-1 rounded-lg border border-white/[0.08] bg-surface1 p-1.5">
                      <img
                        src={session.qrSvgDataUrl}
                        alt="Join Party QR"
                        className="h-11 w-11 rounded bg-white p-0.5 select-none"
                      />
                      <span className="text-[11px] font-semibold text-slate-300">
                        Join Party
                      </span>
                    </div>
                  ) : (
                    <div className="flex h-14 w-14 flex-col items-center justify-center rounded-lg border border-dashed border-white/15 bg-surface1 px-1 text-center text-[11px] text-slate-400">
                      Join Party
                    </div>
                  )}
                </div>
              </div>

              {/* Center Stage: Karaoke Lyrics OR Now Playing Hero */}
              <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-3 py-2 text-center">
                {previewTab === 'lyrics' ? (
                  !currentTrack ? (
                    <div className="flex flex-col items-center gap-2 text-center">
                      <Mic2 className="h-7 w-7 text-slate-400" />
                      <p className="text-sm font-bold text-white">No Track Playing</p>
                      <p className="text-xs text-slate-400">
                        Start playback to preview synced karaoke lyrics.
                      </p>
                    </div>
                  ) : lyricsLoading && !isSyncedLyrics && plainLyricsText.length === 0 ? (
                    <div className="flex items-center gap-2 text-xs font-medium text-slate-300">
                      <Loader2 className="h-4 w-4 animate-spin text-accentGlow" />
                      <span>Loading lyrics...</span>
                    </div>
                  ) : isInstrumentalLyrics ? (
                    <div className="flex flex-col items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/35 bg-accent/15 px-3 py-1 text-xs font-bold uppercase tracking-wider text-accentGlow">
                        <Music2 className="h-3.5 w-3.5" />
                        Instrumental
                      </span>
                      <p className="text-xs text-slate-400">No spoken vocals</p>
                    </div>
                  ) : isSyncedLyrics ? (
                    <div
                      data-testid="party-tv-karaoke-lyrics"
                      className="flex max-w-2xl flex-col items-center gap-2.5"
                    >
                      {lyricWindow.prev && (
                        <p
                          data-lyric-role="previous"
                          className="line-clamp-1 text-sm font-medium text-slate-400"
                        >
                          {lyricWindow.prev}
                        </p>
                      )}
                      {lyricWindow.active && (
                        <p
                          data-lyric-role="active"
                          className="line-clamp-2 text-xl font-extrabold tracking-tight text-white sm:text-2xl"
                        >
                          {lyricWindow.active}
                        </p>
                      )}
                      {lyricWindow.next && (
                        <p
                          data-lyric-role="next"
                          className="line-clamp-1 text-sm font-medium text-slate-400"
                        >
                          {lyricWindow.next}
                        </p>
                      )}
                    </div>
                  ) : plainLyricsText.length > 0 ? (
                    <div
                      data-testid="party-tv-plain-lyrics"
                      className="max-w-xl space-y-1.5"
                    >
                      <span className="inline-flex rounded-full border border-white/10 bg-surface1 px-2.5 py-0.5 text-[11px] font-medium text-slate-300">
                        Static Lyrics
                      </span>
                      <p className="line-clamp-4 whitespace-pre-wrap text-sm font-medium leading-relaxed text-slate-200">
                        {plainLyricsText}
                      </p>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-1.5 text-center">
                      <Mic2 className="h-6 w-6 text-slate-400" />
                      <p className="text-xs font-semibold text-slate-300">
                        {hasCheckedLyrics ? 'No Cached Lyrics' : 'Lyrics Ready'}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        Open Party TV or Lyrics panel to search online.
                      </p>
                    </div>
                  )
                ) : (
                  <div
                    data-testid="party-tv-now-playing"
                    className="flex w-full max-w-xl flex-col items-center gap-3"
                  >
                    <div className="flex items-center gap-4">
                      <ArtworkCover
                        artworkPath={currentTrack?.artworkPath}
                        alt={currentTrack?.album || 'Now Playing'}
                        className="h-20 w-20 shadow-xl"
                        iconClassName="h-8 w-8"
                        roundedClassName="rounded-2xl"
                      />
                      <div className="min-w-0 text-left">
                        <div className="truncate text-lg font-extrabold text-white">
                          {currentTrack?.title ?? 'Standby'}
                        </div>
                        <div className="truncate text-xs font-medium text-slate-300">
                          {currentTrack?.artist ?? 'Waiting for next track'}
                        </div>
                        {currentTrack && (
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            <span className="rounded-lg border border-white/[0.1] bg-surface1 px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-slate-200">
                              {formatBpm(currentTrack.bpm)} BPM
                            </span>
                            <KeyBadge
                              camelotKey={currentTrack.camelotKey}
                              showMusicalName
                              size="sm"
                            />
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="w-full space-y-1">
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                        <div
                          className="h-full rounded-full bg-accent transition-[width] duration-150 ease-linear"
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between font-mono text-[11px] tabular-nums text-slate-300">
                        <span>{formatDuration(currentTime)}</span>
                        <span>{formatDuration(duration)}</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Bottom Stage: Compact Live Spectrum Visualizer */}
              <div className="shrink-0">
                <SpectrumVisualizer height={44} barCount={48} />
              </div>
            </div>
          </div>
        </section>

        {/* 2. Real-Time Stats Strip & Export Party Recap */}
        <section
          aria-label="Party Session Statistics"
          className="flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-surface1 px-4 py-3"
        >
          <div
            data-testid="party-live-stats"
            className="font-mono text-xs font-semibold tabular-nums text-slate-200"
          >
            {stats.guests} Guests | {stats.requests} Requests | {stats.played} Played |{' '}
            {stats.votes} Votes
          </div>

          <button
            type="button"
            disabled={!isActive && !lastRecap}
            onClick={() => openExportRecap()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.12] bg-surface2 px-3.5 py-2 text-xs font-semibold text-white transition hover:border-white/[0.2] hover:bg-white/[0.08] disabled:pointer-events-none disabled:opacity-45"
          >
            <Download className="h-3.5 w-3.5 text-accentGlow" />
            <span>Export Party Recap</span>
          </button>
        </section>
      </div>
    </div>
  )
}
