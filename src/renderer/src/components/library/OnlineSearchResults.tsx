import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Disc3,
  Download,
  Globe,
  Link2,
  ListPlus,
  Loader2,
  Wrench,
  X
} from 'lucide-react'
import { useDownloadStore } from '@/store/useDownloadStore'
import { useLibraryStore } from '@/store/useLibraryStore'
import { usePartyStore } from '@/store/usePartyStore'
import { parsePartyExternalUrl } from '@shared/externalUrl'
import type { ExternalCatalogResult } from '@shared/externalUrl'
import type {
  DesktopDownloadInput,
  DesktopDownloadJob,
  DesktopDownloadPostAction,
  DesktopExternalSearchResult
} from '@shared/types'
import { formatDuration } from '@/utils/format'

interface OnlineSearchResultsProps {
  query: string
  localMatchCount?: number
  compact?: boolean
  showDeckActions?: boolean
}

function normalizeMatchKey(title: string, artist: string): string {
  return `${title.trim().toLowerCase()}::${artist.trim().toLowerCase()}`
}

function getMatchingJob(
  jobs: DesktopDownloadJob[],
  opts: { externalUrl?: string | null; title: string; artist: string }
): DesktopDownloadJob | undefined {
  if (opts.externalUrl) {
    const byUrl = jobs.find((j) => j.externalUrl === opts.externalUrl)
    if (byUrl) return byUrl
  }
  const key = normalizeMatchKey(opts.title, opts.artist)
  return jobs.find((j) => normalizeMatchKey(j.title, j.artist) === key)
}

function ExternalArtworkThumb({
  src,
  alt,
  sizeClass,
  fallbackIcon
}: {
  src: string | null | undefined
  alt: string
  sizeClass: string
  fallbackIcon: 'link' | 'disc'
}) {
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    setFailed(false)
  }, [src])

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={alt}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${sizeClass} shrink-0 rounded-lg border border-white/10 object-cover`}
      />
    )
  }

  return (
    <div
      className={`flex ${sizeClass} shrink-0 items-center justify-center rounded-lg border border-white/10 bg-surfaceInset ${
        fallbackIcon === 'link' ? 'text-accentGlow' : 'text-slate-400'
      }`}
    >
      {fallbackIcon === 'link' ? <Link2 className="h-4 w-4" /> : <Disc3 className="h-4 w-4" />}
    </div>
  )
}

export function OnlineSearchResults({
  query,
  localMatchCount = 0,
  compact = false,
  showDeckActions = true
}: OnlineSearchResultsProps) {
  const allTracks = useLibraryStore((s) => s.allTracks)
  const jobs = useDownloadStore((s) => s.jobs)
  const startDownload = useDownloadStore((s) => s.startDownload)
  const cancelDownload = useDownloadStore((s) => s.cancelDownload)
  const clearFinished = useDownloadStore((s) => s.clearFinished)
  const openPartySetupModal = usePartyStore((s) => s.openSetupModal)

  const [searching, setSearching] = useState(false)
  const [searchResult, setSearchResult] = useState<DesktopExternalSearchResult | null>(null)
  const [manualExpanded, setManualExpanded] = useState(false)
  const searchSeqRef = useRef(0)

  const trimmedQuery = query.trim()
  const parsedLink = useMemo(() => parsePartyExternalUrl(trimmedQuery), [trimmedQuery])

  const ownedTrackKeys = useMemo(() => {
    const keys = new Set<string>()
    for (const track of allTracks) {
      keys.add(normalizeMatchKey(track.title, track.artist))
    }
    return keys
  }, [allTracks])

  useEffect(() => {
    setManualExpanded(false)
  }, [trimmedQuery])

  useEffect(() => {
    const searchApi = typeof window !== 'undefined' ? window.api?.downloads?.searchOnline : undefined
    if (!searchApi) {
      setSearchResult(null)
      setSearching(false)
      return
    }

    if (!parsedLink && trimmedQuery.length < 2) {
      searchSeqRef.current += 1
      setSearchResult(null)
      setSearching(false)
      return
    }

    const seq = ++searchSeqRef.current
    setSearching(true)

    const delayMs = parsedLink ? 60 : 300
    const timer = setTimeout(() => {
      void searchApi(trimmedQuery)
        .then((res) => {
          if (searchSeqRef.current !== seq) return
          setSearchResult(res)
          setSearching(false)
        })
        .catch(() => {
          if (searchSeqRef.current !== seq) return
          setSearchResult(null)
          setSearching(false)
        })
    }, delayMs)

    return () => {
      clearTimeout(timer)
    }
  }, [trimmedQuery, parsedLink])

  const visibleJobs = useMemo(
    () => jobs.filter((j) => j.status === 'queued' || j.status === 'downloading' || j.status === 'failed'),
    [jobs]
  )

  const handleAction = (
    input: Omit<DesktopDownloadInput, 'postAction'>,
    postAction: DesktopDownloadPostAction
  ) => {
    void startDownload({ ...input, postAction })
  }

  const handleResultAction = (
    item: ExternalCatalogResult,
    postAction: DesktopDownloadPostAction
  ) => {
    handleAction(
      {
        source: 'catalog-search',
        title: item.title,
        artist: item.artist,
        album: item.album,
        artworkUrl: item.artworkUrl
      },
      postAction
    )
  }

  const shouldRenderLinkCard = parsedLink !== null
  const shouldRenderCatalogBlock = !parsedLink && trimmedQuery.length >= 2

  if (visibleJobs.length === 0 && !shouldRenderLinkCard && !shouldRenderCatalogBlock) {
    return null
  }

  const collapseCatalog =
    shouldRenderCatalogBlock && localMatchCount > 5 && !manualExpanded
  const catalogResults =
    searchResult?.mode === 'search' ? searchResult.results : []
  const linkInfo =
    searchResult?.mode === 'link' && searchResult.link ? searchResult.link : null
  const linkJob = parsedLink
    ? getMatchingJob(jobs, {
        externalUrl: linkInfo?.normalizedUrl ?? parsedLink.normalizedUrl,
        title: linkInfo?.title ?? (parsedLink.provider === 'spotify' ? 'Spotify Track' : 'YouTube Track'),
        artist: linkInfo?.artist ?? (parsedLink.provider === 'spotify' ? 'Spotify' : 'YouTube')
      })
    : undefined

  return (
    <section
      data-online-search-results="true"
      aria-label="Online catalog & link downloads"
      className={`border-b border-white/[0.08] bg-surface1/80 ${
        compact ? 'px-3 py-2.5 space-y-2' : 'px-5 py-3 space-y-2.5'
      }`}
    >
      {/* Active / Failed Download Queue Strip */}
      {visibleJobs.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {visibleJobs.slice(0, 3).map((job) => (
            <div
              key={job.id}
              data-download-job={job.status}
              className={`flex min-w-0 items-center gap-2 rounded-lg border px-2.5 py-1 text-xs ${
                job.status === 'failed'
                  ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                  : 'border-accent/35 bg-accent/10 text-slate-100'
              }`}
            >
              {job.status === 'failed' ? (
                <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
              ) : (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-accentGlow" />
              )}
              <span className="max-w-[210px] truncate font-medium">
                {job.artist} — {job.title}
              </span>
              <span className="font-mono text-[11px] text-slate-300">
                {job.status === 'queued'
                  ? 'Queued'
                  : job.status === 'downloading'
                    ? 'Downloading…'
                    : 'Failed'}
              </span>
              {job.status === 'failed' && job.errorMessage?.includes('Tools Setup') && (
                <button
                  type="button"
                  onClick={() => openPartySetupModal(false)}
                  className="inline-flex items-center gap-1 rounded border border-white/15 bg-surface2 px-1.5 py-0.5 text-[11px] font-semibold text-white hover:border-white/25"
                >
                  <Wrench className="h-3 w-3" />
                  <span>Tools Setup</span>
                </button>
              )}
              {(job.status === 'queued' || job.status === 'downloading') && (
                <button
                  type="button"
                  onClick={() => void cancelDownload(job.id)}
                  aria-label={`Cancel download for ${job.title}`}
                  title="Cancel download"
                  className="text-slate-300 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ))}
          {visibleJobs.some((j) => j.status === 'failed') && (
            <button
              type="button"
              onClick={() => void clearFinished()}
              className="text-[11px] font-medium text-slate-400 hover:text-white"
            >
              Clear failed
            </button>
          )}
        </div>
      )}

      {/* Instant Detected Spotify / YouTube Link Card */}
      {parsedLink && (
        <div
          data-detected-link-card={parsedLink.provider}
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-accent/40 bg-surface2 px-3.5 py-2.5"
        >
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <ExternalArtworkThumb
              src={linkInfo?.artworkUrl}
              alt={linkInfo?.title ?? 'Detected track link'}
              sizeClass="h-10 w-10"
              fallbackIcon="link"
            />

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[11px] font-semibold uppercase ${
                    parsedLink.provider === 'spotify'
                      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                      : 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                  }`}
                >
                  {parsedLink.provider === 'spotify' ? 'Spotify Link' : 'YouTube Link'}
                </span>
                <p className="truncate text-xs font-semibold text-white">
                  {linkInfo
                    ? linkInfo.title
                    : searching
                      ? 'Resolving track link…'
                      : parsedLink.provider === 'spotify'
                        ? 'Spotify Track'
                        : 'YouTube Track'}
                </p>
              </div>
              <p className="mt-0.5 truncate text-[11px] text-slate-400">
                {linkInfo
                  ? `${linkInfo.artist} · ${parsedLink.normalizedUrl}`
                  : parsedLink.normalizedUrl}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {searchResult?.mode === 'link' && !searchResult.toolsAvailable && (
              <button
                type="button"
                onClick={() => openPartySetupModal(false)}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 transition-colors"
              >
                <Wrench className="h-3.5 w-3.5" />
                <span>Tools Setup</span>
              </button>
            )}

            {linkJob && (linkJob.status === 'queued' || linkJob.status === 'downloading') ? (
              <span className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-accent/40 bg-accent/15 px-3 text-xs font-semibold text-white">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-accentGlow" />
                <span>{linkJob.status === 'queued' ? 'Queued' : 'Downloading…'}</span>
              </span>
            ) : linkJob?.status === 'completed' ? (
              <span className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 text-xs font-semibold text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>Downloaded</span>
              </span>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() =>
                    handleAction(
                      {
                        source: parsedLink.provider === 'spotify' ? 'spotify-url' : 'youtube-url',
                        title:
                          linkInfo?.title ??
                          (parsedLink.provider === 'spotify' ? 'Spotify Track' : 'YouTube Track'),
                        artist:
                          linkInfo?.artist ??
                          (parsedLink.provider === 'spotify' ? 'Spotify' : 'YouTube'),
                        artworkUrl: linkInfo?.artworkUrl ?? null,
                        externalUrl: parsedLink.normalizedUrl
                      },
                      'library'
                    )
                  }
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-accent px-3 text-xs font-semibold text-white hover:brightness-110 transition-all"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    handleAction(
                      {
                        source: parsedLink.provider === 'spotify' ? 'spotify-url' : 'youtube-url',
                        title:
                          linkInfo?.title ??
                          (parsedLink.provider === 'spotify' ? 'Spotify Track' : 'YouTube Track'),
                        artist:
                          linkInfo?.artist ??
                          (parsedLink.provider === 'spotify' ? 'Spotify' : 'YouTube'),
                        artworkUrl: linkInfo?.artworkUrl ?? null,
                        externalUrl: parsedLink.normalizedUrl
                      },
                      'queue-next'
                    )
                  }
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/10 bg-surfaceInset px-2.5 text-xs font-medium text-slate-200 hover:border-white/20 hover:text-white transition-colors"
                >
                  <ListPlus className="h-3.5 w-3.5" />
                  <span>+ Up Next</span>
                </button>

                {showDeckActions && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        handleAction(
                          {
                            source:
                              parsedLink.provider === 'spotify' ? 'spotify-url' : 'youtube-url',
                            title:
                              linkInfo?.title ??
                              (parsedLink.provider === 'spotify'
                                ? 'Spotify Track'
                                : 'YouTube Track'),
                            artist:
                              linkInfo?.artist ??
                              (parsedLink.provider === 'spotify' ? 'Spotify' : 'YouTube'),
                            artworkUrl: linkInfo?.artworkUrl ?? null,
                            externalUrl: parsedLink.normalizedUrl
                          },
                          'deck-a'
                        )
                      }
                      aria-label="Download link to Deck A"
                      className="h-8 rounded-lg border border-deckA/40 bg-deckA/10 px-2 font-mono text-xs font-semibold text-deckA hover:bg-deckA/20 transition-colors"
                    >
                      Deck A
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleAction(
                          {
                            source:
                              parsedLink.provider === 'spotify' ? 'spotify-url' : 'youtube-url',
                            title:
                              linkInfo?.title ??
                              (parsedLink.provider === 'spotify'
                                ? 'Spotify Track'
                                : 'YouTube Track'),
                            artist:
                              linkInfo?.artist ??
                              (parsedLink.provider === 'spotify' ? 'Spotify' : 'YouTube'),
                            artworkUrl: linkInfo?.artworkUrl ?? null,
                            externalUrl: parsedLink.normalizedUrl
                          },
                          'deck-b'
                        )
                      }
                      aria-label="Download link to Deck B"
                      className="h-8 rounded-lg border border-deckB/40 bg-deckB/10 px-2 font-mono text-xs font-semibold text-deckB hover:bg-deckB/20 transition-colors"
                    >
                      Deck B
                    </button>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* Automatic Online Catalog Results */}
      {shouldRenderCatalogBlock && (
        collapseCatalog ? (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.08] bg-surface2/70 px-3 py-1.5 text-xs">
            <div className="flex items-center gap-2 text-slate-300">
              <Globe className="h-3.5 w-3.5 text-accentGlow" />
              <span>
                Online Catalog ·{' '}
                {searching
                  ? 'Searching…'
                  : `${catalogResults.length} ${catalogResults.length === 1 ? 'result' : 'results'}`}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setManualExpanded(true)}
              className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-surfaceInset px-2 py-0.5 text-[11px] font-semibold text-slate-200 hover:text-white"
            >
              <span>Show</span>
              <ChevronDown className="h-3 w-3" />
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                <Globe className="h-3.5 w-3.5 text-accentGlow" />
                <span>Online Catalog</span>
                {searching && <Loader2 className="h-3 w-3 animate-spin text-accentGlow" />}
              </div>

              <div className="flex items-center gap-2">
                {searchResult && !searchResult.toolsAvailable && (
                  <button
                    type="button"
                    onClick={() => openPartySetupModal(false)}
                    className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/25"
                  >
                    <Wrench className="h-3 w-3" />
                    <span>Tools Setup</span>
                  </button>
                )}
                {localMatchCount > 5 && manualExpanded && (
                  <button
                    type="button"
                    onClick={() => setManualExpanded(false)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 hover:text-white"
                  >
                    <span>Hide</span>
                    <ChevronUp className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>

            {searching && catalogResults.length === 0 ? (
              <div className="rounded-lg border border-white/[0.06] bg-surface2/60 px-3 py-2 text-xs text-slate-400">
                Searching external catalog for &ldquo;{trimmedQuery}&rdquo;…
              </div>
            ) : catalogResults.length === 0 ? (
              <div className="rounded-lg border border-white/[0.06] bg-surface2/60 px-3 py-2 text-xs text-slate-400">
                No external catalog results found. Try pasting a Spotify or YouTube link.
              </div>
            ) : (
              <div className={`space-y-1.5 ${compact ? 'max-h-52 overflow-y-auto pr-1' : ''}`}>
                {catalogResults.map((item) => {
                  const alreadyOwned = ownedTrackKeys.has(
                    normalizeMatchKey(item.title, item.artist)
                  )
                  const matchingJob = getMatchingJob(jobs, {
                    title: item.title,
                    artist: item.artist
                  })

                  return (
                    <div
                      key={item.id}
                      data-online-catalog-row="true"
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-surface2 px-3 py-2"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
                        <ExternalArtworkThumb
                          src={item.artworkUrl}
                          alt={item.title}
                          sizeClass="h-9 w-9"
                          fallbackIcon="disc"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold text-white">{item.title}</p>
                          <p className="truncate text-[11px] text-slate-400">
                            {item.artist}
                            {item.album ? ` · ${item.album}` : ''}
                            {item.durationSec != null
                              ? ` · ${formatDuration(item.durationSec)}`
                              : ''}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {alreadyOwned ? (
                          <span className="inline-flex h-7 items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-2.5 text-[11px] font-semibold text-emerald-300">
                            <CheckCircle2 className="h-3 w-3" />
                            <span>In Library</span>
                          </span>
                        ) : matchingJob &&
                          (matchingJob.status === 'queued' ||
                            matchingJob.status === 'downloading') ? (
                          <span className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-accent/40 bg-accent/15 px-2.5 text-[11px] font-semibold text-white">
                            <Loader2 className="h-3 w-3 animate-spin text-accentGlow" />
                            <span>
                              {matchingJob.status === 'queued' ? 'Queued' : 'Downloading…'}
                            </span>
                          </span>
                        ) : matchingJob?.status === 'completed' ? (
                          <span className="inline-flex h-7 items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-2.5 text-[11px] font-semibold text-emerald-300">
                            <CheckCircle2 className="h-3 w-3" />
                            <span>Added</span>
                          </span>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => handleResultAction(item, 'library')}
                              aria-label={`Download ${item.title} by ${item.artist}`}
                              className="inline-flex h-7 items-center gap-1 rounded-lg bg-accent px-2.5 text-[11px] font-semibold text-white hover:brightness-110 transition-all"
                            >
                              <Download className="h-3 w-3" />
                              <span>Download</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleResultAction(item, 'queue-next')}
                              aria-label={`Download ${item.title} and add to Up Next`}
                              title="Download & add to Up Next"
                              className="inline-flex h-7 items-center gap-1 rounded-lg border border-white/10 bg-surfaceInset px-2 text-[11px] font-medium text-slate-200 hover:border-white/20 hover:text-white transition-colors"
                            >
                              <ListPlus className="h-3 w-3" />
                              <span>+ Up Next</span>
                            </button>

                            {showDeckActions && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleResultAction(item, 'deck-a')}
                                  aria-label={`Download ${item.title} to Deck A`}
                                  title="Download & load onto Deck A"
                                  className="h-7 rounded-lg border border-deckA/40 bg-deckA/10 px-2 font-mono text-[11px] font-semibold text-deckA hover:bg-deckA/20 transition-colors"
                                >
                                  A
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleResultAction(item, 'deck-b')}
                                  aria-label={`Download ${item.title} to Deck B`}
                                  title="Download & load onto Deck B"
                                  className="h-7 rounded-lg border border-deckB/40 bg-deckB/10 px-2 font-mono text-[11px] font-semibold text-deckB hover:bg-deckB/20 transition-colors"
                                >
                                  B
                                </button>
                              </>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )
      )}
    </section>
  )
}
