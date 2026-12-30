import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent
} from '@dnd-kit/core'
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import * as Dialog from '@radix-ui/react-dialog'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  FolderOpen,
  FolderPlus,
  GripVertical,
  Heart,
  Info,
  ListPlus,
  Music,
  Pencil,
  Play,
  Shuffle,
  Smartphone,
  Trash2,
  X
} from 'lucide-react'
import { ArtworkCover } from '@/components/common/ArtworkCover'
import { ContextMenu, type ContextMenuItem } from '@/components/common/ContextMenu'
import { EnergyMeter } from '@/components/common/EnergyMeter'
import { KeyBadge } from '@/components/common/KeyBadge'
import { PlaylistSyncModal } from '@/components/library/PlaylistSyncModal'
import { useLibraryStore } from '@/store/useLibraryStore'
import { usePlayerStore } from '@/store/usePlayerStore'
import type {
  PlaylistRecord,
  PlaylistSyncSource,
  TrackMetadataUpdateInput,
  TrackQueryFilter,
  TrackRecord,
  TrackTableColumnsConfig
} from '@shared/types'
import { formatBpm, formatDuration, formatRelativeDate, getFileManagerLabel } from '@/utils/format'

export interface PlaylistTrackActions {
  onMoveUp: (index: number) => void
  onMoveDown: (index: number) => void
  onRemove: (trackId: number) => void
  onReorder?: (orderedTrackIds: number[]) => void
  canDragReorder?: boolean
}

interface TrackTableProps {
  tracks?: TrackRecord[]
  playlistActions?: PlaylistTrackActions
  emptyTitle?: string
  emptyDescription?: string
}

interface TrackRowProps {
  track: TrackRecord
  index: number
  topPx: number
  sizePx: number
  gridTemplateColumns: string
  visibleColumns: TrackTableColumnsConfig
  tracksLength: number
  isActive: boolean
  isPlaying: boolean
  isSelected: boolean
  isFocused: boolean
  showDragHandle: boolean
  canDragReorder: boolean
  playlistActions?: PlaylistTrackActions
  onSelectCheckbox: (trackId: number, index: number, shiftKey: boolean) => void
  onRowClick: (e: MouseEvent<HTMLDivElement>, trackId: number, index: number) => void
  onRowDoubleClick: (track: TrackRecord) => void
  onRowContextMenu: (e: MouseEvent<HTMLDivElement>, track: TrackRecord) => void
  onPlayTrack: (track: TrackRecord) => void
  onToggleLike: (trackId: number) => void
}

function TrackRow({
  track,
  index,
  topPx,
  sizePx,
  gridTemplateColumns,
  visibleColumns,
  tracksLength,
  isActive,
  isPlaying,
  isSelected,
  isFocused,
  showDragHandle,
  canDragReorder,
  playlistActions,
  onSelectCheckbox,
  onRowClick,
  onRowDoubleClick,
  onRowContextMenu,
  onPlayTrack,
  onToggleLike
}: TrackRowProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging
  } = useSortable({
    id: track.id,
    disabled: !canDragReorder
  })

  return (
    <div
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        width: '100%',
        height: `${sizePx}px`,
        transform: `translateY(${topPx}px)`,
        zIndex: isDragging ? 30 : undefined
      }}
    >
      <div
        ref={setNodeRef}
        data-track-row
        role="row"
        aria-selected={isSelected}
        style={{
          height: '100%',
          gridTemplateColumns,
          transform: CSS.Transform.toString(transform),
          transition
        }}
        onClick={(e) => onRowClick(e, track.id, index)}
        onDoubleClick={() => onRowDoubleClick(track)}
        onContextMenu={(e) => onRowContextMenu(e, track)}
        className={`group relative grid items-center gap-3 rounded-lg px-2.5 transition-colors select-none before:absolute before:left-0 before:top-1.5 before:bottom-1.5 before:w-[3px] before:rounded-r-full ${
          isDragging
            ? 'border border-accent/60 bg-surface2 shadow-xl'
            : isSelected
              ? 'border border-accent/40 bg-accent/[0.13] before:bg-accent before:opacity-100'
              : isFocused
                ? 'border border-accent/45 bg-surface2/80'
                : isActive
                  ? 'border border-accent/25 bg-accent/[0.09] before:bg-accent before:opacity-100'
                  : 'border border-transparent before:opacity-0 hover:bg-white/[0.035]'
        }`}
      >
        {/* Selection Checkbox */}
        <div
          className="flex items-center justify-center"
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <input
            type="checkbox"
            checked={isSelected}
            onChange={() => undefined}
            onClick={(e) => onSelectCheckbox(track.id, index, e.shiftKey)}
            aria-label={`Select ${track.title}`}
            className="h-3.5 w-3.5 cursor-pointer rounded border border-white/25 bg-surfaceInset accent-accent"
          />
        </div>

        {/* Playlist Drag Handle */}
        {showDragHandle && (
          <div
            className="flex items-center justify-center"
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              {...attributes}
              {...listeners}
              disabled={!canDragReorder}
              title={
                canDragReorder
                  ? `Drag to reorder ${track.title}`
                  : 'Clear filters/sort to drag-reorder'
              }
              aria-label={`Drag to reorder ${track.title}`}
              className="flex h-6 w-6 cursor-grab items-center justify-center rounded text-slate-400 hover:bg-white/10 hover:text-white active:cursor-grabbing disabled:cursor-not-allowed disabled:opacity-30"
            >
              <GripVertical className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Index / Play Trigger */}
        <div
          className="flex items-center justify-center"
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => onPlayTrack(track)}
            title={isActive && isPlaying ? 'Playing' : `Play ${track.title}`}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-accent hover:text-white transition-colors"
          >
            {isActive && isPlaying ? (
              <span className="flex items-end gap-0.5 h-3">
                <span className="w-0.5 h-2 bg-accentGlow animate-pulse rounded-full" />
                <span className="w-0.5 h-3 bg-accent animate-pulse rounded-full" />
                <span className="w-0.5 h-1.5 bg-accentGlow animate-pulse rounded-full" />
              </span>
            ) : (
              <>
                <span className="font-mono text-[11px] tabular-nums text-slate-400 group-hover:hidden">
                  {index + 1}
                </span>
                <Play className="hidden h-3.5 w-3.5 group-hover:block" />
              </>
            )}
          </button>
        </div>

        {/* Artwork + Title / Artist */}
        <div className="flex min-w-0 items-center gap-3">
          <ArtworkCover
            artworkPath={track.artworkPath}
            alt={track.album}
            className="h-9 w-9"
            iconClassName="h-4 w-4"
          />
          <div className="min-w-0 flex-1">
            <p
              className={`truncate text-xs font-semibold ${
                isActive ? 'text-accentGlow' : 'text-slate-100'
              }`}
            >
              {track.title}
            </p>
            <p className="truncate text-[11px] text-slate-400">{track.artist}</p>
          </div>
        </div>

        {/* Album */}
        {visibleColumns.album && (
          <div className="min-w-0 truncate text-xs text-slate-300">{track.album}</div>
        )}

        {/* Genre */}
        {visibleColumns.genre && (
          <div className="min-w-0">
            {track.genre ? (
              <span className="block truncate text-xs text-slate-300">{track.genre}</span>
            ) : (
              <span className="text-xs text-slate-400">—</span>
            )}
          </div>
        )}

        {/* BPM */}
        {visibleColumns.bpm && (
          <div className="text-right font-mono text-xs tabular-nums text-slate-200">
            {formatBpm(track.bpm)}
          </div>
        )}

        {/* Camelot KeyBadge */}
        {visibleColumns.key && (
          <div>
            <KeyBadge
              camelotKey={track.camelotKey}
              musicalKey={track.musicalKey}
              size="xs"
            />
          </div>
        )}

        {/* EnergyMeter */}
        {visibleColumns.energy && (
          <div>
            <EnergyMeter energy={track.energy} />
          </div>
        )}

        {/* Like / Heart */}
        {visibleColumns.liked && (
          <div
            className="flex items-center justify-center"
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => onToggleLike(track.id)}
              title={track.isLiked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
              aria-label={track.isLiked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
              className={`flex h-7 w-7 items-center justify-center rounded-lg transition-all ${
                track.isLiked
                  ? 'text-rose-400 hover:bg-rose-500/15 hover:text-rose-300 opacity-100'
                  : `text-slate-400 hover:bg-white/10 hover:text-rose-400 ${
                      isActive
                        ? 'opacity-80'
                        : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
                    }`
              }`}
            >
              <Heart className={`h-3.5 w-3.5 ${track.isLiked ? 'fill-rose-400' : ''}`} />
            </button>
          </div>
        )}

        {/* Duration */}
        {visibleColumns.duration && (
          <div className="text-right font-mono text-xs tabular-nums text-slate-400">
            {formatDuration(track.duration)}
          </div>
        )}

        {/* Playlist Date Added */}
        {playlistActions && (
          <div
            className="truncate text-right font-mono text-[11px] tabular-nums text-slate-400"
            title={
              (track.playlistAddedAt ?? track.addedAt)
                ? new Date(track.playlistAddedAt ?? track.addedAt).toLocaleString()
                : undefined
            }
          >
            {formatRelativeDate(track.playlistAddedAt ?? track.addedAt)}
          </div>
        )}

        {/* Playlist Reorder / Remove */}
        {playlistActions && (
          <div
            className="flex items-center justify-end gap-0.5"
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              disabled={index === 0}
              onClick={() => playlistActions.onMoveUp(index)}
              title="Move up"
              aria-label={`Move ${track.title} up`}
              className="flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:bg-white/10 hover:text-white disabled:opacity-25"
            >
              <ArrowUp className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={index === tracksLength - 1}
              onClick={() => playlistActions.onMoveDown(index)}
              title="Move down"
              aria-label={`Move ${track.title} down`}
              className="flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:bg-white/10 hover:text-white disabled:opacity-25"
            >
              <ArrowDown className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => playlistActions.onRemove(track.id)}
              title="Remove from playlist"
              aria-label={`Remove ${track.title} from playlist`}
              className="flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:bg-rose-500/20 hover:text-rose-300"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

export function TrackTable({
  tracks: tracksProp,
  playlistActions,
  emptyTitle,
  emptyDescription
}: TrackTableProps) {
  const storeTracks = useLibraryStore((s) => s.tracks)
  const folders = useLibraryStore((s) => s.folders)
  const playlists = useLibraryStore((s) => s.playlists)
  const filter = useLibraryStore((s) => s.filter)
  const visibleColumns = useLibraryStore((s) => s.visibleTableColumns)
  const toggleSort = useLibraryStore((s) => s.toggleSort)
  const setFilter = useLibraryStore((s) => s.setFilter)
  const resetFilter = useLibraryStore((s) => s.resetFilter)
  const addFolder = useLibraryStore((s) => s.addFolder)
  const addTrackToPlaylist = useLibraryStore((s) => s.addTrackToPlaylist)
  const updateTrackMetadata = useLibraryStore((s) => s.updateTrackMetadata)
  const revealTrackInFolder = useLibraryStore((s) => s.revealTrackInFolder)
  const openTrackInfo = useLibraryStore((s) => s.openTrackInfo)
  const toggleTrackLike = useLibraryStore((s) => s.toggleTrackLike)

  const activeTrackId = usePlayerStore((s) => s.activeTrack?.id ?? null)
  const isPlaying = usePlayerStore((s) => s.isPlaying)
  const playTrack = usePlayerStore((s) => s.playTrack)
  const crossfadeToTrack = usePlayerStore((s) => s.crossfadeToTrack)
  const addTrackToAutoDjQueue = usePlayerStore((s) => s.addTrackToAutoDjQueue)
  const pushToast = usePlayerStore((s) => s.pushToast)

  const tracks = tracksProp ?? storeTracks
  const parentRef = useRef<HTMLDivElement>(null)
  const selectAllRef = useRef<HTMLInputElement>(null)

  const [selectedIds, setSelectedIds] = useState<Set<number>>(() => new Set())
  const [focusedIndex, setFocusedIndex] = useState<number | null>(null)
  const [anchorIndex, setAnchorIndex] = useState<number | null>(null)
  const [batchPlaylistOpen, setBatchPlaylistOpen] = useState(false)
  const [batchTagModalOpen, setBatchTagModalOpen] = useState(false)
  const [batchArtist, setBatchArtist] = useState('')
  const [batchAlbum, setBatchAlbum] = useState('')
  const [batchGenre, setBatchGenre] = useState('')
  const [batchYear, setBatchYear] = useState('')
  const [batchSaving, setBatchSaving] = useState(false)
  const [syncSource, setSyncSource] = useState<PlaylistSyncSource | null>(null)

  const [contextState, setContextState] = useState<{
    x: number
    y: number
    track: TrackRecord
  } | null>(null)

  // Keep selectedIds pruned to active track list
  useEffect(() => {
    const validIds = new Set(tracks.map((t) => t.id))
    setSelectedIds((prev) => {
      let changed = false
      const next = new Set<number>()
      for (const id of prev) {
        if (validIds.has(id)) {
          next.add(id)
        } else {
          changed = true
        }
      }
      return changed ? next : prev
    })
    setFocusedIndex((prev) => (prev !== null && prev >= tracks.length ? null : prev))
  }, [tracks])

  const selectedTracks = useMemo(
    () => tracks.filter((t) => selectedIds.has(t.id)),
    [tracks, selectedIds]
  )

  const allSelected = tracks.length > 0 && selectedTracks.length === tracks.length
  const partiallySelected = selectedTracks.length > 0 && selectedTracks.length < tracks.length

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = partiallySelected
    }
  }, [partiallySelected])

  const rowVirtualizer = useVirtualizer({
    count: tracks.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 58,
    scrollPaddingStart: 42,
    initialRect: { width: 1024, height: 600 },
    overscan: 12
  })

  const showDragHandle = Boolean(playlistActions?.onReorder)
  const canDragReorder = Boolean(
    playlistActions?.onReorder && playlistActions.canDragReorder !== false
  )

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )

  const { gridTemplateColumns, minTableWidth } = useMemo(() => {
    const cols: Array<{ def: string; minPx: number }> = [
      { def: '32px', minPx: 32 }
    ]
    if (showDragHandle) {
      cols.push({ def: '28px', minPx: 28 })
    }
    cols.push({ def: '36px', minPx: 36 })
    cols.push({ def: 'minmax(220px, 2.2fr)', minPx: 220 })
    if (visibleColumns.album) cols.push({ def: 'minmax(130px, 1.2fr)', minPx: 130 })
    if (visibleColumns.genre) cols.push({ def: '110px', minPx: 110 })
    if (visibleColumns.bpm) cols.push({ def: '70px', minPx: 70 })
    if (visibleColumns.key) cols.push({ def: '74px', minPx: 74 })
    if (visibleColumns.energy) cols.push({ def: '100px', minPx: 100 })
    if (visibleColumns.liked) cols.push({ def: '34px', minPx: 34 })
    if (visibleColumns.duration) cols.push({ def: '66px', minPx: 66 })
    if (playlistActions) {
      cols.push({ def: '92px', minPx: 92 })
      cols.push({ def: '84px', minPx: 84 })
    }

    const sumMin = cols.reduce((acc, c) => acc + c.minPx, 0)
    const gapTotal = Math.max(0, cols.length - 1) * 12 + 40
    return {
      gridTemplateColumns: cols.map((c) => c.def).join(' '),
      minTableWidth: sumMin + gapTotal
    }
  }, [showDragHandle, visibleColumns, playlistActions])

  const selectRange = (fromIdx: number, toIdx: number) => {
    const start = Math.max(0, Math.min(fromIdx, toIdx))
    const end = Math.min(tracks.length - 1, Math.max(fromIdx, toIdx))
    const next = new Set<number>()
    for (let i = start; i <= end; i++) {
      next.add(tracks[i].id)
    }
    setSelectedIds(next)
  }

  const handleSelectCheckbox = (trackId: number, index: number, shiftKey: boolean) => {
    setFocusedIndex(index)
    if (shiftKey && anchorIndex !== null) {
      selectRange(anchorIndex, index)
      return
    }
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(trackId)) next.delete(trackId)
      else next.add(trackId)
      return next
    })
    setAnchorIndex(index)
  }

  const handleRowClick = (e: MouseEvent<HTMLDivElement>, trackId: number, index: number) => {
    setFocusedIndex(index)
    if (e.shiftKey && anchorIndex !== null) {
      selectRange(anchorIndex, index)
      return
    }
    if (e.ctrlKey || e.metaKey) {
      setSelectedIds((prev) => {
        const next = new Set(prev)
        if (next.has(trackId)) next.delete(trackId)
        else next.add(trackId)
        return next
      })
      setAnchorIndex(index)
      return
    }
    setAnchorIndex(index)
  }

  const handleToggleAll = () => {
    if (allSelected) {
      setSelectedIds(new Set())
    } else {
      setSelectedIds(new Set(tracks.map((t) => t.id)))
    }
  }

  const handleDragEnd = (event: DragEndEvent) => {
    if (!canDragReorder || !playlistActions?.onReorder) return
    const { active, over } = event
    if (!over || active.id === over.id) return
    const oldIndex = tracks.findIndex((t) => t.id === Number(active.id))
    const newIndex = tracks.findIndex((t) => t.id === Number(over.id))
    if (oldIndex < 0 || newIndex < 0 || oldIndex === newIndex) return
    const reordered = arrayMove(tracks, oldIndex, newIndex)
    playlistActions.onReorder(reordered.map((t) => t.id))
  }

  const handleTableKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (tracks.length === 0) return
    const target = e.target as HTMLElement | null
    const isInput =
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
      if (isInput && target.type !== 'checkbox') return
      e.preventDefault()
      setSelectedIds(new Set(tracks.map((t) => t.id)))
      return
    }

    if (e.key === 'Escape') {
      if (selectedIds.size > 0) {
        e.preventDefault()
        setSelectedIds(new Set())
        setBatchPlaylistOpen(false)
      }
      return
    }

    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (isInput && target.type !== 'checkbox') return
      e.preventDefault()
      const delta = e.key === 'ArrowDown' ? 1 : -1
      const current = focusedIndex ?? (e.key === 'ArrowDown' ? -1 : tracks.length)
      const nextIdx = Math.max(0, Math.min(tracks.length - 1, current + delta))
      setFocusedIndex(nextIdx)
      rowVirtualizer.scrollToIndex(nextIdx, { align: 'auto' })
      if (e.shiftKey && anchorIndex !== null) {
        selectRange(anchorIndex, nextIdx)
      } else {
        setSelectedIds(new Set([tracks[nextIdx].id]))
        setAnchorIndex(nextIdx)
      }
      return
    }

    if (e.key === 'Enter') {
      if (target instanceof HTMLButtonElement || isInput) return
      if (focusedIndex !== null && tracks[focusedIndex]) {
        e.preventDefault()
        void playTrack(tracks[focusedIndex], tracks)
      }
      return
    }

    if (e.code === 'Space') {
      if (target instanceof HTMLButtonElement || isInput) return
      if (focusedIndex !== null && tracks[focusedIndex]) {
        e.preventDefault()
        e.stopPropagation()
        handleSelectCheckbox(tracks[focusedIndex].id, focusedIndex, e.shiftKey)
      }
    }
  }

  const handleBatchAddToPlaylist = async (playlist: PlaylistRecord) => {
    setBatchPlaylistOpen(false)
    for (const track of selectedTracks) {
      await addTrackToPlaylist(playlist.id, track.id)
    }
    pushToast({
      type: 'info',
      title: `Added ${selectedTracks.length} track(s)`,
      message: `Saved to playlist "${playlist.name}".`
    })
  }

  const handleBatchLoadToQueue = () => {
    for (const track of selectedTracks) {
      addTrackToAutoDjQueue(track)
    }
    pushToast({
      type: 'info',
      title: `Queued ${selectedTracks.length} track(s)`,
      message: 'Locked into the Up Next DJ queue.'
    })
  }

  const handleOpenBatchEdit = () => {
    if (selectedTracks.length === 1) {
      openTrackInfo(selectedTracks[0])
      return
    }
    setBatchArtist('')
    setBatchAlbum('')
    setBatchGenre('')
    setBatchYear('')
    setBatchTagModalOpen(true)
  }

  const handleSaveBatchTags = async () => {
    const patch: TrackMetadataUpdateInput = {}
    if (batchArtist.trim()) patch.artist = batchArtist.trim()
    if (batchAlbum.trim()) patch.album = batchAlbum.trim()
    if (batchGenre.trim()) patch.genre = batchGenre.trim()
    if (batchYear.trim()) {
      const parsedYear = Number(batchYear.trim())
      if (Number.isInteger(parsedYear) && parsedYear >= 1900 && parsedYear <= 2100) {
        patch.year = parsedYear
      }
    }
    if (Object.keys(patch).length === 0) {
      setBatchTagModalOpen(false)
      return
    }
    setBatchSaving(true)
    try {
      for (const track of selectedTracks) {
        await updateTrackMetadata(track.id, patch)
      }
      pushToast({
        type: 'info',
        title: 'Batch Metadata Updated',
        message: `Updated tags on ${selectedTracks.length} track(s).`
      })
      setBatchTagModalOpen(false)
    } finally {
      setBatchSaving(false)
    }
  }

  const renderSortHeader = (
    label: string,
    column: NonNullable<TrackQueryFilter['sortBy']>,
    align: 'left' | 'right' = 'left'
  ) => {
    const active = filter.sortBy === column
    return (
      <button
        type="button"
        onClick={() => toggleSort(column)}
        className={`inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider transition-colors ${
          align === 'right' ? 'justify-end' : ''
        } ${active ? 'text-accentGlow' : 'text-slate-400 hover:text-white'}`}
      >
        <span>{label}</span>
        {active ? (
          filter.sortDir === 'desc' ? (
            <ArrowDown className="h-3 w-3" />
          ) : (
            <ArrowUp className="h-3 w-3" />
          )
        ) : (
          <ArrowUpDown className="h-3 w-3 opacity-35" />
        )}
      </button>
    )
  }

  const contextMenuItems = useMemo<ContextMenuItem[]>(() => {
    if (!contextState) return []
    const { track } = contextState
    const playlistChildren: ContextMenuItem[] =
      playlists.length > 0
        ? playlists.map((pl) => ({
            id: `pl-${pl.id}`,
            label: pl.name,
            icon: <ListPlus className="h-3.5 w-3.5" />,
            onClick: () => void addTrackToPlaylist(pl.id, track.id)
          }))
        : [
            {
              id: 'no-pl',
              label: 'Create a playlist in sidebar first',
              disabled: true
            }
          ]

    const items: ContextMenuItem[] = [
      {
        id: 'play-now',
        label: 'Play Now',
        icon: <Play className="h-3.5 w-3.5" />,
        onClick: () => void playTrack(track, tracks)
      },
      {
        id: 'crossfade-now',
        label: 'Crossfade Now',
        icon: <Shuffle className="h-3.5 w-3.5" />,
        dividerAfter: true,
        onClick: () => void crossfadeToTrack(track, tracks)
      },
      {
        id: 'toggle-like',
        label: track.isLiked ? 'Remove from Liked Songs' : 'Save to Liked Songs',
        icon: (
          <Heart
            className={`h-3.5 w-3.5 ${track.isLiked ? 'fill-rose-400 text-rose-400' : ''}`}
          />
        ),
        onClick: () => void toggleTrackLike(track.id)
      },
      {
        id: 'track-info',
        label: 'Track Info & Edit Metadata',
        icon: <Info className="h-3.5 w-3.5" />,
        dividerAfter: true,
        onClick: () => openTrackInfo(track)
      },
      {
        id: 'add-playlist',
        label: 'Add to Playlist',
        icon: <ListPlus className="h-3.5 w-3.5" />,
        children: playlistChildren
      },
      {
        id: 'send-to-mobile',
        label:
          selectedIds.has(track.id) && selectedTracks.length > 1
            ? `Send ${selectedTracks.length} Songs to Mobile`
            : 'Send to Mobile',
        icon: <Smartphone className="h-3.5 w-3.5" />,
        onClick: () => {
          if (selectedIds.has(track.id) && selectedTracks.length > 1) {
            setSyncSource({
              type: 'tracks',
              trackIds: selectedTracks.map((t) => t.id)
            })
          } else {
            setSyncSource({
              type: 'tracks',
              trackIds: [track.id],
              name: track.title
            })
          }
        }
      },
      {
        id: 'reveal',
        label: `Reveal in ${getFileManagerLabel()}`,
        icon: <FolderOpen className="h-3.5 w-3.5" />,
        onClick: () => void revealTrackInFolder(track.id)
      }
    ]

    if (playlistActions) {
      items.push({
        id: 'remove-from-playlist',
        label: 'Remove from Playlist',
        icon: <Trash2 className="h-3.5 w-3.5" />,
        danger: true,
        onClick: () => playlistActions.onRemove(track.id)
      })
    }

    return items
  }, [
    contextState,
    playlists,
    tracks,
    selectedIds,
    selectedTracks,
    addTrackToPlaylist,
    playTrack,
    crossfadeToTrack,
    openTrackInfo,
    revealTrackInFolder,
    toggleTrackLike,
    playlistActions
  ])

  if (tracks.length === 0) {
    const noFolders = folders.length === 0
    return (
      <div className="flex flex-1 flex-col items-center justify-center p-10 text-center">
        <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04] text-slate-400">
          <Music className="h-7 w-7" />
        </div>
        <h3 className="text-base font-semibold text-white">
          {emptyTitle ?? (noFolders ? 'Your Library Is Empty' : 'No Matching Tracks')}
        </h3>
        <p className="mt-1.5 max-w-sm text-xs text-slate-400">
          {emptyDescription ??
            (noFolders
              ? 'Connect a local music folder to index your tracks and unlock BPM, key, and Auto-DJ mixing.'
              : 'Try adjusting your search or filter criteria.')}
        </p>
        {noFolders ? (
          <button
            type="button"
            onClick={() => void addFolder()}
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-white shadow-glow hover:brightness-110 transition-all"
          >
            <FolderPlus className="h-4 w-4" />
            <span>Add Music Folder</span>
          </button>
        ) : (
          (filter.search ||
            filter.genre ||
            filter.camelotKey ||
            filter.bpmMin != null ||
            filter.bpmMax != null ||
            filter.folderId != null) && (
            <button
              type="button"
              onClick={resetFilter}
              className="mt-4 rounded-xl border border-white/10 bg-white/[0.05] px-4 py-2 text-xs font-medium text-slate-200 hover:bg-white/10 transition-colors"
            >
              Reset Filters
            </button>
          )
        )}
      </div>
    )
  }

  const virtualRowsContent = (
    <div className="px-2.5 py-1.5">
      <div
        style={{
          height: `${rowVirtualizer.getTotalSize()}px`,
          width: '100%',
          position: 'relative'
        }}
      >
        {rowVirtualizer.getVirtualItems().map((virtualRow) => {
          const track = tracks[virtualRow.index]
          return (
            <TrackRow
              key={track.id}
              track={track}
              index={virtualRow.index}
              topPx={virtualRow.start}
              sizePx={virtualRow.size}
              gridTemplateColumns={gridTemplateColumns}
              visibleColumns={visibleColumns}
              tracksLength={tracks.length}
              isActive={track.id === activeTrackId}
              isPlaying={isPlaying}
              isSelected={selectedIds.has(track.id)}
              isFocused={focusedIndex === virtualRow.index}
              showDragHandle={showDragHandle}
              canDragReorder={canDragReorder}
              playlistActions={playlistActions}
              onSelectCheckbox={handleSelectCheckbox}
              onRowClick={handleRowClick}
              onRowDoubleClick={(tr) => void playTrack(tr, tracks)}
              onRowContextMenu={(e, tr) => {
                e.preventDefault()
                setContextState({ x: e.clientX, y: e.clientY, track: tr })
              }}
              onPlayTrack={(tr) => void playTrack(tr, tracks)}
              onToggleLike={(id) => void toggleTrackLike(id)}
            />
          )
        })}
      </div>
    </div>
  )

  return (
    <div
      data-track-table
      tabIndex={0}
      role="grid"
      aria-label="Music library tracks"
      aria-multiselectable="true"
      onKeyDown={handleTableKeyDown}
      className="relative flex flex-1 flex-col overflow-hidden focus-visible:outline-none"
    >
      {/* Unified Horizontal + Vertical Scroll Container */}
      <div ref={parentRef} data-track-table-scroll className="flex-1 overflow-auto">
        <div style={{ minWidth: `${minTableWidth}px` }}>
          {/* Sticky Column Headers */}
          <div
            role="row"
            style={{ gridTemplateColumns }}
            className="sticky top-0 z-10 grid items-center gap-3 border-b border-white/[0.07] bg-surface1 px-5 py-2.5 text-left select-none"
          >
            <div className="flex items-center justify-center">
              <input
                ref={selectAllRef}
                type="checkbox"
                checked={allSelected}
                onChange={handleToggleAll}
                aria-label="Select all tracks"
                className="h-3.5 w-3.5 cursor-pointer rounded border border-white/25 bg-surfaceInset accent-accent"
              />
            </div>

            {showDragHandle && (
              <span
                className="text-center text-[11px] font-semibold uppercase tracking-wider text-slate-400"
                title="Drag handle"
              >
                ::
              </span>
            )}

            {playlistActions && filter.sortBy ? (
              <button
                type="button"
                onClick={() => setFilter({ sortBy: undefined, sortDir: undefined })}
                title="Reset to custom playlist order"
                className="text-center text-[11px] font-semibold uppercase tracking-wider text-accentGlow hover:text-white transition-colors"
              >
                #
              </button>
            ) : (
              <span className="text-center text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                #
              </span>
            )}

            <div className="flex items-center gap-2">
              {renderSortHeader('Title', 'title')}
              <span className="text-slate-400">/</span>
              {renderSortHeader('Artist', 'artist')}
            </div>

            {visibleColumns.album && renderSortHeader('Album', 'album')}
            {visibleColumns.genre && (
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Genre
              </span>
            )}
            {visibleColumns.bpm && renderSortHeader('BPM', 'bpm', 'right')}
            {visibleColumns.key && renderSortHeader('Key', 'camelot_key')}
            {visibleColumns.energy && renderSortHeader('Energy', 'energy')}
            {visibleColumns.liked && (
              <span title="Liked" className="flex items-center justify-center">
                <Heart className="mx-auto h-3.5 w-3.5 text-slate-400" />
              </span>
            )}
            {visibleColumns.duration && renderSortHeader('Time', 'duration', 'right')}
            {playlistActions && (
              <>
                {renderSortHeader('Added', 'added_at', 'right')}
                <span className="text-right text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Order
                </span>
              </>
            )}
          </div>

          {showDragHandle ? (
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={handleDragEnd}
            >
              <SortableContext
                items={tracks.map((t) => t.id)}
                strategy={verticalListSortingStrategy}
              >
                {virtualRowsContent}
              </SortableContext>
            </DndContext>
          ) : (
            virtualRowsContent
          )}
        </div>
      </div>

      {/* Floating Batch Action Bar */}
      {selectedTracks.length > 0 && (
        <div
          role="region"
          aria-label="Batch track actions"
          className="absolute bottom-4 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-xl border border-white/[0.14] bg-surface2 px-3.5 py-2 shadow-2xl"
        >
          <span className="font-mono text-xs font-semibold tabular-nums text-white">
            {selectedTracks.length} selected
          </span>
          <div className="h-4 w-px bg-white/10" />

          <div className="relative">
            <button
              type="button"
              onClick={() => setBatchPlaylistOpen((prev) => !prev)}
              className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-white/10 bg-surfaceInset px-2.5 text-xs font-medium text-slate-200 hover:bg-white/10 hover:text-white transition-colors"
            >
              <ListPlus className="h-3.5 w-3.5 text-accent" />
              <span>Add to Playlist</span>
            </button>

            {batchPlaylistOpen && (
              <div
                role="menu"
                className="absolute bottom-9 left-0 z-40 w-48 rounded-xl border border-white/[0.12] bg-surface2 p-1 shadow-2xl"
              >
                {playlists.length === 0 ? (
                  <p className="px-2.5 py-2 text-[11px] text-slate-400">
                    Create a playlist in the sidebar first.
                  </p>
                ) : (
                  playlists.map((pl) => (
                    <button
                      key={pl.id}
                      type="button"
                      onClick={() => void handleBatchAddToPlaylist(pl)}
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs text-slate-200 hover:bg-white/10 hover:text-white"
                    >
                      <span className="truncate">{pl.name}</span>
                      <span className="font-mono text-[11px] tabular-nums text-slate-400">
                        {pl.trackCount}
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleBatchLoadToQueue}
            className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-white/10 bg-surfaceInset px-2.5 text-xs font-medium text-slate-200 hover:bg-white/10 hover:text-white transition-colors"
          >
            <Play className="h-3.5 w-3.5 text-teal-400" />
            <span>Load to Queue</span>
          </button>

          <button
            type="button"
            onClick={handleOpenBatchEdit}
            className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-white/10 bg-surfaceInset px-2.5 text-xs font-medium text-slate-200 hover:bg-white/10 hover:text-white transition-colors"
          >
            <Pencil className="h-3.5 w-3.5 text-slate-300" />
            <span>Edit Tags</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setBatchPlaylistOpen(false)
              setSyncSource({
                type: 'tracks',
                trackIds: selectedTracks.map((t) => t.id),
                name: selectedTracks.length === 1 ? selectedTracks[0].title : undefined
              })
            }}
            className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-white/10 bg-surfaceInset px-2.5 text-xs font-medium text-slate-200 hover:bg-white/10 hover:text-white transition-colors"
          >
            <Smartphone className="h-3.5 w-3.5 text-accentGlow" />
            <span>Send to Mobile</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSelectedIds(new Set())
              setBatchPlaylistOpen(false)
            }}
            aria-label="Clear selection"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-white transition-colors"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Multi-Track Batch Tag Editor Dialog */}
      <Dialog.Root open={batchTagModalOpen} onOpenChange={setBatchTagModalOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/75" />
          <Dialog.Content
            aria-modal="true"
            onEscapeKeyDown={(e) => {
              e.stopPropagation()
              setBatchTagModalOpen(false)
            }}
            className="fixed left-1/2 top-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-white/[0.12] bg-surface2 p-5 shadow-2xl focus-visible:outline-none"
          >
            <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] pb-3">
              <div>
                <Dialog.Title className="text-sm font-semibold text-white">
                  Batch Edit Tags ({selectedTracks.length} Tracks)
                </Dialog.Title>
                <Dialog.Description className="mt-0.5 text-xs text-slate-400">
                  Leave any field blank to preserve existing values on selected tracks.
                </Dialog.Description>
              </div>
              <Dialog.Close asChild>
                <button
                  type="button"
                  aria-label="Close batch tag editor"
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </Dialog.Close>
            </div>

            <div className="mt-4 space-y-3">
              <div>
                <label
                  htmlFor="batch-tag-artist"
                  className="mb-1 block text-[11px] font-medium text-slate-300"
                >
                  Artist
                </label>
                <input
                  id="batch-tag-artist"
                  type="text"
                  value={batchArtist}
                  onChange={(e) => setBatchArtist(e.target.value)}
                  placeholder="Keep existing artists"
                  className="h-8 w-full rounded-lg border border-white/10 bg-surfaceInset px-2.5 text-xs text-white placeholder:text-slate-400 focus-visible:border-accent/70 focus-visible:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="batch-tag-album"
                  className="mb-1 block text-[11px] font-medium text-slate-300"
                >
                  Album
                </label>
                <input
                  id="batch-tag-album"
                  type="text"
                  value={batchAlbum}
                  onChange={(e) => setBatchAlbum(e.target.value)}
                  placeholder="Keep existing albums"
                  className="h-8 w-full rounded-lg border border-white/10 bg-surfaceInset px-2.5 text-xs text-white placeholder:text-slate-400 focus-visible:border-accent/70 focus-visible:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="batch-tag-genre"
                    className="mb-1 block text-[11px] font-medium text-slate-300"
                  >
                    Genre
                  </label>
                  <input
                    id="batch-tag-genre"
                    type="text"
                    value={batchGenre}
                    onChange={(e) => setBatchGenre(e.target.value)}
                    placeholder="Keep existing"
                    className="h-8 w-full rounded-lg border border-white/10 bg-surfaceInset px-2.5 text-xs text-white placeholder:text-slate-400 focus-visible:border-accent/70 focus-visible:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="batch-tag-year"
                    className="mb-1 block text-[11px] font-medium text-slate-300"
                  >
                    Year
                  </label>
                  <input
                    id="batch-tag-year"
                    type="number"
                    min={1900}
                    max={2100}
                    value={batchYear}
                    onChange={(e) => setBatchYear(e.target.value)}
                    placeholder="Keep existing"
                    className="h-8 w-full rounded-lg border border-white/10 bg-surfaceInset px-2.5 font-mono text-xs text-white placeholder:text-slate-400 focus-visible:border-accent/70 focus-visible:outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setBatchTagModalOpen(false)}
                className="h-8 rounded-lg border border-white/10 bg-surfaceInset px-3 text-xs font-medium text-slate-300 hover:bg-white/10 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={batchSaving}
                onClick={() => void handleSaveBatchTags()}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-accent px-3.5 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-50"
              >
                <Check className="h-3.5 w-3.5" />
                <span>{batchSaving ? 'Saving...' : 'Apply Changes'}</span>
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {contextState && (
        <ContextMenu
          x={contextState.x}
          y={contextState.y}
          items={contextMenuItems}
          onClose={() => setContextState(null)}
        />
      )}

      <PlaylistSyncModal source={syncSource} onClose={() => setSyncSource(null)} />
    </div>
  )
}
