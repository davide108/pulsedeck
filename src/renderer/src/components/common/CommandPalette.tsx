import { useMemo, useState } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { Command } from 'cmdk'
import {
  Disc,
  Download,
  Flame,
  Heart,
  Info,
  Layers,
  ListMusic,
  Mic2,
  PictureInPicture2,
  Play,
  Plus,
  Radio,
  Search,
  Settings,
  Shuffle,
  Sliders,
  Sparkles,
  Users
} from 'lucide-react'
import { ArtworkCover } from '@/components/common/ArtworkCover'
import { KeyBadge } from '@/components/common/KeyBadge'
import { useDownloadStore } from '@/store/useDownloadStore'
import { useLibraryStore } from '@/store/useLibraryStore'
import { usePlayerStore } from '@/store/usePlayerStore'
import { normalizeArtistKey, parseArtistList, pickPreferredArtistDisplayName } from '@shared/artists'
import { parsePartyExternalUrl } from '@shared/externalUrl'
import type { SettingsTabId, SmartViewId, TrackRecord } from '@shared/types'
import { formatBpm, formatDuration } from '@/utils/format'

const SETTINGS_CATEGORIES: Array<{ id: SettingsTabId; label: string; keywords: string }> = [
  { id: 'appearance', label: 'Settings: Appearance & Theme', keywords: 'theme accent deck colors reduced effects font size text scale compact comfortable large' },
  { id: 'playback', label: 'Settings: Playback & Transport', keywords: 'shuffle repeat seek step' },
  { id: 'automix', label: 'Settings: Auto-Mix & DJ Engine', keywords: 'crossfade bass swap tempo match cue' },
  { id: 'audio', label: 'Settings: Audio Output & PFL', keywords: 'headphone cue sink device replaygain limiter volume eq' },
  { id: 'library', label: 'Settings: Library & DSP Analyzer', keywords: 'bpm scan lyrics lrclib folders' },
  { id: 'party', label: 'Settings: Party Mode (LAN)', keywords: 'qr pin server port spotdl ytdlp downloads' },
  { id: 'updates', label: 'Settings: Software Updates', keywords: 'github version release check' },
  { id: 'shortcuts', label: 'Settings: Keyboard Shortcuts', keywords: 'hotkeys keys reset' }
]

const SMART_VIEW_ENTRIES: Array<{ id: SmartViewId; label: string; keywords: string }> = [
  { id: 'liked', label: 'Liked Songs', keywords: 'favorites heart' },
  { id: 'recently_added', label: 'Recently Added', keywords: 'new arrivals' },
  { id: 'most_played', label: 'Most Played', keywords: 'top rotation history' },
  { id: 'high_energy', label: 'High Energy', keywords: 'peak dance floor bpm' }
]

function matchesTokens(haystack: string, tokens: string[]): boolean {
  if (tokens.length === 0) return true
  const lower = haystack.toLowerCase()
  return tokens.every((tok) => lower.includes(tok))
}

function scoreTrack(track: TrackRecord, tokens: string[]): number {
  if (tokens.length === 0) return track.playCount || 0
  const titleLower = track.title.toLowerCase()
  const artistLower = track.artist.toLowerCase()
  const albumLower = track.album.toLowerCase()
  const bpmText = track.bpm ? String(Math.round(track.bpm)) : ''
  const keyText = `${track.camelotKey ?? ''} ${track.musicalKey ?? ''}`.toLowerCase()
  const full = `${titleLower} ${artistLower} ${albumLower} ${track.genre ?? ''} ${bpmText} ${keyText}`.toLowerCase()
  if (!tokens.every((t) => full.includes(t))) return -1

  let score = 10
  for (const tok of tokens) {
    if (titleLower.startsWith(tok)) score += 30
    else if (titleLower.includes(tok)) score += 18
    if (artistLower.startsWith(tok)) score += 20
    else if (artistLower.includes(tok)) score += 12
    if (keyText.includes(tok) || bpmText === tok) score += 15
  }
  return score
}

export function CommandPalette() {
  const commandPaletteOpen = useLibraryStore((s) => s.commandPaletteOpen)
  const setCommandPaletteOpen = useLibraryStore((s) => s.setCommandPaletteOpen)
  const allTracks = useLibraryStore((s) => s.allTracks)
  const playlists = useLibraryStore((s) => s.playlists)
  const setView = useLibraryStore((s) => s.setView)
  const setWorkspaceMode = useLibraryStore((s) => s.setWorkspaceMode)
  const setSelectedArtist = useLibraryStore((s) => s.setSelectedArtist)
  const setSelectedAlbum = useLibraryStore((s) => s.setSelectedAlbum)
  const openTrackInfo = useLibraryStore((s) => s.openTrackInfo)
  const openSettingsTab = useLibraryStore((s) => s.openSettingsTab)

  const activeTrack = usePlayerStore((s) => s.activeTrack)
  const autoDjEnabled = usePlayerStore((s) => s.autoDjConfig.enabled)
  const playTrack = usePlayerStore((s) => s.playTrack)
  const loadTrackToDeck = usePlayerStore((s) => s.loadTrackToDeck)
  const addTrackToAutoDjQueue = usePlayerStore((s) => s.addTrackToAutoDjQueue)
  const toggleAutoDj = usePlayerStore((s) => s.toggleAutoDj)
  const triggerManualCrossfade = usePlayerStore((s) => s.triggerManualCrossfade)
  const setNowPlayingOpen = usePlayerStore((s) => s.setNowPlayingOpen)
  const setMiniPlayer = usePlayerStore((s) => s.setMiniPlayer)
  const pushToast = usePlayerStore((s) => s.pushToast)
  const startDownload = useDownloadStore((s) => s.startDownload)

  const [query, setQuery] = useState('')
  const parsedLink = useMemo(() => parsePartyExternalUrl(query), [query])
  const tokens = useMemo(
    () =>
      query
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean),
    [query]
  )

  const closePalette = () => {
    setCommandPaletteOpen(false)
    setQuery('')
  }

  const matchedTracks = useMemo(() => {
    const scored: Array<{ track: TrackRecord; score: number }> = []
    for (const track of allTracks) {
      const score = scoreTrack(track, tokens)
      if (score >= 0) {
        scored.push({ track, score })
      }
    }
    scored.sort((a, b) => b.score - a.score || a.track.title.localeCompare(b.track.title))
    return scored.slice(0, 12).map((entry) => entry.track)
  }, [allTracks, tokens])

  const matchedArtists = useMemo(() => {
    const map = new Map<string, { name: string; count: number }>()
    for (const track of allTracks) {
      for (const parsed of parseArtistList(track.artist)) {
        const key = normalizeArtistKey(parsed)
        const existing = map.get(key)
        if (existing) {
          existing.name = pickPreferredArtistDisplayName(existing.name, parsed)
          existing.count += 1
        } else {
          map.set(key, { name: parsed, count: 1 })
        }
      }
    }
    return Array.from(map.values())
      .filter((a) => matchesTokens(`${a.name} artist`, tokens))
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 6)
  }, [allTracks, tokens])

  const matchedAlbums = useMemo(() => {
    const map = new Map<string, { album: string; artist: string; count: number }>()
    for (const track of allTracks) {
      const album = track.album?.trim() || 'Unknown Album'
      const artist = track.albumArtist?.trim() || track.artist?.trim() || 'Unknown Artist'
      const key = `${album.toLowerCase()}::${artist.toLowerCase()}`
      const existing = map.get(key)
      if (existing) {
        existing.count += 1
      } else {
        map.set(key, { album, artist, count: 1 })
      }
    }
    return Array.from(map.values())
      .filter((a) => matchesTokens(`${a.album} ${a.artist} album`, tokens))
      .sort((a, b) => a.album.localeCompare(b.album))
      .slice(0, 6)
  }, [allTracks, tokens])

  const matchedPlaylists = useMemo(
    () =>
      playlists
        .filter((p) => matchesTokens(`${p.name} ${p.description ?? ''} playlist`, tokens))
        .slice(0, 8),
    [playlists, tokens]
  )

  const matchedSmartViews = useMemo(
    () =>
      SMART_VIEW_ENTRIES.filter((s) => matchesTokens(`${s.label} ${s.keywords} smart view`, tokens)),
    [tokens]
  )

  const matchedSettings = useMemo(
    () =>
      SETTINGS_CATEGORIES.filter((cat) =>
        matchesTokens(`${cat.label} ${cat.keywords}`, tokens)
      ),
    [tokens]
  )

  const deckTargetTrack = matchedTracks[0] ?? activeTrack

  const djActions = useMemo(() => {
    const list: Array<{
      id: string
      label: string
      hint: string
      keywords: string
      run: () => void
      icon: 'download' | 'deck-a' | 'deck-b' | 'automix' | 'mix' | 'listen' | 'crate' | 'dj' | 'party' | 'lyrics' | 'pip' | 'info'
    }> = []

    const linkActions: typeof list = parsedLink
      ? [
          {
            id: 'download-link-library',
            label: `Download ${parsedLink.provider === 'spotify' ? 'Spotify' : 'YouTube'} Track to Library`,
            hint: parsedLink.normalizedUrl,
            keywords: 'download spotify youtube link external',
            icon: 'download',
            run: () => {
              void startDownload({
                source: parsedLink.provider === 'spotify' ? 'spotify-url' : 'youtube-url',
                title: parsedLink.provider === 'spotify' ? 'Spotify Track' : 'YouTube Track',
                artist: parsedLink.provider === 'spotify' ? 'Spotify' : 'YouTube',
                externalUrl: parsedLink.normalizedUrl,
                postAction: 'library'
              })
            }
          },
          {
            id: 'download-link-queue',
            label: `Download ${parsedLink.provider === 'spotify' ? 'Spotify' : 'YouTube'} Track & Add to Up Next`,
            hint: parsedLink.normalizedUrl,
            keywords: 'download spotify youtube link queue up next',
            icon: 'download',
            run: () => {
              void startDownload({
                source: parsedLink.provider === 'spotify' ? 'spotify-url' : 'youtube-url',
                title: parsedLink.provider === 'spotify' ? 'Spotify Track' : 'YouTube Track',
                artist: parsedLink.provider === 'spotify' ? 'Spotify' : 'YouTube',
                externalUrl: parsedLink.normalizedUrl,
                postAction: 'queue-next'
              })
            }
          }
        ]
      : []

    if (deckTargetTrack) {
      list.push(
        {
          id: 'load-deck-a',
          label: `Load "${deckTargetTrack.title}" to Deck A`,
          hint: deckTargetTrack.artist,
          keywords: `load deck a ${deckTargetTrack.title} ${deckTargetTrack.artist}`,
          icon: 'deck-a',
          run: () => {
            setWorkspaceMode('dj')
            void loadTrackToDeck('A', deckTargetTrack, { autoplay: false })
            pushToast({
              type: 'info',
              title: 'Loaded to Deck A',
              message: `${deckTargetTrack.title} — ${deckTargetTrack.artist}`
            })
          }
        },
        {
          id: 'load-deck-b',
          label: `Load "${deckTargetTrack.title}" to Deck B`,
          hint: deckTargetTrack.artist,
          keywords: `load deck b ${deckTargetTrack.title} ${deckTargetTrack.artist}`,
          icon: 'deck-b',
          run: () => {
            setWorkspaceMode('dj')
            void loadTrackToDeck('B', deckTargetTrack, { autoplay: false })
            pushToast({
              type: 'info',
              title: 'Loaded to Deck B',
              message: `${deckTargetTrack.title} — ${deckTargetTrack.artist}`
            })
          }
        }
      )
    }

    if (autoDjEnabled) {
      list.push({
        id: 'mix-next',
        label: 'Mix Next Track',
        hint: 'Trigger crossfade now',
        keywords: 'mix next crossfade skip deck',
        icon: 'mix',
        run: () => {
          void triggerManualCrossfade()
        }
      })
    }

    list.push(
      {
        id: 'toggle-automix',
        label: autoDjEnabled ? 'Turn Off Auto-Mix' : 'Turn On Auto-Mix',
        hint: 'Shortcut: D',
        keywords: 'toggle auto-mix automix dj transition',
        icon: 'automix',
        run: () => toggleAutoDj()
      },
      {
        id: 'mode-listen',
        label: 'Switch to Listen Mode',
        hint: 'Library & Discovery',
        keywords: 'workspace mode listen tracks library',
        icon: 'listen',
        run: () => setWorkspaceMode('listen')
      },
      {
        id: 'mode-crate',
        label: 'Switch to Crate Mode',
        hint: 'Folders & DSP Prep',
        keywords: 'workspace mode crate folders dsp',
        icon: 'crate',
        run: () => setWorkspaceMode('crate')
      },
      {
        id: 'mode-dj',
        label: 'Switch to DJ Booth',
        hint: 'Dual-Deck Mixer',
        keywords: 'workspace mode dj booth decks mixer',
        icon: 'dj',
        run: () => setWorkspaceMode('dj')
      },
      {
        id: 'mode-party',
        label: 'Switch to Party Hub',
        hint: 'LAN Crowd DJ',
        keywords: 'workspace mode party hub qr tv guest',
        icon: 'party',
        run: () => setWorkspaceMode('party')
      },
      {
        id: 'toggle-lyrics',
        label: 'Toggle Synced Lyrics',
        hint: 'Shortcut: L',
        keywords: 'lyrics karaoke overlay',
        icon: 'lyrics',
        run: () => setNowPlayingOpen(true, 'lyrics')
      },
      {
        id: 'mini-player',
        label: 'Switch to Mini-Player',
        hint: 'Compact always-on-top window',
        keywords: 'mini player pip compact',
        icon: 'pip',
        run: () => void setMiniPlayer(true)
      }
    )

    if (activeTrack) {
      list.push({
        id: 'track-info',
        label: `Inspect & Edit Tags: ${activeTrack.title}`,
        hint: 'Shortcut: I',
        keywords: `track info edit metadata tags ${activeTrack.title}`,
        icon: 'info',
        run: () => openTrackInfo(activeTrack)
      })
    }

    return [
      ...linkActions,
      ...list.filter((action) => matchesTokens(`${action.label} ${action.hint} ${action.keywords}`, tokens))
    ]
  }, [
    activeTrack,
    autoDjEnabled,
    deckTargetTrack,
    loadTrackToDeck,
    openTrackInfo,
    parsedLink,
    pushToast,
    setMiniPlayer,
    setNowPlayingOpen,
    setWorkspaceMode,
    startDownload,
    toggleAutoDj,
    tokens,
    triggerManualCrossfade
  ])

  const renderActionIcon = (kind: (typeof djActions)[number]['icon']) => {
    switch (kind) {
      case 'download':
        return <Download className="h-4 w-4 text-accentGlow" />
      case 'deck-a':
        return (
          <span className="flex h-5 w-5 items-center justify-center rounded border border-amber-400/40 bg-amber-500/15 font-mono text-[11px] font-bold text-amber-300">
            A
          </span>
        )
      case 'deck-b':
        return (
          <span className="flex h-5 w-5 items-center justify-center rounded border border-teal-400/40 bg-teal-500/15 font-mono text-[11px] font-bold text-teal-300">
            B
          </span>
        )
      case 'automix':
        return <Radio className="h-4 w-4 text-accent" />
      case 'mix':
        return <Shuffle className="h-4 w-4 text-accentGlow" />
      case 'crate':
        return <Layers className="h-4 w-4 text-slate-300" />
      case 'dj':
        return <Sliders className="h-4 w-4 text-slate-300" />
      case 'party':
        return <Users className="h-4 w-4 text-emerald-400" />
      case 'lyrics':
        return <Mic2 className="h-4 w-4 text-slate-300" />
      case 'pip':
        return <PictureInPicture2 className="h-4 w-4 text-slate-300" />
      case 'info':
        return <Info className="h-4 w-4 text-slate-300" />
      case 'listen':
      default:
        return <Play className="h-4 w-4 text-slate-300" />
    }
  }

  return (
    <Dialog.Root
      open={commandPaletteOpen}
      onOpenChange={(open) => {
        if (!open) closePalette()
        else setCommandPaletteOpen(true)
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70" />
        <Dialog.Content
          aria-modal="true"
          onEscapeKeyDown={(e) => {
            e.stopPropagation()
            closePalette()
          }}
          className="fixed left-1/2 top-[12%] z-50 w-full max-w-2xl -translate-x-1/2 overflow-hidden rounded-2xl border border-white/[0.12] bg-surface2 shadow-2xl focus-visible:outline-none"
        >
          <Dialog.Title className="sr-only">Command Palette</Dialog.Title>
          <Dialog.Description className="sr-only">
            Search tracks, artists, albums, playlists, DJ actions, and settings.
          </Dialog.Description>

          <Command label="Command Palette" shouldFilter={false} loop className="flex flex-col">
            <div className="flex items-center gap-2.5 border-b border-white/[0.08] bg-surfaceInset px-4 py-3">
              <Search className="h-4 w-4 shrink-0 text-slate-400" />
              <Command.Input
                autoFocus
                value={query}
                onValueChange={setQuery}
                placeholder="Search tracks, artists, albums, DJ actions, or settings..."
                aria-label="Command palette search"
                className="flex-1 bg-transparent text-sm text-white placeholder:text-slate-400 focus-visible:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="rounded px-1.5 py-0.5 text-[11px] text-slate-400 hover:bg-white/10 hover:text-white"
                >
                  Clear
                </button>
              )}
              <kbd className="rounded border border-white/15 bg-surface2 px-1.5 py-0.5 font-mono text-[11px] leading-none text-slate-300">
                ESC
              </kbd>
            </div>

            <Command.List className="max-h-[420px] overflow-y-auto p-2 space-y-2">
              {matchedTracks.length === 0 &&
                djActions.length === 0 &&
                matchedArtists.length === 0 &&
                matchedAlbums.length === 0 &&
                matchedPlaylists.length === 0 &&
                matchedSmartViews.length === 0 &&
                matchedSettings.length === 0 && (
                  <Command.Empty className="py-10 text-center text-xs text-slate-400">
                    No matching tracks, actions, or settings for &ldquo;{query}&rdquo;.
                  </Command.Empty>
                )}

              {matchedTracks.length > 0 && (
                <Command.Group
                  heading="Tracks"
                  className="px-1 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-slate-400"
                >
                  {matchedTracks.map((track) => (
                    <Command.Item
                      key={`track-${track.id}`}
                      value={`track-${track.id}-${track.title}`}
                      onSelect={() => {
                        void playTrack(track, allTracks)
                        closePalette()
                      }}
                      className="group flex cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2 text-xs text-slate-200 data-[selected=true]:bg-accent/15 data-[selected=true]:text-white"
                    >
                      <ArtworkCover
                        artworkPath={track.artworkPath}
                        alt={track.album}
                        className="h-8 w-8 shrink-0"
                        iconClassName="h-4 w-4"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold text-white">{track.title}</p>
                        <p className="truncate text-[11px] text-slate-400">
                          {track.artist} · {track.album}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <span className="font-mono text-[11px] tabular-nums text-slate-400">
                          {formatBpm(track.bpm)}
                        </span>
                        <KeyBadge
                          camelotKey={track.camelotKey}
                          musicalKey={track.musicalKey}
                          size="xs"
                        />
                        <span className="hidden sm:inline font-mono text-[11px] tabular-nums text-slate-400">
                          {formatDuration(track.duration)}
                        </span>
                      </div>
                      <div
                        className="flex shrink-0 items-center gap-1"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setWorkspaceMode('dj')
                            void loadTrackToDeck('A', track, { autoplay: false })
                            closePalette()
                          }}
                          title="Load to Deck A"
                          aria-label={`Load ${track.title} to Deck A`}
                          className="flex h-6 w-6 items-center justify-center rounded border border-amber-400/35 bg-amber-500/15 font-mono text-[11px] font-bold text-amber-300 hover:bg-amber-500/30"
                        >
                          A
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setWorkspaceMode('dj')
                            void loadTrackToDeck('B', track, { autoplay: false })
                            closePalette()
                          }}
                          title="Load to Deck B"
                          aria-label={`Load ${track.title} to Deck B`}
                          className="flex h-6 w-6 items-center justify-center rounded border border-teal-400/35 bg-teal-500/15 font-mono text-[11px] font-bold text-teal-300 hover:bg-teal-500/30"
                        >
                          B
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            addTrackToAutoDjQueue(track)
                            pushToast({
                              type: 'info',
                              title: 'Added to Queue',
                              message: `${track.title} queued next`
                            })
                            closePalette()
                          }}
                          title="Add to Up Next Queue"
                          aria-label={`Add ${track.title} to Queue`}
                          className="flex h-6 items-center gap-0.5 rounded border border-white/10 bg-surfaceInset px-1.5 font-mono text-[11px] text-slate-300 hover:bg-white/10 hover:text-white"
                        >
                          <Plus className="h-3 w-3" />
                          <span>Q</span>
                        </button>
                      </div>
                    </Command.Item>
                  ))}
                </Command.Group>
              )}

              {djActions.length > 0 && (
                <Command.Group
                  heading="Actions & Modes"
                  className="px-1 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-slate-400"
                >
                  {djActions.map((action) => (
                    <Command.Item
                      key={action.id}
                      value={action.id}
                      onSelect={() => {
                        action.run()
                        closePalette()
                      }}
                      className="flex cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2 text-xs text-slate-200 data-[selected=true]:bg-accent/15 data-[selected=true]:text-white"
                    >
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-surface1">
                        {renderActionIcon(action.icon)}
                      </span>
                      <span className="flex-1 truncate font-medium text-white">
                        {action.label}
                      </span>
                      <span className="shrink-0 text-[11px] text-slate-400">{action.hint}</span>
                    </Command.Item>
                  ))}
                </Command.Group>
              )}

              {(matchedPlaylists.length > 0 || matchedSmartViews.length > 0) && (
                <Command.Group
                  heading="Playlists & Smart Views"
                  className="px-1 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-slate-400"
                >
                  {matchedSmartViews.map((sv) => (
                    <Command.Item
                      key={`sv-${sv.id}`}
                      value={`sv-${sv.id}`}
                      onSelect={() => {
                        setNowPlayingOpen(false)
                        setView('smart', { smartView: sv.id })
                        closePalette()
                      }}
                      className="flex cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2 text-xs text-slate-200 data-[selected=true]:bg-accent/15 data-[selected=true]:text-white"
                    >
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-surface1">
                        {sv.id === 'liked' ? (
                          <Heart className="h-3.5 w-3.5 text-rose-400" />
                        ) : (
                          <Flame className="h-3.5 w-3.5 text-accent" />
                        )}
                      </span>
                      <span className="flex-1 truncate font-medium text-white">{sv.label}</span>
                      <span className="text-[11px] text-slate-400">Smart View</span>
                    </Command.Item>
                  ))}
                  {matchedPlaylists.map((pl) => (
                    <Command.Item
                      key={`pl-${pl.id}`}
                      value={`pl-${pl.id}-${pl.name}`}
                      onSelect={() => {
                        setNowPlayingOpen(false)
                        setView('playlist', { playlistId: pl.id })
                        closePalette()
                      }}
                      className="flex cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2 text-xs text-slate-200 data-[selected=true]:bg-accent/15 data-[selected=true]:text-white"
                    >
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-surface1">
                        <Sparkles className="h-3.5 w-3.5 text-accentGlow" />
                      </span>
                      <span className="flex-1 truncate font-medium text-white">{pl.name}</span>
                      <span className="font-mono text-[11px] tabular-nums text-slate-400">
                        {pl.trackCount} {pl.trackCount === 1 ? 'track' : 'tracks'}
                      </span>
                    </Command.Item>
                  ))}
                </Command.Group>
              )}

              {matchedArtists.length > 0 && (
                <Command.Group
                  heading="Artists"
                  className="px-1 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-slate-400"
                >
                  {matchedArtists.map((artist) => (
                    <Command.Item
                      key={`artist-${artist.name}`}
                      value={`artist-${artist.name}`}
                      onSelect={() => {
                        setNowPlayingOpen(false)
                        setSelectedArtist(artist.name)
                        setView('artists')
                        closePalette()
                      }}
                      className="flex cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2 text-xs text-slate-200 data-[selected=true]:bg-accent/15 data-[selected=true]:text-white"
                    >
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-surface1">
                        <Users className="h-3.5 w-3.5 text-slate-300" />
                      </span>
                      <span className="flex-1 truncate font-medium text-white">
                        {artist.name}
                      </span>
                      <span className="font-mono text-[11px] tabular-nums text-slate-400">
                        {artist.count} {artist.count === 1 ? 'track' : 'tracks'}
                      </span>
                    </Command.Item>
                  ))}
                </Command.Group>
              )}

              {matchedAlbums.length > 0 && (
                <Command.Group
                  heading="Albums"
                  className="px-1 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-slate-400"
                >
                  {matchedAlbums.map((alb) => (
                    <Command.Item
                      key={`album-${alb.album}-${alb.artist}`}
                      value={`album-${alb.album}-${alb.artist}`}
                      onSelect={() => {
                        setNowPlayingOpen(false)
                        setSelectedAlbum({ album: alb.album, artist: alb.artist })
                        setView('albums')
                        closePalette()
                      }}
                      className="flex cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2 text-xs text-slate-200 data-[selected=true]:bg-accent/15 data-[selected=true]:text-white"
                    >
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-surface1">
                        <Disc className="h-3.5 w-3.5 text-slate-300" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-white">{alb.album}</p>
                        <p className="truncate text-[11px] text-slate-400">{alb.artist}</p>
                      </div>
                      <span className="font-mono text-[11px] tabular-nums text-slate-400">
                        {alb.count} {alb.count === 1 ? 'track' : 'tracks'}
                      </span>
                    </Command.Item>
                  ))}
                </Command.Group>
              )}

              {matchedSettings.length > 0 && (
                <Command.Group
                  heading="Settings"
                  className="px-1 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-slate-400"
                >
                  {matchedSettings.map((cat) => (
                    <Command.Item
                      key={`settings-${cat.id}`}
                      value={`settings-${cat.id}`}
                      onSelect={() => {
                        openSettingsTab(cat.id)
                        closePalette()
                      }}
                      className="flex cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2 text-xs text-slate-200 data-[selected=true]:bg-accent/15 data-[selected=true]:text-white"
                    >
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-surface1">
                        <Settings className="h-3.5 w-3.5 text-slate-300" />
                      </span>
                      <span className="flex-1 truncate font-medium text-white">{cat.label}</span>
                      <ListMusic className="h-3.5 w-3.5 text-slate-400" />
                    </Command.Item>
                  ))}
                </Command.Group>
              )}
            </Command.List>
          </Command>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
