import { useEffect, useMemo, useRef, useState } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { Play, Users } from 'lucide-react'
import { ArtworkCover } from '@/components/common/ArtworkCover'
import { FilterBar } from '@/components/library/FilterBar'
import { TrackTable } from '@/components/library/TrackTable'
import { useLibraryStore } from '@/store/useLibraryStore'
import { usePlayerStore } from '@/store/usePlayerStore'
import {
  normalizeArtistKey,
  parseArtistList,
  pickPreferredArtistDisplayName
} from '@shared/artists'
import type { TrackRecord } from '@shared/types'

interface ArtistSummary {
  name: string
  tracks: TrackRecord[]
  albums: Array<{ album: string; artworkPath: string | null; count: number }>
  artworkPath: string | null
}

export function ArtistView() {
  const tracks = useLibraryStore((s) => s.tracks)
  const selectedArtist = useLibraryStore((s) => s.selectedArtist)
  const setSelectedArtist = useLibraryStore((s) => s.setSelectedArtist)
  const playTrack = usePlayerStore((s) => s.playTrack)

  const artists = useMemo<ArtistSummary[]>(() => {
    const byArtist = new Map<string, { name: string; tracks: TrackRecord[] }>()
    for (const track of tracks) {
      for (const parsedName of parseArtistList(track.artist)) {
        const key = normalizeArtistKey(parsedName)
        const existing = byArtist.get(key)
        if (existing) {
          existing.name = pickPreferredArtistDisplayName(existing.name, parsedName)
          existing.tracks.push(track)
        } else {
          byArtist.set(key, { name: parsedName, tracks: [track] })
        }
      }
    }

    const result: ArtistSummary[] = []
    for (const { name, tracks: list } of byArtist.values()) {
      const albumMap = new Map<string, { album: string; artworkPath: string | null; count: number }>()
      let artworkPath: string | null = null
      for (const tr of list) {
        if (!artworkPath && tr.artworkPath) artworkPath = tr.artworkPath
        const alb = tr.album?.trim() || 'Unknown Album'
        const prev = albumMap.get(alb)
        if (prev) {
          prev.count++
          if (!prev.artworkPath && tr.artworkPath) prev.artworkPath = tr.artworkPath
        } else {
          albumMap.set(alb, { album: alb, artworkPath: tr.artworkPath, count: 1 })
        }
      }
      result.push({
        name,
        tracks: list,
        albums: Array.from(albumMap.values()),
        artworkPath
      })
    }

    result.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
    return result
  }, [tracks])

  const activeArtist = useMemo(() => {
    if (artists.length === 0) return null
    if (selectedArtist) {
      const selectedKey = normalizeArtistKey(selectedArtist)
      const match = artists.find((a) => normalizeArtistKey(a.name) === selectedKey)
      if (match) return match
    }
    return artists[0]
  }, [artists, selectedArtist])

  const artistListRef = useRef<HTMLDivElement>(null)
  const [selectedAlbumFilter, setSelectedAlbumFilter] = useState<string | null>(null)
  const [showAllAlbums, setShowAllAlbums] = useState(false)

  useEffect(() => {
    setSelectedAlbumFilter(null)
    setShowAllAlbums(false)
  }, [activeArtist?.name])

  const displayedTracks = useMemo(() => {
    if (!activeArtist) return []
    if (!selectedAlbumFilter) return activeArtist.tracks
    return activeArtist.tracks.filter(
      (tr) => (tr.album?.trim() || 'Unknown Album') === selectedAlbumFilter
    )
  }, [activeArtist, selectedAlbumFilter])

  const artistVirtualizer = useVirtualizer({
    count: artists.length,
    getScrollElement: () => artistListRef.current,
    estimateSize: () => 56,
    gap: 4,
    overscan: 10
  })

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <FilterBar />

      {artists.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center p-10 text-center">
          <Users className="mb-3 h-10 w-10 text-slate-400" />
          <p className="text-sm font-semibold text-slate-300">No Artists Found</p>
          <p className="mt-1 text-xs text-slate-400">
            Adjust your filters or add a music folder to browse artists.
          </p>
        </div>
      ) : (
        <div className="flex flex-1 overflow-hidden">
          {/* Left Artist Directory */}
          <div
            ref={artistListRef}
            className="w-64 shrink-0 overflow-y-auto border-r border-white/[0.07] bg-surface1 p-2.5"
          >
            <div
              style={{
                height: `${artistVirtualizer.getTotalSize()}px`,
                width: '100%',
                position: 'relative'
              }}
            >
              {artistVirtualizer.getVirtualItems().map((virtualRow) => {
                const artist = artists[virtualRow.index]
                const selected = activeArtist?.name === artist.name
                return (
                  <button
                    key={artist.name}
                    type="button"
                    onClick={() => setSelectedArtist(artist.name)}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      height: `${virtualRow.size}px`,
                      transform: `translateY(${virtualRow.start}px)`
                    }}
                    className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors ${
                      selected
                        ? 'bg-accent/20 border border-accent/35 text-white'
                        : 'border border-transparent text-slate-300 hover:bg-white/[0.05] hover:text-white'
                    }`}
                  >
                    <ArtworkCover
                      artworkPath={artist.artworkPath}
                      alt={artist.name}
                      className="h-9 w-9"
                      iconClassName="h-4 w-4"
                      roundedClassName="rounded-full"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold">{artist.name}</p>
                      <p className="text-[11px] text-slate-400">
                        {artist.albums.length} {artist.albums.length === 1 ? 'album' : 'albums'} ·{' '}
                        {artist.tracks.length} {artist.tracks.length === 1 ? 'track' : 'tracks'}
                      </p>
                    </div>
                  </button>
                )
              })}
            </div>
          </div>

          {/* Right Artist Detail */}
          {activeArtist && (
            <div className="flex flex-1 flex-col overflow-hidden">
              <div className="border-b border-white/[0.07] bg-surface2 px-6 py-4">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-4 min-w-0">
                    <ArtworkCover
                      artworkPath={activeArtist.artworkPath}
                      alt={activeArtist.name}
                      className="h-14 w-14 shadow-glow"
                      iconClassName="h-6 w-6"
                      roundedClassName="rounded-full"
                    />
                    <div className="min-w-0">
                      <span className="text-[11px] font-semibold uppercase tracking-widest text-accentGlow">
                        Artist
                      </span>
                      <h2 className="truncate text-lg font-bold text-white">{activeArtist.name}</h2>
                      <p className="text-xs text-slate-400">
                        {activeArtist.albums.length}{' '}
                        {activeArtist.albums.length === 1 ? 'album' : 'albums'} ·{' '}
                        {displayedTracks.length}{' '}
                        {displayedTracks.length === 1 ? 'track' : 'tracks'}
                        {selectedAlbumFilter ? ` in "${selectedAlbumFilter}"` : ''}
                      </p>
                    </div>
                  </div>

                  {displayedTracks[0] && (
                    <button
                      type="button"
                      onClick={() => void playTrack(displayedTracks[0], displayedTracks)}
                      className="inline-flex h-9 items-center gap-2 rounded-xl bg-accent px-4 text-xs font-semibold text-white shadow-glow hover:brightness-110 transition-all"
                    >
                      <Play className="h-3.5 w-3.5" />
                      <span>{selectedAlbumFilter ? 'Play Album' : 'Play Artist'}</span>
                    </button>
                  )}
                </div>

                {/* Interactive Grouped Album Chips */}
                {activeArtist.albums.length > 0 && (
                  <div className="mt-3 flex items-center gap-2">
                    <div
                      className={`flex flex-1 items-center gap-2 ${
                        showAllAlbums
                          ? 'flex-wrap'
                          : 'overflow-x-auto pb-1'
                      }`}
                    >
                      {selectedAlbumFilter && (
                        <button
                          type="button"
                          onClick={() => setSelectedAlbumFilter(null)}
                          className="inline-flex shrink-0 items-center rounded-lg border border-white/15 bg-surfaceInset px-2.5 py-1.5 text-[11px] font-medium text-slate-300 hover:bg-white/10 hover:text-white transition-colors"
                        >
                          All Albums
                        </button>
                      )}
                      {activeArtist.albums.map((alb) => {
                        const isSelected = selectedAlbumFilter === alb.album
                        return (
                          <button
                            key={alb.album}
                            type="button"
                            aria-pressed={isSelected}
                            onClick={() =>
                              setSelectedAlbumFilter((prev) =>
                                prev === alb.album ? null : alb.album
                              )
                            }
                            className={`inline-flex shrink-0 items-center gap-2 rounded-lg border px-2.5 py-1 text-[11px] transition-colors ${
                              isSelected
                                ? 'border-accent/60 bg-accent/20 text-white'
                                : 'border-white/10 bg-surface1 text-slate-200 hover:border-white/20 hover:bg-white/[0.06]'
                            }`}
                          >
                            <ArtworkCover
                              artworkPath={alb.artworkPath}
                              alt={alb.album}
                              className="h-5 w-5"
                              iconClassName="h-3 w-3"
                              roundedClassName="rounded"
                            />
                            <span className="max-w-[160px] truncate font-medium">{alb.album}</span>
                            <span className="font-mono text-[11px] tabular-nums text-slate-400">
                              ({alb.count})
                            </span>
                          </button>
                        )
                      })}
                    </div>

                    {activeArtist.albums.length > 6 && (
                      <button
                        type="button"
                        onClick={() => setShowAllAlbums((prev) => !prev)}
                        className="shrink-0 rounded-lg border border-white/10 bg-surfaceInset px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:text-white transition-colors"
                      >
                        {showAllAlbums ? 'Show less' : `Show all (${activeArtist.albums.length})`}
                      </button>
                    )}
                  </div>
                )}
              </div>

              <TrackTable tracks={displayedTracks} />
            </div>
          )}
        </div>
      )}
    </div>
  )
}
