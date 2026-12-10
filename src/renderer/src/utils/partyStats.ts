import type {
  PartyRecapTopArtist,
  PartyRecapTopTrack,
  PartySessionRecap,
  PartySessionState
} from '@shared/types'

export interface PartyLiveStats {
  guests: number
  requests: number
  played: number
  votes: number
}

const IGNORED_RECAP_ARTISTS = new Set([
  'unknown artist',
  'external search',
  'youtube',
  'spotify'
])

function computeRequestVotes(
  session: PartySessionState
): number {
  let total = 0
  const countedTrackIds = new Set<number>()

  for (const [trackIdKey, voteCount] of Object.entries(session.votesByTrackId)) {
    const trackId = Number(trackIdKey)
    if (Number.isFinite(trackId)) {
      countedTrackIds.add(trackId)
    }
    if (Number.isFinite(voteCount) && voteCount > 0) {
      total += voteCount
    }
  }

  for (const req of session.requests) {
    if (req.trackId !== null) {
      if (countedTrackIds.has(req.trackId)) {
        continue
      }
      countedTrackIds.add(req.trackId)
      const uniqueVoterCount = new Set(req.voteGuestIds).size
      total += Math.max(uniqueVoterCount, req.voteCount)
    } else {
      const uniqueVoterCount = new Set(req.voteGuestIds).size
      total += Math.max(uniqueVoterCount, req.voteCount)
    }
  }

  return total
}

export function computePartyLiveStats(
  session: PartySessionState | null,
  lastRecap: PartySessionRecap | null
): PartyLiveStats {
  if (session?.active) {
    const played = session.requests.filter(
      (req) => req.status === 'playing' || req.status === 'played'
    ).length

    return {
      guests: session.connectedGuests,
      requests: session.requests.length,
      played,
      votes: computeRequestVotes(session)
    }
  }

  if (lastRecap) {
    return {
      guests: lastRecap.totalGuests,
      requests: lastRecap.totalRequests,
      played: lastRecap.acceptedRequests,
      votes: lastRecap.totalVotesCast
    }
  }

  return {
    guests: 0,
    requests: 0,
    played: 0,
    votes: 0
  }
}

export function buildLiveRecapFromSession(
  session: PartySessionState,
  startedAtMs?: number | null
): PartySessionRecap {
  const endedAt = Date.now()
  const startedAt =
    typeof startedAtMs === 'number' && Number.isFinite(startedAtMs)
      ? startedAtMs
      : endedAt
  const durationSec = Math.max(0, Math.round((endedAt - startedAt) / 1000))

  const acceptedStatuses = new Set(['approved', 'queued', 'playing', 'played'])
  const acceptedRequests = session.requests.filter((r) =>
    acceptedStatuses.has(r.status)
  ).length

  const uniqueGuests = new Set<string>()
  for (const req of session.requests) {
    if (req.guestId) uniqueGuests.add(req.guestId)
    for (const voterId of req.voteGuestIds) {
      if (voterId) uniqueGuests.add(voterId)
    }
  }
  const totalGuests = Math.max(session.connectedGuests, uniqueGuests.size)

  const artistCounts = new Map<string, PartyRecapTopArtist>()
  for (const req of [...session.requests].reverse()) {
    const trimmedArtist = req.artist.trim()
    if (!trimmedArtist) continue
    const key = trimmedArtist.toLowerCase()
    const existing = artistCounts.get(key)
    if (existing) {
      existing.requestCount += 1
    } else {
      artistCounts.set(key, { artist: trimmedArtist, requestCount: 1 })
    }
  }

  const realArtistEntries: PartyRecapTopArtist[] = []
  const fallbackArtistEntries: PartyRecapTopArtist[] = []
  for (const [key, entry] of artistCounts.entries()) {
    if (IGNORED_RECAP_ARTISTS.has(key)) {
      fallbackArtistEntries.push(entry)
    } else {
      realArtistEntries.push(entry)
    }
  }
  const artistPool = realArtistEntries.length > 0 ? realArtistEntries : fallbackArtistEntries
  let topArtist: PartyRecapTopArtist | null = null
  for (const candidate of artistPool) {
    if (!topArtist || candidate.requestCount > topArtist.requestCount) {
      topArtist = { ...candidate }
    }
  }

  const trackCandidates: PartyRecapTopTrack[] = []
  const seenTrackIds = new Set<number>()

  for (const [trackIdKey, voteCount] of Object.entries(session.votesByTrackId)) {
    const trackId = Number(trackIdKey)
    if (!Number.isFinite(trackId) || voteCount <= 0) continue
    seenTrackIds.add(trackId)
    const matchedReq = session.requests.find((r) => r.trackId === trackId)
    trackCandidates.push({
      trackId,
      title: matchedReq?.title || `Track #${trackId}`,
      artist: matchedReq?.artist || 'Unknown Artist',
      votes: voteCount,
      requestedBy: session.requesterByTrackId[trackId] ?? matchedReq?.guestName ?? null
    })
  }

  for (const req of session.requests) {
    if (req.trackId !== null) {
      if (seenTrackIds.has(req.trackId)) continue
      seenTrackIds.add(req.trackId)
    }
    const votes = Math.max(new Set(req.voteGuestIds).size, req.voteCount)
    if (votes > 0) {
      trackCandidates.push({
        trackId: req.trackId,
        title: req.title || 'Unknown Track',
        artist: req.artist || 'Unknown Artist',
        votes,
        requestedBy:
          (req.trackId !== null ? session.requesterByTrackId[req.trackId] : undefined) ??
          (req.guestName || null)
      })
    }
  }

  let mostUpvotedTrack: PartyRecapTopTrack | null = null
  for (const candidate of trackCandidates) {
    if (!mostUpvotedTrack || candidate.votes > mostUpvotedTrack.votes) {
      mostUpvotedTrack = candidate
    }
  }

  return {
    sessionId: `live-${startedAt}`,
    startedAt,
    endedAt,
    durationSec,
    totalGuests,
    totalRequests: session.requests.length,
    acceptedRequests,
    downloadedRequests: session.downloadedFilesCount,
    totalVotesCast: computeRequestVotes(session),
    topArtist,
    mostUpvotedTrack
  }
}

function formatDuration(durationSec: number): string {
  const safe = Math.max(0, Math.round(Number.isFinite(durationSec) ? durationSec : 0))
  const hours = Math.floor(safe / 3600)
  const minutes = Math.floor((safe % 3600) / 60)
  const seconds = safe % 60
  if (hours > 0) {
    return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`
  }
  if (minutes > 0) {
    return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`
  }
  return `${seconds}s`
}

export function formatPartyRecapMarkdown(recap: PartySessionRecap): string {
  const lines: string[] = [
    '# PulseDeck Party Recap',
    '',
    `- **Duration:** ${formatDuration(recap.durationSec)}`,
    `- **Guests Joined:** ${recap.totalGuests}`,
    `- **Songs Requested:** ${recap.totalRequests}`,
    `- **Accepted / Played:** ${recap.acceptedRequests}`,
    `- **Votes Cast:** ${recap.totalVotesCast}`
  ]

  if (recap.downloadedRequests > 0) {
    lines.push(`- **Downloaded Tracks:** ${recap.downloadedRequests}`)
  }
  if (recap.topArtist) {
    lines.push(
      `- **Top Requested Artist:** ${recap.topArtist.artist} (${recap.topArtist.requestCount} ${
        recap.topArtist.requestCount === 1 ? 'request' : 'requests'
      })`
    )
  }
  if (recap.mostUpvotedTrack) {
    const reqBy = recap.mostUpvotedTrack.requestedBy
      ? ` · requested by @${recap.mostUpvotedTrack.requestedBy}`
      : ''
    lines.push(
      `- **Crowd Favorite:** ${recap.mostUpvotedTrack.title} — ${recap.mostUpvotedTrack.artist} (▲ ${recap.mostUpvotedTrack.votes}${reqBy})`
    )
  }

  return lines.join('\n')
}
