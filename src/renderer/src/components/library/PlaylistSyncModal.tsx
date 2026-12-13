import { useCallback, useEffect, useState } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Loader2,
  Smartphone,
  Wifi,
  X
} from 'lucide-react'
import type { PlaylistSyncSessionState, PlaylistSyncSource } from '@shared/types'

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  let idx = 0
  let val = bytes
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024
    idx++
  }
  return `${val >= 10 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`
}

export function PlaylistSyncModal({
  source,
  onClose
}: {
  source: PlaylistSyncSource | null
  onClose: () => void
}) {
  const [syncState, setSyncState] = useState<PlaylistSyncSessionState | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copiedField, setCopiedField] = useState<'url' | 'host' | 'pin' | null>(null)
  const [showAllUrls, setShowAllUrls] = useState(false)

  const handleClose = useCallback(() => {
    void window.api.sync.stop().catch(() => {})
    onClose()
  }, [onClose])

  useEffect(() => {
    if (!source) {
      setSyncState(null)
      setError(null)
      setLoading(false)
      return
    }

    let cancelled = false
    setLoading(true)
    setError(null)
    setCopiedField(null)
    setShowAllUrls(false)

    const unsub = window.api.events.onSyncState((next) => {
      if (!cancelled) {
        setSyncState(next)
      }
    })

    window.api.sync
      .startPlaylist(source)
      .then((initial) => {
        if (!cancelled) {
          setSyncState(initial)
          setLoading(false)
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to start Wi-Fi playlist sync.')
          setLoading(false)
        }
      })

    return () => {
      cancelled = true
      unsub()
      void window.api.sync.stop().catch(() => {})
    }
  }, [source])

  const handleCopy = (field: 'url' | 'host' | 'pin', text: string) => {
    if (!text) return
    void navigator.clipboard?.writeText(text).catch(() => {})
    setCopiedField(field)
    setTimeout(() => {
      setCopiedField((prev) => (prev === field ? null : prev))
    }, 1800)
  }

  const isTracksSource = source?.type === 'tracks'
  const modalTitle = isTracksSource
    ? source.trackIds.length === 1
      ? 'Send Song to Mobile'
      : 'Send Songs to Mobile'
    : 'Send Playlist to Mobile'

  const totalTracks = syncState?.totalTracks ?? 0
  const transferredCount = syncState?.transferredTrackIds.length ?? 0
  const totalBytes = syncState?.totalBytes ?? 0
  const bytesSent = syncState?.bytesSent ?? 0
  const trackPct = totalTracks > 0 ? Math.min(100, (transferredCount / totalTracks) * 100) : 0
  const bytePct = totalBytes > 0 ? Math.min(100, (bytesSent / totalBytes) * 100) : 0
  const progressPct = Math.max(trackPct, bytePct)
  const hasStartedTransfer =
    Boolean(syncState?.manifestFetchedCount) ||
    transferredCount > 0 ||
    bytesSent > 0 ||
    Boolean(syncState?.currentTransferTrackTitle)

  return (
    <Dialog.Root
      open={Boolean(source)}
      onOpenChange={(open) => {
        if (!open) handleClose()
      }}
    >
      {source && (
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/75" />
          <Dialog.Content
            aria-modal="true"
            onEscapeKeyDown={(e) => e.stopPropagation()}
            className="fixed left-1/2 top-1/2 z-50 -translate-x-1/2 -translate-y-1/2 w-[calc(100vw-2rem)] max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl border border-white/[0.14] bg-surface2 p-5 shadow-2xl focus-visible:outline-none"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accent/35 bg-accent/20 text-accentGlow">
                  <Smartphone className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <Dialog.Title asChild>
                    <h2 className="text-sm font-bold text-white">{modalTitle}</h2>
                  </Dialog.Title>
                  <Dialog.Description asChild>
                    <p className="mt-0.5 truncate text-xs text-slate-400">
                      {syncState?.playlistName
                        ? `${syncState.playlistName} · ${totalTracks} ${totalTracks === 1 ? 'track' : 'tracks'} · ${formatBytes(totalBytes)}`
                        : isTracksSource
                          ? 'Preparing Wi-Fi track transfer…'
                          : 'Preparing Wi-Fi playlist transfer…'}
                    </p>
                  </Dialog.Description>
                </div>
              </div>

              <Dialog.Close asChild>
                <button
                  type="button"
                  aria-label="Close Wi-Fi sync modal"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-white transition-colors"
                >
                  <X className="h-4 w-4" />
                </button>
              </Dialog.Close>
            </div>

            {/* Body */}
            {loading ? (
              <div className="mt-5 flex flex-col items-center justify-center gap-3 rounded-xl border border-white/10 bg-surface1 py-12">
                <Loader2 className="h-7 w-7 animate-spin text-accentGlow" />
                <p className="text-xs text-slate-300">Starting local Wi-Fi transfer server…</p>
              </div>
            ) : error ? (
              <div className="mt-5 space-y-4">
                <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/35 bg-rose-500/10 p-3.5 text-xs text-rose-100">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                  <div>
                    <p className="font-semibold">
                      {isTracksSource ? 'Unable to start track sync' : 'Unable to start playlist sync'}
                    </p>
                    <p className="mt-0.5 text-rose-200/85">{error}</p>
                  </div>
                </div>
                <div className="flex justify-end">
                  <Dialog.Close asChild>
                    <button
                      type="button"
                      className="h-9 rounded-xl border border-white/15 bg-white/10 px-4 text-xs font-semibold text-white hover:bg-white/15"
                    >
                      Close
                    </button>
                  </Dialog.Close>
                </div>
              </div>
            ) : syncState?.active ? (
              <div className="mt-5 space-y-4">
                {/* QR + Connection Credentials */}
                <div className="flex flex-col gap-4 rounded-xl border border-white/10 bg-surface1 p-4 sm:flex-row sm:items-center">
                  <div className="flex shrink-0 flex-col items-center">
                    {syncState.qrSvgDataUrl ? (
                      <div className="rounded-xl bg-white p-2.5 shadow-lg">
                        <img
                          src={syncState.qrSvgDataUrl}
                          alt="QR code for PulseDeck Mobile Wi-Fi Sync"
                          className="h-36 w-36"
                        />
                      </div>
                    ) : (
                      <div className="flex h-36 w-36 items-center justify-center rounded-xl border border-white/10 bg-surfaceInset text-xs text-slate-400">
                        No QR Available
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-2.5">
                    <div>
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                        Host Address (Manual Entry)
                      </span>
                      <div className="mt-1 flex items-center gap-1.5">
                        <code className="flex-1 truncate rounded-lg border border-white/10 bg-surfaceInset px-2.5 py-1.5 font-mono text-xs text-slate-100">
                          {syncState.primaryUrl ?? 'Unavailable'}
                        </code>
                        <button
                          type="button"
                          onClick={() => handleCopy('host', syncState.primaryUrl ?? '')}
                          title="Copy host address"
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/10 bg-white/[0.05] px-2.5 text-[11px] font-medium text-slate-200 hover:bg-white/10"
                        >
                          {copiedField === 'host' ? (
                            <>
                              <Check className="h-3 w-3 text-emerald-400" />
                              <span className="text-emerald-300">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    <div>
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                        4-Digit Sync PIN
                      </span>
                      <div className="mt-1 flex items-center gap-2">
                        <span className="rounded-lg border border-accent/35 bg-accent/15 px-3 py-1 font-mono text-lg font-bold tracking-[0.25em] text-accentGlow">
                          {syncState.pin}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopy('pin', syncState.pin)}
                          title="Copy PIN"
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/10 bg-white/[0.05] px-2.5 text-[11px] font-medium text-slate-200 hover:bg-white/10"
                        >
                          {copiedField === 'pin' ? (
                            <>
                              <Check className="h-3 w-3 text-emerald-400" />
                              <span className="text-emerald-300">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              <span>Copy PIN</span>
                            </>
                          )}
                        </button>
                        {syncState.syncUrl && (
                          <button
                            type="button"
                            onClick={() => handleCopy('url', syncState.syncUrl ?? '')}
                            title="Copy full QR sync link"
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/10 bg-white/[0.05] px-2.5 text-[11px] font-medium text-slate-200 hover:bg-white/10"
                          >
                            {copiedField === 'url' ? (
                              <>
                                <Check className="h-3 w-3 text-emerald-400" />
                                <span className="text-emerald-300">Link Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                <span>Copy Link</span>
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    </div>

                    {syncState.allUrls.length > 1 && (
                      <div>
                        <button
                          type="button"
                          onClick={() => setShowAllUrls((v) => !v)}
                          className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-200"
                        >
                          {showAllUrls ? (
                            <ChevronDown className="h-3 w-3" />
                          ) : (
                            <ChevronRight className="h-3 w-3" />
                          )}
                          <span>
                            {syncState.allUrls.length} network interfaces available
                          </span>
                        </button>
                        {showAllUrls && (
                          <div className="mt-1 space-y-1">
                            {syncState.allUrls.map((url) => (
                              <div
                                key={url}
                                className="truncate rounded bg-surfaceInset px-2 py-1 font-mono text-[11px] text-slate-300"
                              >
                                {url}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Live Transfer Status */}
                {syncState.completion ? (
                  <div className="rounded-xl border border-emerald-400/35 bg-emerald-500/10 p-3.5">
                    <div className="flex items-center gap-2 text-xs font-semibold text-emerald-200">
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                      <span>
                        Sync Complete
                        {syncState.completion.deviceName
                          ? ` on ${syncState.completion.deviceName}`
                          : ''}
                        !
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs text-emerald-100/85">
                      Matched {syncState.completion.matchedCount} already on phone · Transferred{' '}
                      {syncState.completion.downloadedCount} missing{' '}
                      {syncState.completion.downloadedCount === 1 ? 'track' : 'tracks'} over Wi-Fi
                      {syncState.completion.skippedCount > 0
                        ? ` · ${syncState.completion.skippedCount} skipped`
                        : ''}
                      .
                    </p>
                  </div>
                ) : hasStartedTransfer ? (
                  <div className="rounded-xl border border-accent/30 bg-accent/10 p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-white">
                        {syncState.currentTransferTrackTitle
                          ? `Transferring: ${syncState.currentTransferTrackTitle}`
                          : 'Phone connected — matching library & downloading missing tracks…'}
                      </span>
                      <span className="shrink-0 font-mono text-[11px] tabular-nums text-accentGlow">
                        {transferredCount} / {totalTracks} files
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-surfaceInset">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-accent to-accentGlow transition-all duration-200"
                        style={{ width: `${Math.max(4, Math.min(100, progressPct))}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-300">
                      <span>
                        {isTracksSource ? 'Transfer' : 'Playlist'} manifest fetched (
                        {syncState.manifestFetchedCount}×)
                      </span>
                      <span className="font-mono tabular-nums">
                        {formatBytes(bytesSent)} sent
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-surface1 p-3.5 text-xs text-slate-300">
                    <span className="relative flex h-2.5 w-2.5 shrink-0">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accentGlow opacity-75" />
                      <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-accentGlow" />
                    </span>
                    <span>Waiting for PulseDeck Mobile to connect over Wi-Fi…</span>
                  </div>
                )}

                {/* Footer */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                    <Wifi className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    <span>
                      Open <strong className="text-slate-200">PulseDeck Mobile → Playlists → Import from PC</strong> on the same Wi-Fi.
                    </span>
                  </div>

                  <Dialog.Close asChild>
                    <button
                      type="button"
                      className="h-9 rounded-xl border border-white/15 bg-white/10 px-4 text-xs font-semibold text-white hover:bg-white/15 transition-colors"
                    >
                      {syncState.completion ? 'Done' : 'Stop & Close'}
                    </button>
                  </Dialog.Close>
                </div>
              </div>
            ) : null}
          </Dialog.Content>
        </Dialog.Portal>
      )}
    </Dialog.Root>
  )
}
