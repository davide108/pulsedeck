import { useEffect, useMemo, useState } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Flame,
  ListMusic,
  Mic2,
  PartyPopper,
  ThumbsUp,
  Trophy,
  Users,
  X
} from 'lucide-react'
import type { PartySessionRecap } from '@shared/types'
import { usePartyStore } from '@/store/usePartyStore'
import { formatPartyRecapMarkdown } from '@/utils/partyStats'

function formatRecapDuration(durationSec: number): string {
  const safe = Math.max(0, Math.round(Number.isFinite(durationSec) ? durationSec : 0))
  const hours = Math.floor(safe / 3600)
  const minutes = Math.floor((safe % 3600) / 60)
  const seconds = safe % 60

  if (hours > 0) {
    return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`
  }
  if (minutes > 0) {
    return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`
  }
  return `${seconds}s`
}

function formatSessionTimeRange(startedAt: number, endedAt: number): string {
  try {
    const opts: Intl.DateTimeFormatOptions = {
      hour: '2-digit',
      minute: '2-digit'
    }
    const startStr = new Date(startedAt).toLocaleTimeString([], opts)
    const endStr = new Date(endedAt).toLocaleTimeString([], opts)
    return `${startStr} – ${endStr}`
  } catch {
    return ''
  }
}

function buildRecapClipboardText(recap: PartySessionRecap): string {
  const lines: string[] = [
    `PulseDeck Party Wrap-Up (${formatRecapDuration(recap.durationSec)})`,
    `• Guests Joined: ${recap.totalGuests}`,
    `• Songs Requested: ${recap.totalRequests}`,
    `• Accepted / Played: ${recap.acceptedRequests}`,
    `• Votes Cast: ${recap.totalVotesCast}`
  ]

  if (recap.downloadedRequests > 0) {
    lines.push(`• Downloaded Tracks: ${recap.downloadedRequests}`)
  }
  if (recap.topArtist) {
    lines.push(
      `• Top Requested Artist: ${recap.topArtist.artist} (${recap.topArtist.requestCount} ${
        recap.topArtist.requestCount === 1 ? 'request' : 'requests'
      })`
    )
  }
  if (recap.mostUpvotedTrack) {
    const reqBy = recap.mostUpvotedTrack.requestedBy
      ? ` · requested by @${recap.mostUpvotedTrack.requestedBy}`
      : ''
    lines.push(
      `• Crowd Favorite: ${recap.mostUpvotedTrack.title} — ${recap.mostUpvotedTrack.artist} (▲ ${recap.mostUpvotedTrack.votes}${reqBy})`
    )
  }

  return lines.join('\n')
}

export function PartyRecapModal() {
  const recapModalOpen = usePartyStore((s) => s.recapModalOpen)
  const activeRecap = usePartyStore((s) => s.activeRecap)
  const dismissRecap = usePartyStore((s) => s.dismissRecap)

  const [copied, setCopied] = useState(false)
  const [downloaded, setDownloaded] = useState(false)

  useEffect(() => {
    if (!recapModalOpen) return
    setCopied(false)
    setDownloaded(false)
  }, [recapModalOpen])

  const summaryText = useMemo(
    () => (activeRecap ? buildRecapClipboardText(activeRecap) : ''),
    [activeRecap]
  )

  const isOpen = Boolean(recapModalOpen && activeRecap)

  if (!isOpen || !activeRecap) {
    return (
      <Dialog.Root
        open={false}
        onOpenChange={(open) => {
          if (!open) dismissRecap()
        }}
      />
    )
  }

  const formattedDuration = formatRecapDuration(activeRecap.durationSec)
  const timeRange = formatSessionTimeRange(activeRecap.startedAt, activeRecap.endedAt)
  const showDownloaded = activeRecap.downloadedRequests > 0

  const handleCopySummary = async () => {
    try {
      await navigator.clipboard.writeText(summaryText)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      // Ignore clipboard failures
    }
  }

  const handleDownloadRecap = () => {
    try {
      const markdown = formatPartyRecapMarkdown(activeRecap)
      const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const dateSlug = new Date(activeRecap.endedAt || Date.now())
        .toISOString()
        .slice(0, 10)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `pulsedeck-party-recap-${dateSlug}.md`
      anchor.style.display = 'none'
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      setDownloaded(true)
      setTimeout(() => setDownloaded(false), 1800)
    } catch {
      // Ignore download errors in restricted environments
    }
  }

  return (
    <Dialog.Root
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) dismissRecap()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/80" />
        <Dialog.Content
          aria-modal="true"
          onEscapeKeyDown={(e) => e.stopPropagation()}
          className="fixed left-1/2 top-1/2 z-50 -translate-x-1/2 -translate-y-1/2 flex max-h-[90vh] w-[calc(100vw-2rem)] max-w-xl flex-col overflow-hidden rounded-3xl border border-white/[0.14] bg-surface2 text-slate-100 shadow-2xl focus-visible:outline-none"
        >
          {/* Celebration Header */}
          <div
            className="relative flex items-start justify-between gap-4 border-b border-white/10 px-6 py-5"
            style={{
              background:
                'radial-gradient(circle at 12% 10%, rgb(var(--accent-rgb) / 0.28), transparent 58%), radial-gradient(circle at 88% 20%, rgb(var(--accent-glow-rgb) / 0.16), transparent 55%)'
            }}
          >
            <div className="flex items-start gap-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-accent/45 bg-accent/20 text-accentGlow shadow-glow">
                <PartyPopper className="h-5 w-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <Dialog.Title asChild>
                    <h2 className="text-lg font-extrabold tracking-tight text-white">
                      Party Wrap-Up
                    </h2>
                  </Dialog.Title>
                  <span className="inline-flex items-center gap-1 rounded-full border border-accent/35 bg-accent/15 px-2.5 py-0.5 font-mono text-xs font-bold tabular-nums text-accentGlow">
                    <Clock className="h-3 w-3" />
                    {formattedDuration}
                  </span>
                </div>
                <Dialog.Description asChild>
                  <p className="mt-1 text-xs text-slate-300">
                    Session stats &amp; crowd highlights{timeRange ? ` · ${timeRange}` : ''}
                  </p>
                </Dialog.Description>
              </div>
            </div>

            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close party recap"
                className="rounded-xl border border-white/10 bg-white/5 p-2 text-slate-400 transition hover:bg-white/15 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>

          {/* Body */}
          <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
            {/* Stat Tiles */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-2xl border border-white/10 bg-surface1 p-3.5">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <Users className="h-3.5 w-3.5 text-sky-300" />
                  <span>Guests</span>
                </div>
                <div className="mt-2 font-mono text-2xl font-extrabold tabular-nums text-white">
                  {activeRecap.totalGuests}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-400">Total Joined</div>
              </div>

              <div className="rounded-2xl border border-white/10 bg-surface1 p-3.5">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <ListMusic className="h-3.5 w-3.5 text-accentGlow" />
                  <span>Requested</span>
                </div>
                <div className="mt-2 font-mono text-2xl font-extrabold tabular-nums text-white">
                  {activeRecap.totalRequests}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-400">Songs Requested</div>
              </div>

              <div className="rounded-2xl border border-white/10 bg-surface1 p-3.5">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-300" />
                  <span>Played</span>
                </div>
                <div className="mt-2 font-mono text-2xl font-extrabold tabular-nums text-white">
                  {activeRecap.acceptedRequests}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-400">Accepted / Played</div>
              </div>

              <div className="rounded-2xl border border-white/10 bg-surface1 p-3.5">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <ThumbsUp className="h-3.5 w-3.5 text-amber-300" />
                  <span>Votes</span>
                </div>
                <div className="mt-2 font-mono text-2xl font-extrabold tabular-nums text-white">
                  {activeRecap.totalVotesCast}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-400">Votes Cast</div>
              </div>
            </div>

            {/* Optional Downloaded Tracks Pill */}
            {showDownloaded && (
              <div className="flex items-center justify-between rounded-2xl border border-emerald-400/25 bg-emerald-500/10 px-4 py-2.5 text-xs">
                <span className="inline-flex items-center gap-2 font-semibold text-emerald-200">
                  <Download className="h-4 w-4 text-emerald-300" />
                  <span>Downloaded on Demand</span>
                </span>
                <span className="font-mono text-sm font-bold tabular-nums text-white">
                  {activeRecap.downloadedRequests}{' '}
                  {activeRecap.downloadedRequests === 1 ? 'track' : 'tracks'}
                </span>
              </div>
            )}

            {/* Highlight Cards */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {/* Top Requested Artist */}
              <div className="flex flex-col justify-between rounded-2xl border border-white/10 bg-surfaceInset p-4">
                <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-accentGlow">
                  <Mic2 className="h-3.5 w-3.5" />
                  <span>Top Requested Artist</span>
                </div>

                {activeRecap.topArtist ? (
                  <div className="mt-3">
                    <div className="truncate text-lg font-extrabold text-white" title={activeRecap.topArtist.artist}>
                      {activeRecap.topArtist.artist}
                    </div>
                    <div className="mt-1 inline-flex items-center gap-1.5 rounded-full border border-accent/35 bg-accent/15 px-2.5 py-0.5 font-mono text-xs font-semibold tabular-nums text-accentGlow">
                      <Flame className="h-3 w-3" />
                      <span>
                        {activeRecap.topArtist.requestCount}{' '}
                        {activeRecap.topArtist.requestCount === 1 ? 'request' : 'requests'}
                      </span>
                    </div>
                  </div>
                ) : (
                  <p className="mt-3 text-xs text-slate-400">
                    No artist requests were submitted this session.
                  </p>
                )}
              </div>

              {/* Crowd Favorite (Most Upvoted Track) */}
              <div className="flex flex-col justify-between rounded-2xl border border-white/10 bg-surfaceInset p-4">
                <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-amber-300">
                  <Trophy className="h-3.5 w-3.5" />
                  <span>Crowd Favorite</span>
                </div>

                {activeRecap.mostUpvotedTrack ? (
                  <div className="mt-3">
                    <div
                      className="truncate text-base font-extrabold text-white"
                      title={activeRecap.mostUpvotedTrack.title}
                    >
                      {activeRecap.mostUpvotedTrack.title}
                    </div>
                    <div
                      className="truncate text-xs text-slate-300"
                      title={activeRecap.mostUpvotedTrack.artist}
                    >
                      {activeRecap.mostUpvotedTrack.artist}
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center rounded-full border border-sky-400/35 bg-sky-500/15 px-2.5 py-0.5 font-mono text-xs font-bold tabular-nums text-sky-200">
                        ▲ {activeRecap.mostUpvotedTrack.votes}
                      </span>
                      {activeRecap.mostUpvotedTrack.requestedBy && (
                        <span className="inline-flex items-center rounded-full border border-white/10 bg-white/[0.06] px-2.5 py-0.5 text-[11px] font-medium text-slate-300">
                          @{activeRecap.mostUpvotedTrack.requestedBy}
                        </span>
                      )}
                    </div>
                  </div>
                ) : (
                  <p className="mt-3 text-xs text-slate-400">
                    No track upvotes were cast during this session.
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Footer Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-surface1 px-6 py-4">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopySummary()}
                className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/[0.06] px-4 py-2 text-xs font-semibold text-slate-100 transition hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-300" />
                    <span className="text-emerald-200">Copied Recap!</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy Recap Summary</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleDownloadRecap}
                className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-surface2 px-4 py-2 text-xs font-semibold text-slate-100 transition hover:border-white/25 hover:bg-white/[0.08] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                {downloaded ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-300" />
                    <span className="text-emerald-200">Downloaded!</span>
                  </>
                ) : (
                  <>
                    <Download className="h-3.5 w-3.5 text-accentGlow" />
                    <span>Download Recap</span>
                  </>
                )}
              </button>
            </div>

            <Dialog.Close asChild>
              <button
                type="button"
                className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-5 py-2 text-xs font-semibold text-white shadow-glow transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <span>Close</span>
              </button>
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
