import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import {
  FolderOpen,
  ImagePlus,
  Loader2,
  Save,
  SlidersHorizontal
} from 'lucide-react'
import { parseKeyToCamelot } from '@shared/camelot'
import type {
  TrackLyricsRecord,
  TrackMetadataUpdateInput,
  TrackRecord,
  TrackTechnicalInfo
} from '@shared/types'
import { ArtworkCover } from '@/components/common/ArtworkCover'
import { EnergyMeter } from '@/components/common/EnergyMeter'
import { KeyBadge } from '@/components/common/KeyBadge'
import { useLibraryStore } from '@/store/useLibraryStore'
import { usePlayerStore } from '@/store/usePlayerStore'
import { formatReplayGain } from '@/utils/format'

export interface TrackInspectorPanelProps {
  track: TrackRecord | null
  onOpenFullModal?: (track: TrackRecord) => void
  className?: string
}

interface InspectorDraft {
  title: string
  artist: string
  album: string
  genre: string
  bpm: string
  key: string
}

const EMPTY_DRAFT: InspectorDraft = {
  title: '',
  artist: '',
  album: '',
  genre: '',
  bpm: '',
  key: ''
}

function draftFromTrack(track: TrackRecord): InspectorDraft {
  return {
    title: track.title ?? '',
    artist: track.artist ?? '',
    album: track.album ?? '',
    genre: track.genre ?? '',
    bpm: track.bpm != null ? String(track.bpm) : '',
    key: track.camelotKey ?? track.musicalKey ?? ''
  }
}

function metadataFieldsEqual(a: TrackRecord, b: TrackRecord): boolean {
  return (
    a.title === b.title &&
    a.artist === b.artist &&
    a.album === b.album &&
    a.genre === b.genre &&
    a.bpm === b.bpm &&
    a.musicalKey === b.musicalKey &&
    a.camelotKey === b.camelotKey
  )
}

function getBpmSourceLabel(source: TrackRecord['bpmSource']): string | null {
  if (source === 'analyzed') return 'DSP'
  if (source === 'tag') return 'TAG'
  if (source === 'manual') return 'MANUAL'
  return null
}

function formatTechnicalFormat(
  track: TrackRecord,
  tech: TrackTechnicalInfo | null
): string {
  const codecLabel = (tech?.container ?? track.format).toUpperCase()
  const parts: string[] = [codecLabel]
  if (tech?.bitsPerSample != null && tech.bitsPerSample > 0) {
    parts.push(`${tech.bitsPerSample}-bit`)
  }
  if (tech?.sampleRate != null && tech.sampleRate > 0) {
    const khz = tech.sampleRate / 1000
    const khzLabel = `${Number.isInteger(khz) ? khz : Number(khz.toFixed(1))} kHz`
    if (parts.length > 1) {
      return `${parts[0]} ${parts[1]} / ${khzLabel}`
    }
    return `${parts[0]} / ${khzLabel}`
  }
  return parts.join(' ')
}

function formatTechnicalBitrate(bitrate: number | null | undefined): string {
  if (bitrate == null || !Number.isFinite(bitrate) || bitrate <= 0) return '—'
  const kbps = Math.round(bitrate / 1000)
  return `${kbps.toLocaleString('en-US')} kbps`
}

function formatLyricsStatus(
  lyrics: TrackLyricsRecord | null,
  tech: TrackTechnicalInfo | null
): string {
  if (lyrics?.syncedLyrics && lyrics.syncedLyrics.trim().length > 0) return 'Synced'
  if (lyrics?.isInstrumental) return 'Instrumental'
  if (lyrics?.plainLyrics && lyrics.plainLyrics.trim().length > 0) return 'Static'
  if (tech?.hasEmbeddedLyrics) return 'Embedded'
  return 'None'
}

const INPUT_CLASS =
  'h-8 w-full rounded-lg border border-white/[0.08] bg-surfaceInset px-2.5 text-xs text-slate-100 placeholder:text-slate-400 focus:border-accent/70 focus-visible:outline-none transition-colors'
const LABEL_CLASS =
  'mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-300'

export function TrackInspectorPanel({
  track,
  onOpenFullModal,
  className = ''
}: TrackInspectorPanelProps) {
  const openTrackInfo = useLibraryStore((s) => s.openTrackInfo)
  const updateTrackMetadata = useLibraryStore((s) => s.updateTrackMetadata)
  const pickTrackArtwork = useLibraryStore((s) => s.pickTrackArtwork)
  const inspectTrackFile = useLibraryStore((s) => s.inspectTrackFile)
  const revealTrackInFolder = useLibraryStore((s) => s.revealTrackInFolder)
  const pushToast = usePlayerStore((s) => s.pushToast)

  const [draft, setDraft] = useState<InspectorDraft>(EMPTY_DRAFT)
  const [techInfo, setTechInfo] = useState<TrackTechnicalInfo | null>(null)
  const [lyricsInfo, setLyricsInfo] = useState<TrackLyricsRecord | null>(null)
  const [isInspecting, setIsInspecting] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [isUpdatingCover, setIsUpdatingCover] = useState(false)
  const [validationError, setValidationError] = useState<string | null>(null)

  const prevTrackRef = useRef<TrackRecord | null>(null)
  const inspectSeqRef = useRef(0)

  const loadTechnicalDetails = useCallback(
    async (trackId: number) => {
      const seq = ++inspectSeqRef.current
      setIsInspecting(true)
      try {
        const lyricsPromise =
          typeof window !== 'undefined' && window.api?.lyrics?.getForTrack
            ? window.api.lyrics.getForTrack(trackId, { allowOnline: false }).catch(() => null)
            : Promise.resolve(null)

        const [tech, lyrics] = await Promise.all([
          inspectTrackFile(trackId).catch(() => null),
          lyricsPromise
        ])

        if (seq === inspectSeqRef.current) {
          setTechInfo(tech)
          setLyricsInfo(lyrics)
        }
      } finally {
        if (seq === inspectSeqRef.current) {
          setIsInspecting(false)
        }
      }
    },
    [inspectTrackFile]
  )

  useEffect(() => {
    if (!track) {
      prevTrackRef.current = null
      inspectSeqRef.current++
      setDraft(EMPTY_DRAFT)
      setTechInfo(null)
      setLyricsInfo(null)
      setIsInspecting(false)
      setValidationError(null)
      return
    }

    const prev = prevTrackRef.current
    const isNewTrack = !prev || prev.id !== track.id

    if (isNewTrack) {
      setDraft(draftFromTrack(track))
      setValidationError(null)
      setTechInfo(null)
      setLyricsInfo(null)
      void loadTechnicalDetails(track.id)
    } else if (!metadataFieldsEqual(prev, track)) {
      setDraft(draftFromTrack(track))
      setValidationError(null)
    }

    prevTrackRef.current = track
  }, [track, loadTechnicalDetails])

  const initialDraft = useMemo(
    () => (track ? draftFromTrack(track) : EMPTY_DRAFT),
    [track]
  )

  const isDirty = useMemo(() => {
    if (!track) return false
    return (
      draft.title !== initialDraft.title ||
      draft.artist !== initialDraft.artist ||
      draft.album !== initialDraft.album ||
      draft.genre !== initialDraft.genre ||
      draft.bpm !== initialDraft.bpm ||
      draft.key !== initialDraft.key
    )
  }, [track, draft, initialDraft])

  const parsedCamelot = useMemo(() => parseKeyToCamelot(draft.key), [draft.key])

  const validation = useMemo(() => {
    if (!track) return { valid: false, error: null as string | null }
    if (!draft.title.trim()) {
      return { valid: false, error: 'Title is required.' }
    }
    if (draft.bpm.trim() !== '') {
      const n = Number(draft.bpm.trim())
      if (!Number.isFinite(n) || n < 30 || n > 300) {
        return { valid: false, error: 'BPM must be between 30 and 300.' }
      }
    }
    if (draft.key.trim() !== '' && !parsedCamelot) {
      return {
        valid: false,
        error: 'Key must be Musical (Am, F#m, Eb) or Camelot (8A, 12B).'
      }
    }
    return { valid: true, error: null }
  }, [track, draft, parsedCamelot])

  if (!track) {
    return (
      <aside
        aria-label="Track Inspector"
        className={`w-80 xl:w-[340px] shrink-0 border-l border-white/[0.08] bg-surface1 flex flex-col overflow-hidden ${className}`}
      >
        <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3">
          <h2 className="text-sm font-semibold text-white">Track Inspector</h2>
        </div>
        <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
          <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-white/[0.08] bg-surface2 text-slate-400">
            <SlidersHorizontal className="h-5 w-5" />
          </div>
          <p className="text-xs font-semibold text-slate-200">Select a Track to Inspect</p>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
            Click any track in your crate or library pool to edit tags, BPM, Camelot key, and technical readout.
          </p>
        </div>
      </aside>
    )
  }

  const bpmSourceBadge = getBpmSourceLabel(track.bpmSource)
  const previewMusicalName =
    parsedCamelot !== null ? undefined : track.musicalKey ?? undefined

  const handleFieldChange = (field: keyof InspectorDraft, value: string) => {
    setDraft((prev) => ({ ...prev, [field]: value }))
    if (validationError) setValidationError(null)
  }

  const handlePickCover = async () => {
    if (isUpdatingCover || isSaving) return
    setIsUpdatingCover(true)
    try {
      const updated = await pickTrackArtwork(track.id)
      if (updated) {
        pushToast({
          type: 'info',
          title: 'Cover Updated',
          message: `Updated artwork for "${updated.title}".`
        })
      }
    } finally {
      setIsUpdatingCover(false)
    }
  }

  const handleSave = async (e: FormEvent) => {
    e.preventDefault()
    if (isSaving || !isDirty) return
    if (!validation.valid) {
      setValidationError(validation.error)
      return
    }

    const patch: TrackMetadataUpdateInput = {}
    const trimmedTitle = draft.title.trim()
    const trimmedArtist = draft.artist.trim() || 'Unknown Artist'
    const trimmedAlbum = draft.album.trim() || 'Unknown Album'
    const nextGenre = draft.genre.trim() || null

    if (trimmedTitle !== track.title) patch.title = trimmedTitle
    if (trimmedArtist !== track.artist) patch.artist = trimmedArtist
    if (trimmedAlbum !== track.album) patch.album = trimmedAlbum
    if (nextGenre !== (track.genre ?? null)) patch.genre = nextGenre

    let nextBpm: number | null = null
    if (draft.bpm.trim() !== '') {
      nextBpm = Math.round(Number(draft.bpm.trim()) * 10) / 10
    }
    if (nextBpm !== (track.bpm ?? null)) {
      patch.bpm = nextBpm
    }

    const trimmedKey = draft.key.trim()
    const initialKeyStr = (track.camelotKey ?? track.musicalKey ?? '').trim()
    if (trimmedKey !== initialKeyStr) {
      patch.musicalKey = trimmedKey || null
      patch.camelotKey = trimmedKey ? parsedCamelot : null
    }

    if (Object.keys(patch).length === 0) return

    setIsSaving(true)
    setValidationError(null)
    try {
      const updated = await updateTrackMetadata(track.id, patch)
      if (updated) {
        setDraft(draftFromTrack(updated))
        pushToast({
          type: 'info',
          title: 'Changes Saved',
          message: `Updated metadata for "${updated.title}".`
        })
      } else {
        setValidationError(
          useLibraryStore.getState().errorMessage ?? 'Could not save metadata changes.'
        )
      }
    } finally {
      setIsSaving(false)
    }
  }

  const handleOpenFullModal = () => {
    if (onOpenFullModal) {
      onOpenFullModal(track)
    } else {
      openTrackInfo(track)
    }
  }

  const canSave = isDirty && validation.valid && !isSaving

  return (
    <aside
      aria-label="Track Inspector"
      className={`w-80 xl:w-[340px] shrink-0 border-l border-white/[0.08] bg-surface1 flex flex-col overflow-hidden ${className}`}
    >
      <form
        noValidate
        onSubmit={(e) => void handleSave(e)}
        className="flex h-full flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] px-4 py-3">
          <h2 className="truncate text-sm font-semibold text-white">Track Inspector</h2>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleOpenFullModal}
              aria-label="Full Editor (I)"
              title="Open full Track Info modal (I)"
              className="inline-flex h-7 items-center rounded-lg border border-white/[0.08] bg-surfaceInset px-2 text-[11px] font-medium text-slate-300 hover:border-white/[0.16] hover:text-white transition-colors"
            >
              Full Editor (I)
            </button>
            <button
              type="submit"
              disabled={!canSave}
              className={`inline-flex h-7 items-center gap-1 rounded-lg px-2.5 text-[11px] font-semibold transition-colors ${
                canSave
                  ? 'bg-deckA text-slate-950 hover:brightness-110'
                  : 'border border-white/[0.08] bg-surface2 text-slate-400 opacity-60 cursor-not-allowed'
              }`}
            >
              {isSaving ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Save className="h-3 w-3" />
              )}
              <span>Save Changes</span>
            </button>
          </div>
        </div>

        {/* Scrollable Inspector Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {/* Artwork & Quick File Actions */}
          <div className="flex flex-col items-center">
            <ArtworkCover
              artworkPath={track.artworkPath}
              alt={`${track.title} artwork`}
              className="h-36 w-36"
              iconClassName="h-12 w-12"
              roundedClassName="rounded-xl"
            />
            <div className="mt-3 flex w-full items-center gap-2">
              <button
                type="button"
                disabled={isUpdatingCover || isSaving}
                onClick={() => void handlePickCover()}
                className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/[0.08] bg-surface2 px-2.5 text-[11px] font-medium text-slate-200 hover:border-white/[0.16] hover:text-white disabled:opacity-50 transition-colors"
              >
                {isUpdatingCover ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ImagePlus className="h-3.5 w-3.5 text-slate-300" />
                )}
                <span>Change Cover</span>
              </button>
              <button
                type="button"
                onClick={() => void revealTrackInFolder(track.id)}
                className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/[0.08] bg-surface2 px-2.5 text-[11px] font-medium text-slate-200 hover:border-white/[0.16] hover:text-white transition-colors"
              >
                <FolderOpen className="h-3.5 w-3.5 text-slate-300" />
                <span>Reveal File</span>
              </button>
            </div>
          </div>

          {validationError && (
            <div
              role="alert"
              className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-2 text-[11px] text-rose-200"
            >
              {validationError}
            </div>
          )}

          {/* Editable Metadata */}
          <div className="space-y-2.5">
            <div>
              <label htmlFor="inspector-title" className={LABEL_CLASS}>
                Title
              </label>
              <input
                id="inspector-title"
                type="text"
                value={draft.title}
                onChange={(e) => handleFieldChange('title', e.target.value)}
                aria-label="Track title"
                placeholder="Track title"
                className={`${INPUT_CLASS} font-medium`}
              />
            </div>

            <div>
              <label htmlFor="inspector-artist" className={LABEL_CLASS}>
                Artist
              </label>
              <input
                id="inspector-artist"
                type="text"
                value={draft.artist}
                onChange={(e) => handleFieldChange('artist', e.target.value)}
                aria-label="Track artist"
                placeholder="Artist"
                className={INPUT_CLASS}
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="inspector-album" className={LABEL_CLASS}>
                  Album
                </label>
                <input
                  id="inspector-album"
                  type="text"
                  value={draft.album}
                  onChange={(e) => handleFieldChange('album', e.target.value)}
                  aria-label="Track album"
                  placeholder="Album"
                  className={INPUT_CLASS}
                />
              </div>

              <div>
                <label htmlFor="inspector-genre" className={LABEL_CLASS}>
                  Genre
                </label>
                <input
                  id="inspector-genre"
                  type="text"
                  value={draft.genre}
                  onChange={(e) => handleFieldChange('genre', e.target.value)}
                  aria-label="Track genre"
                  placeholder="Genre"
                  className={INPUT_CLASS}
                />
              </div>
            </div>

            {/* BPM Row */}
            <div>
              <label htmlFor="inspector-bpm" className={LABEL_CLASS}>
                BPM
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="inspector-bpm"
                  type="number"
                  min={30}
                  max={300}
                  step="0.1"
                  value={draft.bpm}
                  onChange={(e) => handleFieldChange('bpm', e.target.value)}
                  aria-label="Track BPM"
                  placeholder="30–300"
                  className={`${INPUT_CLASS} flex-1 font-mono tabular-nums`}
                />
                {bpmSourceBadge && (
                  <span className="inline-flex h-8 shrink-0 items-center rounded-lg border border-white/[0.08] bg-surface2 px-2 font-mono text-[11px] font-semibold text-slate-300">
                    {bpmSourceBadge}
                  </span>
                )}
              </div>
            </div>

            {/* Key Row */}
            <div>
              <label htmlFor="inspector-key" className={LABEL_CLASS}>
                Key
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="inspector-key"
                  type="text"
                  value={draft.key}
                  onChange={(e) => handleFieldChange('key', e.target.value)}
                  aria-label="Track key"
                  placeholder="e.g. 9A or Em"
                  className={`${INPUT_CLASS} flex-1 font-mono`}
                />
                <KeyBadge
                  camelotKey={parsedCamelot}
                  musicalKey={previewMusicalName}
                  showMusicalName
                  size="sm"
                  className="shrink-0"
                />
              </div>
            </div>

            {/* Read-only Energy */}
            <div className="flex items-center justify-between rounded-lg border border-white/[0.08] bg-surfaceInset px-3 py-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                Energy
              </span>
              <div className="flex items-center gap-2">
                <span className="font-mono text-[11px] tabular-nums text-slate-300">
                  {track.energy !== null && Number.isFinite(track.energy)
                    ? `${Math.max(1, Math.round(track.energy * 5))}/5`
                    : '—'}
                </span>
                <EnergyMeter energy={track.energy} showValue={false} size="sm" />
              </div>
            </div>
          </div>

          {/* Technical Readout */}
          <div className="border-t border-white/[0.08] pt-3.5">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                Technical Readout
              </h3>
              {isInspecting && <Loader2 className="h-3 w-3 animate-spin text-accent" />}
            </div>

            <dl className="space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-[11px] text-slate-400">Format</dt>
                <dd className="truncate font-mono text-[11px] tabular-nums text-slate-200">
                  {formatTechnicalFormat(track, techInfo)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-[11px] text-slate-400">Bitrate</dt>
                <dd className="font-mono text-[11px] tabular-nums text-slate-200">
                  {formatTechnicalBitrate(techInfo?.bitrate)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-[11px] text-slate-400">Gain</dt>
                <dd className="font-mono text-[11px] tabular-nums text-slate-200">
                  {track.replaygainDb !== null && Number.isFinite(track.replaygainDb)
                    ? `ReplayGain ${formatReplayGain(track.replaygainDb)}`
                    : '—'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-[11px] text-slate-400">Hot Cues</dt>
                <dd className="font-mono text-[11px] tabular-nums text-slate-200">
                  {(track.hotCues?.length ?? 0)} set
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-[11px] text-slate-400">Lyrics</dt>
                <dd className="text-[11px] font-medium text-slate-200">
                  {formatLyricsStatus(lyricsInfo, techInfo)}
                </dd>
              </div>
            </dl>
          </div>
        </div>
      </form>
    </aside>
  )
}
