import { useEffect, useMemo, useRef, useState } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import {
  AlertCircle,
  Bookmark,
  Check,
  ChevronDown,
  Copy,
  KeyRound,
  Loader2,
  Maximize2,
  Play,
  Radio,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Square,
  Trash2,
  Trophy,
  Tv,
  Users,
  Wrench,
  X
} from 'lucide-react'
import { usePartyStore } from '@/store/usePartyStore'
import {
  DEFAULT_PARTY_SETTINGS,
  type PartyGuestRequest,
  type PartyRequestSource,
  type PartyRequestStatus
} from '@shared/types'

type InboxFilter = 'pending' | 'history' | 'bookmarks'

const SOURCE_BADGE: Record<
  PartyRequestSource,
  { label: string; className: string }
> = {
  local: {
    label: 'Library',
    className: 'border-accent/35 bg-accent/15 text-slate-100'
  },
  'spotify-url': {
    label: 'Spotify',
    className: 'border-emerald-400/30 bg-emerald-500/15 text-emerald-200'
  },
  'youtube-url': {
    label: 'YouTube',
    className: 'border-rose-400/30 bg-rose-500/15 text-rose-200'
  },
  'missing-search': {
    label: 'Search',
    className: 'border-amber-400/30 bg-amber-500/15 text-amber-200'
  }
}

const HISTORY_STATUS_BADGE: Partial<
  Record<PartyRequestStatus, { label: string; className: string }>
> = {
  queued: {
    label: 'Queued',
    className: 'border-accent/40 bg-accent/15 text-white'
  },
  playing: {
    label: 'Playing',
    className: 'border-emerald-400/35 bg-emerald-500/20 text-emerald-200'
  },
  played: {
    label: 'Played',
    className: 'border-white/15 bg-white/5 text-slate-300'
  },
  dismissed: {
    label: 'Dismissed',
    className: 'border-rose-400/25 bg-rose-500/10 text-rose-300'
  }
}

export function EnlargedQrModal() {
  const enlargedQrOpen = usePartyStore((s) => s.enlargedQrOpen)
  const setEnlargedQrOpen = usePartyStore((s) => s.setEnlargedQrOpen)
  const session = usePartyStore((s) => s.session)
  const [copiedUrl, setCopiedUrl] = useState(false)

  const isOpen = Boolean(enlargedQrOpen && session?.active && session?.qrSvgDataUrl)

  const handleCopy = async () => {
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
    <Dialog.Root
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) setEnlargedQrOpen(false)
      }}
    >
      {isOpen && session?.qrSvgDataUrl && (
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/80" />
          <Dialog.Content
            aria-modal="true"
            onEscapeKeyDown={(e) => e.stopPropagation()}
            aria-describedby={undefined}
            className="fixed left-1/2 top-1/2 z-50 flex max-h-[90vh] w-[calc(100vw-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-4 overflow-y-auto rounded-3xl border border-white/[0.14] bg-surface2 p-6 text-center shadow-2xl focus:outline-none"
          >
            <div className="flex w-full items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-emerald-400" />
                <Dialog.Title asChild>
                  <span className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                    Scan to Join Party
                  </span>
                </Dialog.Title>
              </div>
              <Dialog.Close asChild>
                <button
                  type="button"
                  aria-label="Close QR overlay"
                  className="rounded-lg border border-white/10 bg-white/5 p-1.5 text-slate-400 transition hover:bg-white/10 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </Dialog.Close>
            </div>

            <div className="rounded-2xl bg-white p-4 shadow-xl">
              <img
                src={session.qrSvgDataUrl}
                alt="Party Mode QR Code"
                className="h-64 w-64 select-none"
              />
            </div>

            {session.settings.requirePin ? (
              <div className="inline-flex items-center gap-2 rounded-full border border-accent/40 bg-accent/15 px-4 py-1.5 font-mono text-sm font-bold tabular-nums text-white">
                <KeyRound className="h-4 w-4 text-accentGlow" />
                PIN: {session.pin}
              </div>
            ) : (
              <div className="rounded-full border border-white/10 bg-white/5 px-3.5 py-1 text-xs font-medium text-slate-300">
                Open Room · No PIN Required
              </div>
            )}

            {session.primaryUrl && (
              <div className="flex w-full items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/35 px-3 py-2">
                <span className="truncate font-mono text-xs text-slate-200">
                  {session.primaryUrl}
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/10 bg-white/10 px-2.5 py-1 text-xs font-semibold text-white transition hover:bg-white/20"
                >
                  {copiedUrl ? <Check className="h-3.5 w-3.5 text-emerald-300" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedUrl ? 'Copied' : 'Copy'}
                </button>
              </div>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      )}
    </Dialog.Root>
  )
}

function ControlTogglePill({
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
      className={`flex items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-left text-[11px] font-medium transition ${
        checked
          ? 'border-accent/45 bg-accent/15 text-white'
          : 'border-white/10 bg-black/25 text-slate-400 hover:border-white/20 hover:text-slate-200'
      }`}
    >
      <span className="truncate">{label}</span>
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

export function PartyModePanel({
  className = '',
  mode = 'full'
}: {
  className?: string
  mode?: 'full' | 'inbox-only'
}) {
  const session = usePartyStore((s) => s.session)
  const isStarting = usePartyStore((s) => s.isStarting)
  const tvModeOpen = usePartyStore((s) => s.tvModeOpen)
  const errorMessage = usePartyStore((s) => s.errorMessage)
  const requestStartParty = usePartyStore((s) => s.requestStartParty)
  const stopParty = usePartyStore((s) => s.stopParty)
  const updatePartySettings = usePartyStore((s) => s.updatePartySettings)
  const regeneratePin = usePartyStore((s) => s.regeneratePin)
  const openSetupModal = usePartyStore((s) => s.openSetupModal)
  const setEnlargedQrOpen = usePartyStore((s) => s.setEnlargedQrOpen)
  const setTvModeOpen = usePartyStore((s) => s.setTvModeOpen)
  const openRecapModal = usePartyStore((s) => s.openRecapModal)
  const activeRecap = usePartyStore((s) => s.activeRecap)
  const moderateRequest = usePartyStore((s) => s.moderateRequest)
  const clearRequests = usePartyStore((s) => s.clearRequests)
  const cleanDownloads = usePartyStore((s) => s.cleanDownloads)
  const clearError = usePartyStore((s) => s.clearError)

  const [filter, setFilter] = useState<InboxFilter>('pending')
  const [copiedUrl, setCopiedUrl] = useState(false)
  const [copiedBookmarkId, setCopiedBookmarkId] = useState<string | null>(null)

  const isActive = Boolean(session?.active)
  const [optionsExpandedByUser, setOptionsExpandedByUser] = useState<boolean | null>(null)
  const prevIsActiveRef = useRef(isActive)

  useEffect(() => {
    if (prevIsActiveRef.current !== isActive) {
      prevIsActiveRef.current = isActive
      setOptionsExpandedByUser(null)
    }
  }, [isActive])

  const isOptionsOpen = optionsExpandedByUser ?? !isActive

  const settings = session?.settings ?? DEFAULT_PARTY_SETTINGS
  const tools = session?.tools ?? null
  const requests = session?.requests ?? []
  const connectedGuests = session?.connectedGuests ?? 0
  const downloadedFilesCount = session?.downloadedFilesCount ?? 0
  const lastRecap = activeRecap ?? session?.lastRecap ?? null

  const optionsSummary = useMemo(() => {
    const parts = [
      `PIN ${settings.requirePin ? 'On' : 'Off'}`,
      `Auto-Approve ${settings.autoApprove ? 'On' : 'Off'}`
    ]
    if (downloadedFilesCount > 0) {
      parts.push(`${downloadedFilesCount} dl`)
    }
    return parts.join(' · ')
  }, [settings.requirePin, settings.autoApprove, downloadedFilesCount])

  const { pendingRequests, historyRequests, bookmarkedRequests } = useMemo(() => {
    const pending: PartyGuestRequest[] = []
    const history: PartyGuestRequest[] = []
    const bookmarks: PartyGuestRequest[] = []

    for (const req of requests) {
      if (
        req.status === 'pending' ||
        req.status === 'approved' ||
        req.status === 'downloading' ||
        req.status === 'failed'
      ) {
        pending.push(req)
      } else if (req.status === 'bookmarked') {
        bookmarks.push(req)
      } else {
        history.push(req)
      }
    }

    return {
      pendingRequests: pending,
      historyRequests: history,
      bookmarkedRequests: bookmarks
    }
  }, [requests])

  const visibleRequests =
    filter === 'pending'
      ? pendingRequests
      : filter === 'history'
        ? historyRequests
        : bookmarkedRequests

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

  const handleCopyBookmark = async (req: PartyGuestRequest) => {
    const text = req.artist ? `${req.artist} - ${req.title}` : req.title
    try {
      await navigator.clipboard.writeText(text)
      setCopiedBookmarkId(req.id)
      setTimeout(() => {
        setCopiedBookmarkId((curr) => (curr === req.id ? null : curr))
      }, 1500)
    } catch {
      // Ignore clipboard failures
    }
  }

  const hasResolvedHistory = historyRequests.some(
    (req) => req.status === 'played' || req.status === 'dismissed'
  )

  return (
    <div className={`flex h-full flex-col overflow-hidden ${className}`}>
      {mode === 'full' && (
        <div className="shrink-0 space-y-2.5 border-b border-white/[0.07] p-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <div className="flex items-center gap-1.5">
                <Radio className="h-4 w-4 shrink-0 text-accentGlow" />
                <span className="text-xs font-bold tracking-wide text-white">
                  Party Mode
                </span>
              </div>

              {isActive ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/35 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold tracking-wider text-emerald-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  LIVE
                </span>
              ) : (
                <span className="inline-flex items-center rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[11px] font-bold tracking-wider text-slate-400">
                  OFF
                </span>
              )}

              <span className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-surfaceInset px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-slate-300">
                <Users className="h-3 w-3 text-slate-400" />
                {connectedGuests} {connectedGuests === 1 ? 'Guest' : 'Guests'}
              </span>
            </div>

            {isActive ? (
              <button
                type="button"
                onClick={() => void stopParty()}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-rose-400/40 bg-rose-500/20 px-2.5 py-1.5 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/30"
              >
                <Square className="h-3 w-3 fill-current" />
                Stop Party
              </button>
            ) : (
              <button
                type="button"
                disabled={isStarting}
                onClick={() => void requestStartParty()}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-accent px-3 py-1.5 text-xs font-semibold text-white shadow-glow transition hover:brightness-110 disabled:opacity-55"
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

          {/* Active Join QR + URL + PIN Card */}
          {isActive && session?.primaryUrl && (
            <div className="flex items-center gap-3 rounded-2xl border border-white/[0.08] bg-surfaceInset p-3">
              {session.qrSvgDataUrl && (
                <button
                  type="button"
                  onClick={() => setEnlargedQrOpen(true)}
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
              )}

              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-surface0 px-2.5 py-1.5">
                  <span className="truncate font-mono text-[11px] text-slate-200">
                    {session.primaryUrl}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyUrl()}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md border border-white/10 bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-white transition hover:bg-white/20"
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

                <div className="flex flex-wrap items-center gap-1.5">
                  {settings.requirePin ? (
                    <>
                      <span className="inline-flex items-center gap-1 rounded-lg border border-accent/40 bg-accent/15 px-2.5 py-1 font-mono text-xs font-bold tabular-nums text-white">
                        <KeyRound className="h-3 w-3 text-accentGlow" />
                        PIN: {session.pin}
                      </span>
                      <button
                        type="button"
                        onClick={() => void regeneratePin()}
                        title="Regenerate 4-digit PIN"
                        className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-[11px] font-medium text-slate-300 transition hover:bg-white/10 hover:text-white"
                      >
                        <RefreshCw className="h-3 w-3" />
                        New PIN
                      </button>
                    </>
                  ) : (
                    <span className="rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-[11px] text-slate-400">
                      Open Room · No PIN
                    </span>
                  )}
                </div>
              </div>
            </div>
          )}

          {isActive && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setTvModeOpen(true)}
                title="Open Party TV Display in a separate window (drag onto a TV or second monitor)"
                className={`flex flex-1 items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                  tvModeOpen
                    ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                    : 'border-accent/45 bg-accent/15 text-white shadow-glow hover:bg-accent/25'
                }`}
              >
                <Tv className={`h-3.5 w-3.5 ${tvModeOpen ? 'text-emerald-300' : 'text-accentGlow'}`} />
                <span>{tvModeOpen ? 'Focus Party TV Window' : 'Open TV Window'}</span>
              </button>
              {tvModeOpen && (
                <button
                  type="button"
                  onClick={() => setTvModeOpen(false)}
                  title="Close Party TV Window"
                  className="shrink-0 rounded-xl border border-white/10 bg-white/5 px-2.5 py-2 text-xs font-semibold text-slate-300 transition hover:bg-white/10 hover:text-white"
                >
                  Close
                </button>
              )}
            </div>
          )}

          {!isActive && lastRecap && (
            <button
              type="button"
              onClick={openRecapModal}
              className="flex w-full items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-left text-[11px] font-medium text-slate-300 transition hover:border-accent/40 hover:bg-accent/10 hover:text-white"
            >
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-200">
                <Trophy className="h-3.5 w-3.5 text-accentGlow" />
                View Last Party Recap
              </span>
              <span className="font-mono text-[11px] tabular-nums text-slate-400">
                {lastRecap.totalGuests} {lastRecap.totalGuests === 1 ? 'guest' : 'guests'} ·{' '}
                {lastRecap.totalRequests} {lastRecap.totalRequests === 1 ? 'req' : 'reqs'}
              </span>
            </button>
          )}

          {/* Collapsible Session Options Disclosure Drawer */}
          <div className="rounded-xl border border-white/[0.08] bg-surfaceInset">
            <button
              type="button"
              aria-expanded={isOptionsOpen}
              onClick={() => setOptionsExpandedByUser(!isOptionsOpen)}
              className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition hover:bg-white/[0.04]"
            >
              <span className="inline-flex shrink-0 items-center gap-1.5 text-[11px] font-semibold text-slate-200">
                <SlidersHorizontal className="h-3.5 w-3.5 text-accentGlow" />
                <span>Session Options</span>
              </span>

              <span className="flex min-w-0 items-center gap-1.5">
                <span className="truncate rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[11px] font-medium text-slate-400">
                  {optionsSummary}
                </span>
                <ChevronDown
                  className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-200 ${
                    isOptionsOpen ? 'rotate-180' : ''
                  }`}
                />
              </span>
            </button>

            {isOptionsOpen && (
              <div className="space-y-2 border-t border-white/[0.07] px-2.5 pb-2.5 pt-2">
                <div className="grid grid-cols-2 gap-1.5">
                  <ControlTogglePill
                    label="Auto-Approve"
                    checked={settings.autoApprove}
                    onClick={() =>
                      void updatePartySettings({ autoApprove: !settings.autoApprove })
                    }
                  />
                  <ControlTogglePill
                    label="Require 4-Digit PIN"
                    checked={settings.requirePin}
                    onClick={() =>
                      void updatePartySettings({ requirePin: !settings.requirePin })
                    }
                  />
                  <ControlTogglePill
                    label="Missing Downloads"
                    checked={settings.allowMissingDownloads}
                    onClick={() =>
                      void updatePartySettings({
                        allowMissingDownloads: !settings.allowMissingDownloads
                      })
                    }
                  />
                  <ControlTogglePill
                    label="Auto-clean Downloads"
                    checked={settings.autoCleanDownloads}
                    onClick={() =>
                      void updatePartySettings({
                        autoCleanDownloads: !settings.autoCleanDownloads
                      })
                    }
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold ${
                        tools?.spotdl.available
                          ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300'
                          : 'border-amber-400/30 bg-amber-500/10 text-amber-200'
                      }`}
                    >
                      spotdl {tools?.spotdl.available ? '✓' : 'Missing'}
                    </span>
                    <span
                      className={`rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold ${
                        tools?.ytDlp.available
                          ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300'
                          : 'border-amber-400/30 bg-amber-500/10 text-amber-200'
                      }`}
                    >
                      yt-dlp {tools?.ytDlp.available ? '✓' : 'Missing'}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => openSetupModal(false)}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-accentGlow transition hover:text-white"
                  >
                    <Wrench className="h-3 w-3" />
                    Tools Setup
                  </button>
                </div>

                {downloadedFilesCount > 0 && (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-surface0 px-2.5 py-1.5 text-[11px]">
                    <span className="tabular-nums text-slate-400">
                      {downloadedFilesCount} temporary party{' '}
                      {downloadedFilesCount === 1 ? 'download' : 'downloads'}
                    </span>
                    <button
                      type="button"
                      onClick={() => void cleanDownloads()}
                      className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-0.5 text-[11px] font-medium text-slate-200 transition hover:bg-white/15"
                    >
                      <Trash2 className="h-3 w-3" />
                      Clean Downloads
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Guest Requests Inbox */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] px-3.5 py-2.5">
          <div className="flex items-center gap-1" role="tablist" aria-label="Guest request filters">
            <button
              type="button"
              role="tab"
              aria-selected={filter === 'pending'}
              onClick={() => setFilter('pending')}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold tabular-nums transition ${
                filter === 'pending'
                  ? 'border-b-2 border-accent bg-accent/15 text-white'
                  : 'text-slate-400 hover:bg-white/[0.05] hover:text-slate-200'
              }`}
            >
              Pending ({pendingRequests.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filter === 'history'}
              onClick={() => setFilter('history')}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold tabular-nums transition ${
                filter === 'history'
                  ? 'border-b-2 border-accent bg-accent/15 text-white'
                  : 'text-slate-400 hover:bg-white/[0.05] hover:text-slate-200'
              }`}
            >
              Queued / History ({historyRequests.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filter === 'bookmarks'}
              onClick={() => setFilter('bookmarks')}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold tabular-nums transition ${
                filter === 'bookmarks'
                  ? 'border-b-2 border-accent bg-accent/15 text-white'
                  : 'text-slate-400 hover:bg-white/[0.05] hover:text-slate-200'
              }`}
            >
              Bookmarks ({bookmarkedRequests.length})
            </button>
          </div>

          <button
            type="button"
            disabled={
              filter === 'bookmarks'
                ? bookmarkedRequests.length === 0
                : !hasResolvedHistory
            }
            onClick={() =>
              void clearRequests(filter === 'bookmarks' ? 'bookmarks' : 'resolved')
            }
            className="text-[11px] font-medium text-slate-400 transition hover:text-white disabled:pointer-events-none disabled:opacity-40"
          >
            {filter === 'bookmarks' ? 'Clear Bookmarks' : 'Clear Resolved'}
          </button>
        </div>

        <div className="flex-1 space-y-2 overflow-y-auto p-3.5">
          {visibleRequests.length === 0 ? (
            <div className="flex h-full min-h-[140px] flex-col items-center justify-center rounded-2xl border border-dashed border-white/10 bg-surfaceInset px-4 py-6 text-center">
              <p className="text-xs font-medium text-slate-300">
                {filter === 'pending'
                  ? isActive
                    ? 'Waiting for guest requests'
                    : 'Start Party Mode to receive guest requests'
                  : filter === 'history'
                    ? 'No queued or played requests yet'
                    : 'No bookmarked song suggestions'}
              </p>
              <p className="mt-1 text-[11px] text-slate-400">
                {filter === 'pending'
                  ? 'Guests on your Wi-Fi can scan the QR code to search and upvote tracks.'
                  : filter === 'history'
                    ? 'Accepted requests lock at the top of Up Next.'
                    : 'Missing songs saved without downloading appear here for later.'}
              </p>
            </div>
          ) : (
            visibleRequests.map((req) => {
              const sourceInfo = SOURCE_BADGE[req.source]
              const historyBadge = HISTORY_STATUS_BADGE[req.status]
              const isDownloading =
                req.status === 'downloading' || req.status === 'approved'
              const isFailed = req.status === 'failed'
              const isPending = req.status === 'pending'
              const isBookmark = req.status === 'bookmarked'
              const isCopied = copiedBookmarkId === req.id

              return (
                <div
                  key={req.id}
                  data-party-request-row={req.id}
                  className="space-y-2 rounded-xl border border-white/[0.08] bg-surfaceInset px-3 py-2.5 transition-colors hover:border-white/[0.14]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-semibold text-white">
                        {req.title}
                        {req.artist ? ` — ${req.artist}` : ''}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
                        <span className="font-medium text-slate-300">
                          @{req.guestName}
                        </span>
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                      {req.voteCount > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-md border border-white/[0.1] bg-surface2 px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-slate-100">
                          ▲ {req.voteCount}
                        </span>
                      )}

                      <span
                        className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${sourceInfo.className}`}
                      >
                        {sourceInfo.label}
                      </span>

                      {historyBadge && (
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${historyBadge.className}`}
                        >
                          {historyBadge.label}
                        </span>
                      )}

                      {isPending && (
                        <>
                          <button
                            type="button"
                            onClick={() => void moderateRequest(req.id, 'approve')}
                            className="rounded-lg border border-emerald-400/40 bg-emerald-500/20 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 transition hover:bg-emerald-500/30"
                          >
                            Accept
                          </button>
                          <button
                            type="button"
                            onClick={() => void moderateRequest(req.id, 'dismiss')}
                            className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-slate-300 transition hover:border-rose-400/35 hover:bg-rose-500/15 hover:text-rose-200"
                          >
                            <X className="h-3 w-3" />
                            Dismiss
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {isDownloading && (
                    <div className="flex items-center gap-2 rounded-lg border border-accent/30 bg-accent/10 px-2.5 py-1.5 text-[11px] text-slate-200">
                      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-accentGlow" />
                      <span className="truncate">
                        {req.statusNote ||
                          (req.status === 'approved'
                            ? 'Preparing request...'
                            : 'Downloading track...')}
                      </span>
                    </div>
                  )}

                  {isFailed && (
                    <div className="space-y-2">
                      <div className="rounded-lg border border-rose-400/25 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-200">
                        {req.errorMessage || 'Failed to process request.'}
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void moderateRequest(req.id, 'retry')}
                          className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-amber-400/35 bg-amber-500/15 py-1.5 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/25"
                        >
                          <RotateCcw className="h-3 w-3" />
                          Retry
                        </button>
                        <button
                          type="button"
                          onClick={() => void moderateRequest(req.id, 'dismiss')}
                          className="rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:border-rose-400/35 hover:bg-rose-500/15 hover:text-rose-200"
                        >
                          Dismiss
                        </button>
                      </div>
                    </div>
                  )}

                  {isBookmark && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                        <Bookmark className="h-3 w-3 text-amber-300" />
                        Saved suggestion
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleCopyBookmark(req)}
                        className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-slate-200 transition hover:bg-white/15"
                      >
                        {isCopied ? (
                          <>
                            <Check className="h-3 w-3 text-emerald-300" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" />
                            Copy &ldquo;{req.artist ? `${req.artist} - ${req.title}` : req.title}&rdquo;
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              )
            })
          )}
        </div>
      </div>
    </div>
  )
}
