import { memo, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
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
import {
  Activity,
  ArrowUpRight,
  Check,
  Disc3,
  FolderCog,
  GripVertical,
  Layers,
  ListMusic,
  Pause,
  Play,
  Plus,
  Search,
  Smartphone,
  Sparkles,
  Trash2,
  X
} from 'lucide-react'
import { parseKeyToCamelot, type CamelotKey } from '@shared/camelot'
import type { PlaylistSyncSource, TrackRecord } from '@shared/types'
import { ArtworkCover } from '@/components/common/ArtworkCover'
import { EnergyMeter } from '@/components/common/EnergyMeter'
import { KeyBadge } from '@/components/common/KeyBadge'
import { CamelotWheel } from '@/components/crate/CamelotWheel'
import { TrackInspectorPanel } from '@/components/crate/TrackInspectorPanel'
import { FolderManager } from '@/components/library/FolderManager'
import { PlaylistSyncModal } from '@/components/library/PlaylistSyncModal'
import { useLibraryStore } from '@/store/useLibraryStore'
import { usePartyStore } from '@/store/usePartyStore'
import { usePlayerStore } from '@/store/usePlayerStore'
import {
  computeCrateSummary,
  computeSetlistTransitionBadge,
  filterCrateTracks,
  type SetlistTransitionMatch
} from '@/utils/crateSetlist'
import { formatBpm, formatDuration } from '@/utils/format'

const EMPTY_TRACKS: TrackRecord[] = []

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  return target.isContentEditable
}

function formatCrateTotalDuration(totalSec: number): string {
  if (!Number.isFinite(totalSec) || totalSec <= 0) return '0m'
  const rounded = Math.round(totalSec)
  if (rounded < 60) return `${rounded}s`
  let hours = Math.floor(rounded / 3600)
  let mins = Math.round((rounded % 3600) / 60)
  if (mins === 60) {
    hours += 1
    mins = 0
  }
  if (hours > 0) return `${hours}h ${mins}m`
  return `${mins}m`
}

function parseBpmField(value: string): number | null {
  const trimmed = value.trim()
  if (!trimmed) return null
  const num = Number(trimmed)
  if (!Number.isFinite(num) || num <= 0) return null
  return Math.max(30, Math.min(300, Math.round(num)))
}

function TransitionConnector({ match }: { match: SetlistTransitionMatch }) {
  const toneClass =
    match.tier === 'high'
      ? 'border-deckB/40 bg-deckB/10 text-deckB'
      : match.tier === 'medium'
        ? 'border-deckA/40 bg-deckA/10 text-deckA'
        : match.tier === 'clash'
          ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
          : 'border-white/10 bg-surface1 text-slate-300'

  return (
    <div className="relative flex items-center justify-center py-1">
      <div className="pointer-events-none absolute inset-x-4 top-1/2 h-px -translate-y-1/2 bg-white/[0.06]" />
      <span
        data-transition-badge="true"
        data-transition-tier={match.tier}
        title={`${match.harmonicRelation}${match.bpmDelta !== null ? ` · Δ ${match.bpmDelta > 0 ? '+' : ''}${match.bpmDelta} BPM` : ''}`}
        className={`relative z-10 inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium tabular-nums ${toneClass}`}
      >
        <ArrowUpRight className="h-3 w-3 shrink-0" />
        <span>{match.label}</span>
      </span>
    </div>
  )
}

interface SortableCrateRowProps {
  track: TrackRecord
  index: number
  isInspected: boolean
  canDragReorder: boolean
  onInspect: (trackId: number) => void
  onLoadDeck: (deckId: 'A' | 'B', track: TrackRecord) => void
  onRemove: (trackId: number) => void
}

const SortableCrateRow = memo(function SortableCrateRow({
  track,
  index,
  isInspected,
  canDragReorder,
  onInspect,
  onLoadDeck,
  onRemove
}: SortableCrateRowProps) {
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
      ref={setNodeRef}
      data-crate-row="true"
      data-track-id={track.id}
      aria-selected={isInspected}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        zIndex: isDragging ? 30 : undefined
      }}
      onClick={() => onInspect(track.id)}
      className={`group grid grid-cols-[28px_32px_minmax(180px,1fr)_64px_70px_86px_54px_auto] items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition-colors select-none cursor-pointer ${
        isDragging
          ? 'border-deckA bg-surface2 shadow-xl'
          : isInspected
            ? 'border-deckA/65 bg-deckA/[0.08]'
            : 'border-white/[0.08] bg-surface1 hover:border-white/[0.14] hover:bg-surface2/70'
      }`}
    >
      {/* Drag Handle */}
      <div
        className="flex items-center justify-center"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          {...attributes}
          {...listeners}
          disabled={!canDragReorder}
          aria-label={`Drag to reorder ${track.title}`}
          title={
            canDragReorder
              ? `Drag to reorder ${track.title}`
              : 'Clear crate filters to drag-reorder'
          }
          className="flex h-6 w-6 cursor-grab items-center justify-center rounded text-slate-400 hover:bg-white/10 hover:text-white active:cursor-grabbing disabled:cursor-not-allowed disabled:opacity-30"
        >
          <GripVertical className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Track Index */}
      <span className="text-center font-mono text-xs tabular-nums text-slate-400">
        {index + 1}
      </span>

      {/* Artwork + Title / Artist (Inspect trigger) */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          onInspect(track.id)
        }}
        aria-label={`Inspect ${track.title} by ${track.artist}`}
        className="flex min-w-0 items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded-lg"
      >
        <ArtworkCover
          artworkPath={track.artworkPath}
          alt={track.album}
          className="h-9 w-9"
          iconClassName="h-4 w-4"
        />
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-semibold text-slate-100">
            {track.title}
          </p>
          <p className="truncate text-[11px] text-slate-400">{track.artist}</p>
        </div>
      </button>

      {/* BPM */}
      <span className="text-right font-mono text-xs tabular-nums text-slate-200">
        {track.bpm !== null && Number.isFinite(track.bpm)
          ? track.bpm.toFixed(1)
          : formatBpm(track.bpm)}
      </span>

      {/* Camelot Key */}
      <div className="flex justify-center">
        <KeyBadge camelotKey={track.camelotKey} musicalKey={track.musicalKey} size="xs" />
      </div>

      {/* Energy */}
      <div className="flex justify-center">
        <EnergyMeter energy={track.energy} showValue={false} size="sm" />
      </div>

      {/* Duration */}
      <span className="text-right font-mono text-xs tabular-nums text-slate-400">
        {formatDuration(track.duration)}
      </span>

      {/* Row Quick Actions */}
      <div
        className="flex items-center justify-end gap-1"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={() => onLoadDeck('A', track)}
          aria-label={`Load ${track.title} to Deck A`}
          title="Load to Deck A"
          className="h-6 rounded-md border border-deckA/35 bg-deckA/10 px-1.5 font-mono text-[11px] font-semibold text-deckA hover:bg-deckA/20 transition-colors"
        >
          A
        </button>
        <button
          type="button"
          onClick={() => onLoadDeck('B', track)}
          aria-label={`Load ${track.title} to Deck B`}
          title="Load to Deck B"
          className="h-6 rounded-md border border-deckB/35 bg-deckB/10 px-1.5 font-mono text-[11px] font-semibold text-deckB hover:bg-deckB/20 transition-colors"
        >
          B
        </button>
        <button
          type="button"
          onClick={() => onRemove(track.id)}
          aria-label={`Remove ${track.title} from crate`}
          title="Remove from crate"
          className="flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:bg-rose-500/20 hover:text-rose-300 transition-colors"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  )
})

interface PoolTrackRowProps {
  track: TrackRecord
  isInspected: boolean
  activePlaylistName: string | null
  alreadyInCrate: boolean
  onInspect: (trackId: number) => void
  onLoadDeck: (deckId: 'A' | 'B', track: TrackRecord) => void
  onAddToCrate: (trackId: number) => void
}

const PoolTrackRow = memo(function PoolTrackRow({
  track,
  isInspected,
  activePlaylistName,
  alreadyInCrate,
  onInspect,
  onLoadDeck,
  onAddToCrate
}: PoolTrackRowProps) {
  return (
    <div
      data-pool-row="true"
      data-track-id={track.id}
      aria-selected={isInspected}
      onClick={() => onInspect(track.id)}
      className={`grid grid-cols-[minmax(180px,1fr)_64px_70px_86px_54px_auto] items-center gap-2.5 rounded-xl border px-3 py-2 transition-colors cursor-pointer ${
        isInspected
          ? 'border-deckA/65 bg-deckA/[0.08]'
          : 'border-white/[0.08] bg-surface1 hover:border-white/[0.14] hover:bg-surface2/70'
      }`}
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          onInspect(track.id)
        }}
        aria-label={`Inspect ${track.title} by ${track.artist}`}
        className="flex min-w-0 items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded-lg"
      >
        <ArtworkCover
          artworkPath={track.artworkPath}
          alt={track.album}
          className="h-8 w-8"
          iconClassName="h-4 w-4"
        />
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-semibold text-slate-100">
            {track.title}
          </p>
          <p className="truncate text-[11px] text-slate-400">
            {track.artist}
          </p>
        </div>
      </button>

      <span className="text-right font-mono text-xs tabular-nums text-slate-200">
        {track.bpm !== null && Number.isFinite(track.bpm)
          ? track.bpm.toFixed(1)
          : formatBpm(track.bpm)}
      </span>

      <div className="flex justify-center">
        <KeyBadge
          camelotKey={track.camelotKey}
          musicalKey={track.musicalKey}
          size="xs"
        />
      </div>

      <div className="flex justify-center">
        <EnergyMeter energy={track.energy} showValue={false} size="sm" />
      </div>

      <span className="text-right font-mono text-xs tabular-nums text-slate-400">
        {formatDuration(track.duration)}
      </span>

      <div
        className="flex items-center justify-end gap-1"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={() => onLoadDeck('A', track)}
          aria-label={`Load ${track.title} to Deck A`}
          className="h-6 rounded-md border border-deckA/35 bg-deckA/10 px-1.5 font-mono text-[11px] font-semibold text-deckA hover:bg-deckA/20"
        >
          A
        </button>
        <button
          type="button"
          onClick={() => onLoadDeck('B', track)}
          aria-label={`Load ${track.title} to Deck B`}
          className="h-6 rounded-md border border-deckB/35 bg-deckB/10 px-1.5 font-mono text-[11px] font-semibold text-deckB hover:bg-deckB/20"
        >
          B
        </button>
        {activePlaylistName && (
          <button
            type="button"
            disabled={alreadyInCrate}
            onClick={() => onAddToCrate(track.id)}
            aria-label={`Add ${track.title} to ${activePlaylistName}`}
            className={`inline-flex h-6 items-center gap-1 rounded-md border px-2 text-[11px] font-semibold transition-colors ${
              alreadyInCrate
                ? 'border-white/[0.08] bg-surfaceInset text-slate-400 cursor-default'
                : 'border-accent/40 bg-accent/15 text-slate-100 hover:bg-accent/25'
            }`}
          >
            {alreadyInCrate ? (
              <span>In Crate</span>
            ) : (
              <>
                <Plus className="h-3 w-3" />
                <span>Add to Crate</span>
              </>
            )}
          </button>
        )}
      </div>
    </div>
  )
})

export function CrateView() {
  const playlists = useLibraryStore((s) => s.playlists)
  const selectedPlaylistId = useLibraryStore((s) => s.selectedPlaylistId)
  const crateTracks = useLibraryStore((s) => s.crateTracks)
  const allTracks = useLibraryStore((s) => s.allTracks)
  const facets = useLibraryStore((s) => s.facets)
  const inspectedTrackId = useLibraryStore((s) => s.inspectedTrackId)
  const editingTrack = useLibraryStore((s) => s.editingTrack)
  const commandPaletteOpen = useLibraryStore((s) => s.commandPaletteOpen)

  const setView = useLibraryStore((s) => s.setView)
  const loadCrateTracks = useLibraryStore((s) => s.loadCrateTracks)
  const setInspectedTrackId = useLibraryStore((s) => s.setInspectedTrackId)
  const createPlaylist = useLibraryStore((s) => s.createPlaylist)
  const addTrackToPlaylist = useLibraryStore((s) => s.addTrackToPlaylist)
  const removeTrackFromPlaylist = useLibraryStore((s) => s.removeTrackFromPlaylist)
  const reorderPlaylistTracks = useLibraryStore((s) => s.reorderPlaylistTracks)
  const openTrackInfo = useLibraryStore((s) => s.openTrackInfo)

  const activeTrack = usePlayerStore((s) => s.activeTrack)
  const reducedEffects = usePlayerStore((s) => s.appearanceSettings.reducedEffects)
  const analysisProgress = usePlayerStore((s) => s.analysisProgress)
  const pauseAnalysis = usePlayerStore((s) => s.pauseAnalysis)
  const resumeAnalysis = usePlayerStore((s) => s.resumeAnalysis)
  const loadTrackToDeck = usePlayerStore((s) => s.loadTrackToDeck)
  const launchSetlistInDjBooth = usePlayerStore((s) => s.launchSetlistInDjBooth)
  const pushToast = usePlayerStore((s) => s.pushToast)

  const [selectedKey, setSelectedKey] = useState<CamelotKey | null>(null)
  const [includeCompatible, setIncludeCompatible] = useState(true)
  const [bpmMinText, setBpmMinText] = useState('')
  const [bpmMaxText, setBpmMaxText] = useState('')
  const [search, setSearch] = useState('')

  const [newCrateOpen, setNewCrateOpen] = useState(false)
  const [newCrateName, setNewCrateName] = useState('')
  const [libraryPoolOpen, setLibraryPoolOpen] = useState(false)
  const [manageFoldersOpen, setManageFoldersOpen] = useState(false)
  const [syncSource, setSyncSource] = useState<PlaylistSyncSource | null>(null)

  const crateScrollRef = useRef<HTMLDivElement | null>(null)
  const poolScrollRef = useRef<HTMLDivElement | null>(null)

  const activePlaylist = useMemo(
    () =>
      selectedPlaylistId !== null
        ? playlists.find((p) => p.id === selectedPlaylistId) ?? null
        : null,
    [playlists, selectedPlaylistId]
  )

  useEffect(() => {
    void loadCrateTracks(activePlaylist ? activePlaylist.id : null)
  }, [activePlaylist?.id, loadCrateTracks])

  const keyCounts = useMemo(() => {
    const counts: Partial<Record<CamelotKey, number>> = {}
    const source = activePlaylist ? crateTracks : allTracks
    for (const track of source) {
      const k = parseKeyToCamelot(track.camelotKey ?? track.musicalKey)
      if (k) {
        counts[k] = (counts[k] ?? 0) + 1
      }
    }
    return counts
  }, [activePlaylist, crateTracks, allTracks])

  const bpmMin = useMemo(() => parseBpmField(bpmMinText), [bpmMinText])
  const bpmMax = useMemo(() => parseBpmField(bpmMaxText), [bpmMaxText])

  const hasActiveFilter = Boolean(
    selectedKey !== null || bpmMin !== null || bpmMax !== null || search.trim().length > 0
  )

  const displayedCrateTracks = useMemo(() => {
    if (!activePlaylist) return EMPTY_TRACKS
    return filterCrateTracks(crateTracks, {
      camelotKey: selectedKey,
      includeCompatibleKeys: includeCompatible,
      bpmMin,
      bpmMax,
      search
    })
  }, [activePlaylist, crateTracks, selectedKey, includeCompatible, bpmMin, bpmMax, search])

  const displayedCrateTrackIds = useMemo(
    () => displayedCrateTracks.map((t) => t.id),
    [displayedCrateTracks]
  )

  const filteredLibraryTracks = useMemo(() => {
    if (activePlaylist !== null && !libraryPoolOpen) {
      return EMPTY_TRACKS
    }
    return filterCrateTracks(allTracks, {
      camelotKey: selectedKey,
      includeCompatibleKeys: includeCompatible,
      bpmMin,
      bpmMax,
      search
    })
  }, [activePlaylist, libraryPoolOpen, allTracks, selectedKey, includeCompatible, bpmMin, bpmMax, search])

  const crateTrackIdSet = useMemo(
    () => new Set(crateTracks.map((t) => t.id)),
    [crateTracks]
  )

  const summarySource = activePlaylist ? displayedCrateTracks : filteredLibraryTracks
  const summary = useMemo(() => computeCrateSummary(summarySource), [summarySource])

  const crateVirtualizer = useVirtualizer({
    count: displayedCrateTracks.length,
    getScrollElement: () => crateScrollRef.current,
    estimateSize: (idx) => (idx < displayedCrateTracks.length - 1 ? 84 : 58),
    initialRect: { width: 900, height: 600 },
    overscan: 8
  })

  useEffect(() => {
    crateVirtualizer.measure()
  }, [crateVirtualizer, activePlaylist?.id, displayedCrateTracks.length])

  const poolVirtualizer = useVirtualizer({
    count: filteredLibraryTracks.length,
    getScrollElement: () => poolScrollRef.current,
    estimateSize: () => 56,
    initialRect: { width: 900, height: 600 },
    overscan: 8
  })

  useEffect(() => {
    poolVirtualizer.measure()
  }, [poolVirtualizer, libraryPoolOpen, activePlaylist?.id, filteredLibraryTracks.length])

  const inspectedTrack = useMemo(() => {
    if (inspectedTrackId !== null) {
      const fromCrate = crateTracks.find((t) => t.id === inspectedTrackId)
      if (fromCrate) return fromCrate
      const fromAll = allTracks.find((t) => t.id === inspectedTrackId)
      if (fromAll) return fromAll
    }
    if (activePlaylist) {
      return (
        displayedCrateTracks[0] ??
        crateTracks[0] ??
        filteredLibraryTracks[0] ??
        allTracks[0] ??
        activeTrack ??
        null
      )
    }
    return filteredLibraryTracks[0] ?? activeTrack ?? null
  }, [
    inspectedTrackId,
    crateTracks,
    allTracks,
    activePlaylist,
    displayedCrateTracks,
    filteredLibraryTracks,
    activeTrack
  ])

  // Keep 'I' shortcut targeting the inspected track in Crate workspace
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key.toLowerCase() !== 'i') return
      if (isEditableTarget(e.target)) return
      if (editingTrack || commandPaletteOpen || manageFoldersOpen || syncSource !== null) return

      const party = usePartyStore.getState()
      const hasPartyModal =
        (party.recapModalOpen && party.activeRecap !== null) ||
        party.setupModalOpen ||
        party.enlargedQrOpen
      if (hasPartyModal) return

      if (inspectedTrack) {
        e.preventDefault()
        e.stopPropagation()
        openTrackInfo(inspectedTrack)
      }
    }

    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [
    inspectedTrack,
    editingTrack,
    commandPaletteOpen,
    manageFoldersOpen,
    syncSource,
    openTrackInfo
  ])

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )

  const canDragReorder = Boolean(activePlaylist && !hasActiveFilter)

  const handleDragEnd = (event: DragEndEvent) => {
    if (!activePlaylist || !canDragReorder) return
    const { active, over } = event
    if (!over || active.id === over.id) return
    const oldIndex = crateTracks.findIndex((t) => t.id === Number(active.id))
    const newIndex = crateTracks.findIndex((t) => t.id === Number(over.id))
    if (oldIndex < 0 || newIndex < 0 || oldIndex === newIndex) return
    const reordered = arrayMove(crateTracks, oldIndex, newIndex)
    void reorderPlaylistTracks(
      activePlaylist.id,
      reordered.map((t) => t.id)
    )
  }

  const handleCreateCrate = async (e: FormEvent) => {
    e.preventDefault()
    const trimmed = newCrateName.trim()
    if (!trimmed) return
    const created = await createPlaylist(trimmed)
    if (created) {
      setNewCrateName('')
      setNewCrateOpen(false)
      setView('folders', { playlistId: created.id })
      void loadCrateTracks(created.id)
    }
  }

  const handleLoadDeck = useCallback(
    (deckId: 'A' | 'B', track: TrackRecord) => {
      void loadTrackToDeck(deckId, track, { autoplay: false })
      pushToast({
        type: 'info',
        title: `Loaded to Deck ${deckId}`,
        message: `${track.artist} — ${track.title}`
      })
    },
    [loadTrackToDeck, pushToast]
  )

  const handleRemoveFromCrate = useCallback(
    (trackId: number) => {
      if (!activePlaylist) return
      void removeTrackFromPlaylist(activePlaylist.id, trackId)
    },
    [activePlaylist, removeTrackFromPlaylist]
  )

  const handleAddToCrate = useCallback(
    (trackId: number) => {
      if (!activePlaylist) return
      void addTrackToPlaylist(activePlaylist.id, trackId)
    },
    [activePlaylist, addTrackToPlaylist]
  )

  const clearAllFilters = () => {
    setSelectedKey(null)
    setBpmMinText('')
    setBpmMaxText('')
    setSearch('')
  }

  const bpmSummaryLabel =
    summary.minBpm !== null && summary.maxBpm !== null
      ? summary.minBpm === summary.maxBpm
        ? `${summary.minBpm} BPM`
        : `${summary.minBpm}–${summary.maxBpm} BPM`
      : '— BPM'

  const totalTracksCount = Math.max(facets.totalTracks, allTracks.length)
  const analyzedCount = Math.min(totalTracksCount, facets.analyzedTracks)
  const analysisPct =
    analysisProgress.running && analysisProgress.total > 0
      ? Math.min(100, Math.round((analysisProgress.completed / analysisProgress.total) * 100))
      : totalTracksCount > 0
        ? Math.min(100, Math.round((analyzedCount / totalTracksCount) * 100))
        : 100
  const hasPendingAnalysis = totalTracksCount > analyzedCount

  return (
    <div className="flex h-full w-full overflow-hidden bg-surface0">
      {/* Left Rail: Harmonic Wheel, BPM Filter, DJ Crates, Watched Folders & DSP */}
      <aside
        aria-label="Crate tools and filters"
        className="w-[272px] shrink-0 border-r border-white/[0.08] bg-surface1 flex flex-col overflow-y-auto"
      >
        {/* Camelot Wheel */}
        <div className="border-b border-white/[0.08] p-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
              Harmonic Wheel
            </span>
            {selectedKey && (
              <button
                type="button"
                onClick={() => setSelectedKey(null)}
                className="text-[11px] font-medium text-deckA hover:underline"
              >
                Clear Key
              </button>
            )}
          </div>

          <CamelotWheel
            selectedKey={selectedKey}
            onSelectKey={setSelectedKey}
            keyCounts={keyCounts}
            size={214}
          />

          <div className="mt-3 flex items-center justify-between gap-2">
            <button
              type="button"
              aria-pressed={includeCompatible}
              onClick={() => setIncludeCompatible((v) => !v)}
              className={`inline-flex h-7 flex-1 items-center justify-center gap-1.5 rounded-lg border text-[11px] font-semibold transition-colors ${
                includeCompatible
                  ? 'border-deckB/50 bg-deckB/15 text-deckB'
                  : 'border-white/[0.08] bg-surfaceInset text-slate-300 hover:border-white/[0.16]'
              }`}
            >
              <Sparkles className="h-3 w-3" />
              <span>Compatible</span>
            </button>
            {selectedKey && (
              <button
                type="button"
                onClick={() => setSelectedKey(null)}
                className="inline-flex h-7 items-center justify-center rounded-lg border border-white/[0.08] bg-surfaceInset px-2.5 text-[11px] font-medium text-slate-300 hover:text-white transition-colors"
              >
                All Keys
              </button>
            )}
          </div>
        </div>

        {/* BPM Range Filter */}
        <div className="border-b border-white/[0.08] p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
              BPM Range
            </span>
            {(bpmMin !== null || bpmMax !== null) && (
              <button
                type="button"
                onClick={() => {
                  setBpmMinText('')
                  setBpmMaxText('')
                }}
                className="text-[11px] font-medium text-slate-300 hover:text-white"
              >
                Reset
              </button>
            )}
          </div>

          <div className="text-center font-mono text-xs font-semibold tabular-nums text-slate-200">
            {bpmMin !== null || bpmMax !== null
              ? `${bpmMin ?? 30} – ${bpmMax ?? 300} BPM`
              : 'All Tempos'}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label
                htmlFor="crate-bpm-min"
                className="mb-1 block text-[11px] text-slate-400"
              >
                Min BPM
              </label>
              <input
                id="crate-bpm-min"
                type="number"
                min={30}
                max={300}
                value={bpmMinText}
                onChange={(e) => setBpmMinText(e.target.value)}
                placeholder="Min"
                aria-label="Crate minimum BPM"
                className="h-7 w-full rounded-lg border border-white/[0.08] bg-surfaceInset px-2 text-center font-mono text-xs tabular-nums text-slate-100 placeholder:text-slate-400 focus:border-accent/70 focus-visible:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="crate-bpm-max"
                className="mb-1 block text-[11px] text-slate-400"
              >
                Max BPM
              </label>
              <input
                id="crate-bpm-max"
                type="number"
                min={30}
                max={300}
                value={bpmMaxText}
                onChange={(e) => setBpmMaxText(e.target.value)}
                placeholder="Max"
                aria-label="Crate maximum BPM"
                className="h-7 w-full rounded-lg border border-white/[0.08] bg-surfaceInset px-2 text-center font-mono text-xs tabular-nums text-slate-100 placeholder:text-slate-400 focus:border-accent/70 focus-visible:outline-none"
              />
            </div>
          </div>

          <div className="space-y-1.5 pt-1">
            <input
              type="range"
              min={60}
              max={190}
              value={bpmMin ?? 60}
              onChange={(e) => setBpmMinText(e.target.value)}
              aria-label="Minimum BPM slider"
              className="studio-range w-full"
            />
            <input
              type="range"
              min={60}
              max={190}
              value={bpmMax ?? 190}
              onChange={(e) => setBpmMaxText(e.target.value)}
              aria-label="Maximum BPM slider"
              className="studio-range w-full"
            />
          </div>
        </div>

        {/* DJ Crates (Playlists) */}
        <div className="border-b border-white/[0.08] p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
              DJ Crates
            </span>
            <button
              type="button"
              onClick={() => setNewCrateOpen((v) => !v)}
              aria-label="Toggle new crate form"
              className="flex h-6 w-6 items-center justify-center rounded-md border border-white/[0.08] bg-surfaceInset text-slate-300 hover:text-white transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="space-y-1">
            <button
              type="button"
              onClick={() => setView('folders', { playlistId: null })}
              aria-pressed={!activePlaylist}
              className={`flex w-full items-center justify-between rounded-lg border px-2.5 py-2 text-left text-xs transition-colors ${
                !activePlaylist
                  ? 'border-white/[0.12] border-l-2 border-l-deckA bg-surface2 font-semibold text-white'
                  : 'border-transparent text-slate-300 hover:bg-surface2/60 hover:text-white'
              }`}
            >
              <span className="flex min-w-0 items-center gap-2">
                <Layers className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                <span className="truncate">Filtered Library</span>
              </span>
              <span className="ml-2 shrink-0 rounded-md bg-surfaceInset px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-slate-300">
                {allTracks.length}
              </span>
            </button>

            {playlists.map((pl) => {
              const isSelected = activePlaylist?.id === pl.id
              return (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => setView('folders', { playlistId: pl.id })}
                  aria-pressed={isSelected}
                  className={`flex w-full items-center justify-between rounded-lg border px-2.5 py-2 text-left text-xs transition-colors ${
                    isSelected
                      ? 'border-white/[0.12] border-l-2 border-l-deckA bg-surface2 font-semibold text-white'
                      : 'border-transparent text-slate-300 hover:bg-surface2/60 hover:text-white'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <ListMusic
                      className={`h-3.5 w-3.5 shrink-0 ${
                        isSelected ? 'text-deckA' : 'text-slate-400'
                      }`}
                    />
                    <span className="truncate">{pl.name}</span>
                  </span>
                  <span
                    className={`ml-2 shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[11px] tabular-nums ${
                      isSelected
                        ? 'bg-deckA text-slate-950 font-bold'
                        : 'bg-surfaceInset text-slate-300'
                    }`}
                  >
                    {pl.trackCount}
                  </span>
                </button>
              )
            })}
          </div>

          {newCrateOpen ? (
            <form onSubmit={(e) => void handleCreateCrate(e)} className="flex items-center gap-1.5 pt-1">
              <input
                type="text"
                autoFocus
                value={newCrateName}
                onChange={(e) => setNewCrateName(e.target.value)}
                placeholder="Crate name..."
                aria-label="New crate name"
                className="h-7 min-w-0 flex-1 rounded-lg border border-white/[0.12] bg-surfaceInset px-2 text-xs text-white placeholder:text-slate-400 focus:border-accent/70 focus-visible:outline-none"
              />
              <button
                type="submit"
                aria-label="Create crate"
                className="inline-flex h-7 items-center justify-center rounded-lg bg-deckA px-2 text-[11px] font-semibold text-slate-950 hover:brightness-110"
              >
                <Check className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setNewCrateOpen(false)
                  setNewCrateName('')
                }}
                aria-label="Cancel new crate"
                className="inline-flex h-7 items-center justify-center rounded-lg border border-white/10 bg-surfaceInset px-1.5 text-slate-300 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setNewCrateOpen(true)}
              className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-white/[0.12] bg-surfaceInset/60 text-xs font-medium text-slate-300 hover:border-white/25 hover:text-white transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>New Crate</span>
            </button>
          )}
        </div>

        {/* Watched Folders & DSP Analyzer Status */}
        <div className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
              Watched Folders
            </span>
            <button
              type="button"
              onClick={() => setManageFoldersOpen(true)}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-300 hover:text-white transition-colors"
            >
              <FolderCog className="h-3 w-3" />
              <span>Manage Folders</span>
            </button>
          </div>

          <FolderManager compact />

          {/* DSP Analyzer Status */}
          <div
            aria-label="DSP Analyzer Status"
            className="rounded-xl border border-white/[0.08] bg-surfaceInset p-3 space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Activity
                  className={`h-3.5 w-3.5 ${
                    analysisProgress.running
                      ? `${reducedEffects ? '' : 'animate-pulse '}text-deckA`
                      : hasPendingAnalysis
                        ? 'text-accent'
                        : 'text-deckB'
                  }`}
                />
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                  DSP Analyzer
                </span>
              </div>
              <span className="font-mono text-[11px] font-semibold tabular-nums text-slate-200">
                {analyzedCount} / {totalTracksCount}
              </span>
            </div>

            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className={`h-full rounded-full transition-all duration-200 ${
                  analysisProgress.running
                    ? 'bg-deckA'
                    : hasPendingAnalysis
                      ? 'bg-accent'
                      : 'bg-deckB'
                }`}
                style={{ width: `${analysisPct}%` }}
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="min-w-0 truncate text-[11px] text-slate-400">
                {analysisProgress.running
                  ? analysisProgress.currentTitle
                    ? `Analyzing: ${analysisProgress.currentTitle}`
                    : `Analyzing ${analysisProgress.completed}/${analysisProgress.total}`
                  : hasPendingAnalysis
                    ? `${totalTracksCount - analyzedCount} pending`
                    : 'All tracks analyzed'}
              </span>

              {analysisProgress.running ? (
                <button
                  type="button"
                  onClick={pauseAnalysis}
                  aria-label="Pause DSP analysis"
                  className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md border border-white/10 bg-surface2 px-2 text-[11px] font-medium text-slate-200 hover:text-white transition-colors"
                >
                  <Pause className="h-3 w-3" />
                  <span>Pause</span>
                </button>
              ) : hasPendingAnalysis ? (
                <button
                  type="button"
                  onClick={resumeAnalysis}
                  aria-label="Resume DSP analysis"
                  className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md border border-deckB/40 bg-deckB/15 px-2 text-[11px] font-medium text-deckB hover:bg-deckB/25 transition-colors"
                >
                  <Play className="h-3 w-3" />
                  <span>Resume</span>
                </button>
              ) : (
                <span className="shrink-0 font-mono text-[11px] text-deckB">Ready</span>
              )}
            </div>
          </div>
        </div>
      </aside>

      {/* Center Stage: Crate Header + Setlist Sequencer + Library Pool */}
      <section className="flex min-w-0 flex-1 flex-col overflow-hidden bg-surface0">
        {/* Header */}
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] bg-surface1 px-5 py-4">
          <div className="min-w-0">
            <h1 className="truncate text-lg font-bold tracking-tight text-white">
              {activePlaylist ? activePlaylist.name : 'Harmonic Prep · Filtered Library'}
            </h1>
            <p className="mt-0.5 font-mono text-xs tabular-nums text-slate-400">
              {summary.trackCount} {summary.trackCount === 1 ? 'track' : 'tracks'} ·{' '}
              {formatCrateTotalDuration(summary.totalDurationSec)} · {bpmSummaryLabel}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!activePlaylist || crateTracks.length === 0}
              onClick={() => {
                if (activePlaylist) {
                  setSyncSource({ type: 'playlist', playlistId: activePlaylist.id })
                }
              }}
              title={
                activePlaylist
                  ? 'Send this crate to PulseDeck Mobile over Wi-Fi'
                  : 'Select a crate to sync over Wi-Fi'
              }
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/[0.08] bg-surfaceInset px-3.5 text-xs font-medium text-slate-200 hover:border-white/[0.16] hover:text-white disabled:cursor-not-allowed disabled:opacity-45 transition-colors"
            >
              <Smartphone className="h-3.5 w-3.5 text-slate-300" />
              <span>Send to Mobile</span>
            </button>

            <button
              type="button"
              disabled={summarySource.length === 0}
              aria-label="Launch in DJ Booth"
              onClick={() =>
                void launchSetlistInDjBooth(summarySource, {
                  playlistId: activePlaylist?.id ?? null
                })
              }
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-deckA px-4 text-xs font-semibold text-slate-950 hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45 transition-all"
            >
              <Disc3 className="h-4 w-4" />
              <span>Launch in DJ Booth</span>
            </button>
          </div>
        </header>

        {/* Search & Pool Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] bg-surface1/60 px-5 py-2.5">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <div className="relative w-full max-w-xs">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter by title, artist, genre, key..."
                aria-label="Search crate tracks"
                className="h-8 w-full rounded-lg border border-white/[0.08] bg-surfaceInset pl-8 pr-7 text-xs text-slate-100 placeholder:text-slate-400 focus:border-accent/70 focus-visible:outline-none"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Clear crate search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {hasActiveFilter && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/[0.08] bg-surfaceInset px-2.5 text-[11px] font-medium text-slate-300 hover:text-white transition-colors"
              >
                <X className="h-3 w-3" />
                <span>Clear Filters</span>
              </button>
            )}
          </div>

          {activePlaylist && (
            <button
              type="button"
              aria-expanded={libraryPoolOpen}
              onClick={() => setLibraryPoolOpen((v) => !v)}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors ${
                libraryPoolOpen
                  ? 'border-accent/50 bg-accent/15 text-white'
                  : 'border-white/[0.08] bg-surfaceInset text-slate-200 hover:border-white/[0.16] hover:text-white'
              }`}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Tracks from Library</span>
            </button>
          )}
        </div>

        {/* Main Virtualized Sequencer + Library Pool */}
        <div className="flex flex-1 min-h-0 flex-col overflow-hidden">
          {activePlaylist && (
            <div
              className={`flex min-h-0 flex-col gap-2 overflow-hidden ${
                libraryPoolOpen ? 'flex-1 min-h-[180px] px-5 pt-4 pb-2' : 'flex-1 p-5'
              }`}
            >
              {hasActiveFilter && crateTracks.length > 0 && (
                <div className="flex shrink-0 items-center justify-between rounded-lg border border-white/[0.08] bg-surface1 px-3 py-1.5 text-[11px] text-slate-300">
                  <span>
                    Showing <strong className="font-mono tabular-nums text-white">{displayedCrateTracks.length}</strong> of{' '}
                    <strong className="font-mono tabular-nums text-white">{crateTracks.length}</strong> crate tracks. Clear filters to drag-reorder.
                  </span>
                  <button
                    type="button"
                    onClick={clearAllFilters}
                    className="font-medium text-deckA hover:underline"
                  >
                    Clear Filters
                  </button>
                </div>
              )}

              {displayedCrateTracks.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-white/[0.08] bg-surface1 p-8 text-center">
                  <p className="text-sm font-semibold text-white">
                    {crateTracks.length === 0
                      ? `${activePlaylist.name} is empty`
                      : 'No crate tracks match active filters'}
                  </p>
                  <p className="mt-1 text-xs text-slate-400">
                    {crateTracks.length === 0
                      ? 'Open "Add Tracks from Library" above to filter by Camelot key and BPM and build your setlist.'
                      : 'Adjust the Camelot Wheel, BPM range, or search filter.'}
                  </p>
                </div>
              ) : (
                <div className="flex flex-1 min-h-0 flex-col overflow-hidden">
                  {/* Sequencer Column Header */}
                  <div className="mb-1.5 grid shrink-0 grid-cols-[28px_32px_minmax(180px,1fr)_64px_70px_86px_54px_92px] items-center gap-2.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    <span aria-hidden="true" />
                    <span className="text-center">#</span>
                    <span>Track / Artist</span>
                    <span className="text-right">BPM</span>
                    <span className="text-center">Key</span>
                    <span className="text-center">Energy</span>
                    <span className="text-right">Duration</span>
                    <span className="text-right">Actions</span>
                  </div>

                  <div ref={crateScrollRef} className="flex-1 min-h-0 overflow-y-auto pr-1">
                    <DndContext
                      sensors={sensors}
                      collisionDetection={closestCenter}
                      onDragEnd={handleDragEnd}
                    >
                      <SortableContext
                        items={displayedCrateTrackIds}
                        strategy={verticalListSortingStrategy}
                      >
                        <div
                          style={{
                            position: 'relative',
                            width: '100%',
                            height: `${crateVirtualizer.getTotalSize()}px`
                          }}
                        >
                          {crateVirtualizer.getVirtualItems().map((virtualRow) => {
                            const idx = virtualRow.index
                            const track = displayedCrateTracks[idx]
                            const nextTrack =
                              idx < displayedCrateTracks.length - 1
                                ? displayedCrateTracks[idx + 1]
                                : null
                            const transitionMatch = nextTrack
                              ? computeSetlistTransitionBadge(track, nextTrack)
                              : null

                            return (
                              <div
                                key={track.id}
                                style={{
                                  position: 'absolute',
                                  top: 0,
                                  left: 0,
                                  width: '100%',
                                  height: `${virtualRow.size}px`,
                                  transform: `translateY(${virtualRow.start}px)`
                                }}
                              >
                                <SortableCrateRow
                                  track={track}
                                  index={idx}
                                  isInspected={inspectedTrack?.id === track.id}
                                  canDragReorder={canDragReorder}
                                  onInspect={setInspectedTrackId}
                                  onLoadDeck={handleLoadDeck}
                                  onRemove={handleRemoveFromCrate}
                                />
                                {transitionMatch && (
                                  <TransitionConnector match={transitionMatch} />
                                )}
                              </div>
                            )
                          })}
                        </div>
                      </SortableContext>
                    </DndContext>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Library Pool (always visible when no crate selected, or toggled when a crate is active) */}
          {(!activePlaylist || libraryPoolOpen) && (
            <div
              className={`flex min-h-0 flex-col overflow-hidden ${
                activePlaylist
                  ? 'h-[45%] min-h-[180px] shrink-0 gap-2 border-t border-white/[0.08] px-5 py-3'
                  : 'flex-1 gap-2.5 p-5'
              }`}
            >
              <div className="flex shrink-0 items-center justify-between">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                  {activePlaylist
                    ? `Library Pool (${filteredLibraryTracks.length} matching)`
                    : `Matching Library Tracks (${filteredLibraryTracks.length})`}
                </h2>
              </div>

              {filteredLibraryTracks.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-white/[0.08] bg-surface1 p-8 text-center">
                  <p className="text-sm font-semibold text-white">No matching tracks</p>
                  <p className="mt-1 text-xs text-slate-400">
                    Try enabling Compatible keys, widening the BPM range, or clearing the search box.
                  </p>
                </div>
              ) : (
                <div ref={poolScrollRef} className="flex-1 min-h-0 overflow-y-auto pr-1">
                  <div
                    style={{
                      position: 'relative',
                      width: '100%',
                      height: `${poolVirtualizer.getTotalSize()}px`
                    }}
                  >
                    {poolVirtualizer.getVirtualItems().map((virtualRow) => {
                      const track = filteredLibraryTracks[virtualRow.index]
                      return (
                        <div
                          key={track.id}
                          style={{
                            position: 'absolute',
                            top: 0,
                            left: 0,
                            width: '100%',
                            height: `${virtualRow.size}px`,
                            transform: `translateY(${virtualRow.start}px)`
                          }}
                        >
                          <PoolTrackRow
                            track={track}
                            isInspected={inspectedTrack?.id === track.id}
                            activePlaylistName={activePlaylist ? activePlaylist.name : null}
                            alreadyInCrate={crateTrackIdSet.has(track.id)}
                            onInspect={setInspectedTrackId}
                            onLoadDeck={handleLoadDeck}
                            onAddToCrate={handleAddToCrate}
                          />
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Right Rail: Inline Track Inspector */}
      <TrackInspectorPanel track={inspectedTrack} onOpenFullModal={openTrackInfo} />

      {/* Full Folder Manager Modal */}
      <Dialog.Root open={manageFoldersOpen} onOpenChange={setManageFoldersOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/75" />
          <Dialog.Content
            aria-modal="true"
            className="fixed left-1/2 top-1/2 z-50 -translate-x-1/2 -translate-y-1/2 flex h-[80vh] w-[calc(100vw-2rem)] max-w-3xl flex-col overflow-hidden rounded-2xl border border-white/[0.14] bg-surface2 shadow-2xl focus-visible:outline-none"
          >
            <div className="flex items-center justify-between border-b border-white/[0.08] bg-surface1 px-5 py-3.5">
              <Dialog.Title className="text-sm font-bold text-white">
                Manage Watched Folders
              </Dialog.Title>
              <Dialog.Close asChild>
                <button
                  type="button"
                  aria-label="Close Folder Manager"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </Dialog.Close>
            </div>
            <div className="flex-1 overflow-hidden">
              <FolderManager />
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Wi-Fi Playlist Sync Modal */}
      <PlaylistSyncModal source={syncSource} onClose={() => setSyncSource(null)} />
    </div>
  )
}
