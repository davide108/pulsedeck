import { computeBpmCompatibility } from '@shared/autoDjEngine'
import { getCamelotCompatibility, parseKeyToCamelot } from '@shared/camelot'
import type { TrackRecord } from '@shared/types'

export interface SetlistTransitionMatch {
  scorePct: number
  fromKey: string | null
  toKey: string | null
  bpmDelta: number | null
  harmonicRelation: string
  compatible: boolean
  tier: 'high' | 'medium' | 'clash' | 'unknown'
  label: string
}

export interface CrateFilterOptions {
  camelotKey: string | null
  includeCompatibleKeys: boolean
  bpmMin: number | null
  bpmMax: number | null
  search?: string
}

export interface CrateSummary {
  trackCount: number
  totalDurationSec: number
  minBpm: number | null
  maxBpm: number | null
}

function normalizeCamelot(raw: string | null | undefined): string | null {
  if (!raw) return null
  const parsed = parseKeyToCamelot(raw)
  if (parsed) return parsed
  const trimmed = raw.trim().toUpperCase()
  return trimmed.length > 0 ? trimmed : null
}

export function computeSetlistTransitionBadge(
  fromTrack: TrackRecord,
  toTrack: TrackRecord
): SetlistTransitionMatch {
  const fromKey = normalizeCamelot(fromTrack.camelotKey ?? fromTrack.musicalKey)
  const toKey = normalizeCamelot(toTrack.camelotKey ?? toTrack.musicalKey)

  const harm = getCamelotCompatibility(fromKey, toKey)
  const bpmCompat = computeBpmCompatibility(fromTrack.bpm, toTrack.bpm)

  const fromValidBpm =
    fromTrack.bpm !== null && Number.isFinite(fromTrack.bpm) && fromTrack.bpm > 0
      ? fromTrack.bpm
      : null
  const toValidBpm =
    toTrack.bpm !== null && Number.isFinite(toTrack.bpm) && toTrack.bpm > 0
      ? toTrack.bpm
      : null
  const bpmDelta =
    fromValidBpm !== null && toValidBpm !== null
      ? Number((toValidBpm - fromValidBpm).toFixed(1))
      : null

  const scorePct = Math.max(
    0,
    Math.min(100, Math.round((0.55 * harm.score + 0.45 * bpmCompat.score) * 100))
  )

  const hasBothKeys = Boolean(fromKey && toKey)
  const hasBothBpms = bpmDelta !== null

  let tier: SetlistTransitionMatch['tier']
  if (!hasBothKeys && !hasBothBpms) {
    tier = 'unknown'
  } else if (harm.compatible && scorePct >= 80) {
    tier = 'high'
  } else if (harm.compatible || scorePct >= 60) {
    tier = 'medium'
  } else {
    tier = 'clash'
  }

  let label: string
  if (hasBothKeys && fromKey && toKey) {
    label = `${scorePct}% · ${fromKey}→${toKey}`
  } else if (hasBothBpms && fromValidBpm !== null && toValidBpm !== null) {
    label = `${scorePct}% · ${Math.round(fromValidBpm)}→${Math.round(toValidBpm)}`
  } else {
    label = `${scorePct}%`
  }

  return {
    scorePct,
    fromKey,
    toKey,
    bpmDelta,
    harmonicRelation: harm.relation,
    compatible: harm.compatible,
    tier,
    label
  }
}

export function filterCrateTracks(
  tracks: TrackRecord[],
  opts: CrateFilterOptions
): TrackRecord[] {
  const targetKey = normalizeCamelot(opts.camelotKey)
  const hasBpmMin =
    opts.bpmMin !== null && Number.isFinite(opts.bpmMin) && opts.bpmMin > 0
  const hasBpmMax =
    opts.bpmMax !== null && Number.isFinite(opts.bpmMax) && opts.bpmMax > 0
  const hasSearch = Boolean(opts.search && opts.search.trim().length > 0)
  if (!targetKey && !hasBpmMin && !hasBpmMax && !hasSearch) {
    return tracks
  }

  const searchTokens = (opts.search ?? '')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((tok) => tok.length > 0)

  return tracks.filter((track) => {
    if (targetKey) {
      const trackKey = normalizeCamelot(track.camelotKey ?? track.musicalKey)
      if (!trackKey) return false
      if (opts.includeCompatibleKeys) {
        if (!getCamelotCompatibility(targetKey, trackKey).compatible) {
          return false
        }
      } else if (trackKey !== targetKey) {
        return false
      }
    }

    if (hasBpmMin || hasBpmMax) {
      if (track.bpm === null || !Number.isFinite(track.bpm) || track.bpm <= 0) {
        return false
      }
      if (hasBpmMin && opts.bpmMin !== null && track.bpm < opts.bpmMin) {
        return false
      }
      if (hasBpmMax && opts.bpmMax !== null && track.bpm > opts.bpmMax) {
        return false
      }
    }

    if (searchTokens.length > 0) {
      const haystack = [
        track.title,
        track.artist,
        track.album,
        track.genre ?? '',
        track.camelotKey ?? '',
        track.musicalKey ?? ''
      ]
        .join(' ')
        .toLowerCase()

      for (const token of searchTokens) {
        if (!haystack.includes(token)) {
          return false
        }
      }
    }

    return true
  })
}

export function computeCrateSummary(tracks: TrackRecord[]): CrateSummary {
  let totalDurationSec = 0
  let minBpm: number | null = null
  let maxBpm: number | null = null

  for (const track of tracks) {
    if (Number.isFinite(track.duration) && track.duration > 0) {
      totalDurationSec += track.duration
    }
    if (track.bpm !== null && Number.isFinite(track.bpm) && track.bpm > 0) {
      const rounded = Math.round(track.bpm)
      if (minBpm === null || rounded < minBpm) minBpm = rounded
      if (maxBpm === null || rounded > maxBpm) maxBpm = rounded
    }
  }

  return {
    trackCount: tracks.length,
    totalDurationSec: Math.round(totalDurationSec),
    minBpm,
    maxBpm
  }
}
