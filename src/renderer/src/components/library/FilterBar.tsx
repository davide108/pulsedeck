import { useEffect, useRef, useState } from 'react'
import {
  Check,
  Columns3,
  FilterX,
  Folder,
  KeyRound,
  Link2,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X
} from 'lucide-react'
import { camelotToMusicalName } from '@shared/camelot'
import { parsePartyExternalUrl } from '@shared/externalUrl'
import type { TrackTableColumnId } from '@shared/types'
import { useLibraryStore } from '@/store/useLibraryStore'

let handledFocusSearchNonce = 0

const COLUMN_OPTIONS: Array<{ id: TrackTableColumnId; label: string }> = [
  { id: 'album', label: 'Album' },
  { id: 'genre', label: 'Genre' },
  { id: 'bpm', label: 'BPM' },
  { id: 'key', label: 'Key' },
  { id: 'energy', label: 'Energy' },
  { id: 'liked', label: 'Liked' },
  { id: 'duration', label: 'Time' }
]

interface FilterBarProps {
  showFolderFilter?: boolean
  showColumnPicker?: boolean
}

export function FilterBar({
  showFolderFilter = true,
  showColumnPicker = true
}: FilterBarProps) {
  const filter = useLibraryStore((s) => s.filter)
  const facets = useLibraryStore((s) => s.facets)
  const folders = useLibraryStore((s) => s.folders)
  const tracksCount = useLibraryStore((s) => s.tracks.length)
  const focusSearchNonce = useLibraryStore((s) => s.focusSearchNonce)
  const visibleTableColumns = useLibraryStore((s) => s.visibleTableColumns)
  const setFilter = useLibraryStore((s) => s.setFilter)
  const resetFilter = useLibraryStore((s) => s.resetFilter)
  const toggleTableColumn = useLibraryStore((s) => s.toggleTableColumn)
  const resetTableColumns = useLibraryStore((s) => s.resetTableColumns)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const colPickerRef = useRef<HTMLDivElement>(null)
  const [colPickerOpen, setColPickerOpen] = useState(false)

  useEffect(() => {
    if (focusSearchNonce > handledFocusSearchNonce) {
      handledFocusSearchNonce = focusSearchNonce
      searchInputRef.current?.focus()
      searchInputRef.current?.select()
    }
  }, [focusSearchNonce])

  useEffect(() => {
    if (!colPickerOpen) return
    const handleOutside = (e: MouseEvent) => {
      if (colPickerRef.current && !colPickerRef.current.contains(e.target as Node)) {
        setColPickerOpen(false)
      }
    }
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setColPickerOpen(false)
      }
    }
    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('keydown', handleKey)
    }
  }, [colPickerOpen])

  const hasActiveFilter = Boolean(
    filter.search?.trim() ||
      filter.genre ||
      filter.camelotKey ||
      filter.bpmMin != null ||
      filter.bpmMax != null ||
      (showFolderFilter && filter.folderId != null)
  )

  const parseBpmInput = (val: string): number | null => {
    const trimmed = val.trim()
    if (!trimmed) return null
    const parsed = Number(trimmed)
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null
  }

  const isDetectedLink = Boolean(parsePartyExternalUrl(filter.search ?? ''))

  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-white/[0.07] bg-surface1 px-5 py-2.5">
      {/* Instant search & online link detection (F / Ctrl+F) */}
      <div className="relative min-w-[200px] flex-1 max-w-xs">
        {isDetectedLink ? (
          <Link2 className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-accentGlow" />
        ) : (
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
        )}
        <input
          ref={searchInputRef}
          type="text"
          value={filter.search ?? ''}
          onChange={(e) => setFilter({ search: e.target.value })}
          placeholder="Search library or paste Spotify / YouTube link..."
          aria-label="Filter library tracks"
          className="h-8 w-full rounded-lg border border-white/10 bg-surfaceInset pl-8 pr-9 text-xs text-slate-100 placeholder:text-slate-400 focus-visible:border-accent/70 focus-visible:outline-none transition-colors"
        />
        {filter.search ? (
          <button
            type="button"
            onClick={() => setFilter({ search: '' })}
            className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
            title="Clear search"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : (
          <kbd className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded border border-white/10 bg-white/[0.05] px-1.5 py-0.5 font-mono text-[11px] leading-none text-slate-400">
            F
          </kbd>
        )}
      </div>

      {/* Genre select */}
      <div className="relative flex items-center">
        <SlidersHorizontal className="pointer-events-none absolute left-2.5 h-3 w-3 text-slate-400" />
        <select
          value={filter.genre ?? ''}
          onChange={(e) => setFilter({ genre: e.target.value || null })}
          aria-label="Filter by genre"
          className="h-8 rounded-lg border border-white/10 bg-surfaceInset pl-7 pr-6 text-xs text-slate-200 focus-visible:border-accent/70 focus-visible:outline-none transition-colors"
        >
          <option value="">All Genres</option>
          {facets.genres.map((genre) => (
            <option key={genre} value={genre}>
              {genre}
            </option>
          ))}
        </select>
      </div>

      {/* Camelot Key select */}
      <div className="relative flex items-center">
        <KeyRound className="pointer-events-none absolute left-2.5 h-3 w-3 text-slate-400" />
        <select
          value={filter.camelotKey ?? ''}
          onChange={(e) => setFilter({ camelotKey: e.target.value || null })}
          aria-label="Filter by Camelot key"
          className="h-8 rounded-lg border border-white/10 bg-surfaceInset pl-7 pr-6 text-xs text-slate-200 focus-visible:border-accent/70 focus-visible:outline-none transition-colors"
        >
          <option value="">All Keys</option>
          {facets.keys.map((key) => {
            const musical = camelotToMusicalName(key)
            return (
              <option key={key} value={key}>
                {musical ? `${key} · ${musical}` : key}
              </option>
            )
          })}
        </select>
      </div>

      {/* BPM Min / Max */}
      <div className="flex h-8 items-center gap-1 rounded-lg border border-white/10 bg-surfaceInset px-2.5 focus-within:border-accent/70 transition-colors">
        <span className="text-[11px] font-medium text-slate-400">BPM</span>
        <input
          type="number"
          min={40}
          max={250}
          value={filter.bpmMin ?? ''}
          onChange={(e) => setFilter({ bpmMin: parseBpmInput(e.target.value) })}
          placeholder={facets.minBpm ? String(Math.round(facets.minBpm)) : 'Min'}
          aria-label="Minimum BPM"
          className="w-12 bg-transparent text-center font-mono text-xs text-slate-100 placeholder:text-slate-400 focus-visible:outline-none"
        />
        <span className="text-slate-400">–</span>
        <input
          type="number"
          min={40}
          max={250}
          value={filter.bpmMax ?? ''}
          onChange={(e) => setFilter({ bpmMax: parseBpmInput(e.target.value) })}
          placeholder={facets.maxBpm ? String(Math.round(facets.maxBpm)) : 'Max'}
          aria-label="Maximum BPM"
          className="w-12 bg-transparent text-center font-mono text-xs text-slate-100 placeholder:text-slate-400 focus-visible:outline-none"
        />
      </div>

      {/* Source Folder select */}
      {showFolderFilter && folders.length > 0 && (
        <div className="relative flex items-center">
          <Folder className="pointer-events-none absolute left-2.5 h-3 w-3 text-slate-400" />
          <select
            value={filter.folderId ?? ''}
            onChange={(e) =>
              setFilter({ folderId: e.target.value ? Number(e.target.value) : null })
            }
            aria-label="Filter by source folder"
            className="h-8 max-w-[160px] rounded-lg border border-white/10 bg-surfaceInset pl-7 pr-6 text-xs text-slate-200 focus-visible:border-accent/70 focus-visible:outline-none transition-colors"
          >
            <option value="">All Folders</option>
            {folders
              .filter((f) => f.isActive)
              .map((folder) => (
                <option key={folder.id} value={folder.id}>
                  {folder.name}
                </option>
              ))}
          </select>
        </div>
      )}

      {hasActiveFilter && (
        <button
          type="button"
          onClick={resetFilter}
          className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/10 bg-surfaceInset px-2.5 text-xs font-medium text-slate-300 hover:border-white/20 hover:bg-white/[0.06] hover:text-white transition-colors"
        >
          <FilterX className="h-3.5 w-3.5" />
          <span>Reset</span>
        </button>
      )}

      <div className="ml-auto flex items-center gap-2.5">
        {showColumnPicker && (
          <div ref={colPickerRef} className="relative">
            <button
              type="button"
              onClick={() => setColPickerOpen((prev) => !prev)}
              aria-haspopup="menu"
              aria-expanded={colPickerOpen}
              aria-label="Toggle table columns"
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors ${
                colPickerOpen
                  ? 'border-accent/50 bg-accent/15 text-white'
                  : 'border-white/10 bg-surfaceInset text-slate-300 hover:border-white/20 hover:text-white'
              }`}
            >
              <Columns3 className="h-3.5 w-3.5 text-slate-400" />
              <span>Columns</span>
            </button>

            {colPickerOpen && (
              <div
                role="menu"
                aria-label="Visible track table columns"
                className="absolute right-0 top-10 z-40 w-48 rounded-xl border border-white/[0.12] bg-surface2 p-1.5 shadow-2xl"
              >
                <div className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Visible Columns
                </div>
                <div className="space-y-0.5">
                  {COLUMN_OPTIONS.map((col) => {
                    const checked = visibleTableColumns[col.id]
                    return (
                      <button
                        key={col.id}
                        type="button"
                        role="menuitemcheckbox"
                        aria-checked={checked}
                        onClick={() => toggleTableColumn(col.id)}
                        className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs text-slate-200 hover:bg-white/[0.06] hover:text-white transition-colors"
                      >
                        <span>{col.label}</span>
                        <span
                          className={`flex h-4 w-4 items-center justify-center rounded border ${
                            checked
                              ? 'border-accent bg-accent text-white'
                              : 'border-white/20 bg-surfaceInset text-transparent'
                          }`}
                        >
                          <Check className="h-3 w-3" />
                        </span>
                      </button>
                    )
                  })}
                </div>
                <div className="mt-1.5 border-t border-white/[0.08] pt-1.5">
                  <button
                    type="button"
                    onClick={resetTableColumns}
                    className="flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-medium text-slate-300 hover:bg-white/[0.06] hover:text-white transition-colors"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>Reset Columns</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        <div className="text-[11px] font-medium tabular-nums text-slate-400">
          {tracksCount} {tracksCount === 1 ? 'track' : 'tracks'}
        </div>
      </div>
    </div>
  )
}
