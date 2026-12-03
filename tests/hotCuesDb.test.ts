import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'
import { afterEach, describe, expect, it } from 'vitest'
import { createDatabase } from '../src/main/db/database'
import { createRepositories, type TrackUpsertInput } from '../src/main/db/repositories'
import { DEFAULT_AUDIO_SETTINGS, DEFAULT_HOT_CUE_COLORS, type HotCueIndex } from '../src/shared/types'

function musicPath(...segments: string[]): string {
  return path.join(path.sep, 'Music', ...segments)
}

function makeTrackInput(
  folderId: number,
  suffix: string,
  overrides: Partial<TrackUpsertInput> = {}
): TrackUpsertInput {
  return {
    folderId,
    filePath: musicPath(`${suffix}.mp3`),
    fileSize: 4_096_000,
    fileMtime: 1_700_000_000_000,
    format: 'mp3',
    title: `Title ${suffix}`,
    artist: `Artist ${suffix}`,
    album: `Album ${suffix}`,
    albumArtist: `Album Artist ${suffix}`,
    genre: 'Electronic',
    year: 2024,
    trackNumber: 1,
    duration: 240,
    artworkPath: null,
    bpm: 128,
    bpmSource: 'tag',
    musicalKey: 'Am',
    camelotKey: '8A',
    keySource: 'tag',
    ...overrides
  }
}

describe('hot cues, beatgrid offset & audio output settings persistence', () => {
  const openDbs: Database.Database[] = []
  const tempDirs: string[] = []

  function createTempDbPath(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pulsedeck-hotcues-test-'))
    tempDirs.push(dir)
    return path.join(dir, 'library.db')
  }

  function openTestDb() {
    const db = createDatabase(':memory:')
    openDbs.push(db)
    const repos = createRepositories(db)
    return { db, repos }
  }

  afterEach(() => {
    while (openDbs.length > 0) {
      const db = openDbs.pop()
      try {
        db?.close()
      } catch {
        // ignore close errors during cleanup
      }
    }
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()
      if (dir) {
        fs.rmSync(dir, { recursive: true, force: true })
      }
    }
  })

  it('migrates an existing database missing hot_cues and beatgrid_offset_sec idempotently', () => {
    const dbPath = createTempDbPath()
    const legacyDb = new Database(dbPath)
    legacyDb.exec(`
      CREATE TABLE folders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        path TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        is_active INTEGER NOT NULL DEFAULT 1,
        last_scanned_at INTEGER,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE tracks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        folder_id INTEGER NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
        file_path TEXT NOT NULL UNIQUE,
        file_size INTEGER NOT NULL,
        file_mtime INTEGER NOT NULL,
        format TEXT NOT NULL,
        title TEXT NOT NULL,
        artist TEXT NOT NULL,
        album TEXT NOT NULL,
        album_artist TEXT,
        genre TEXT,
        year INTEGER,
        track_number INTEGER,
        duration REAL NOT NULL DEFAULT 0,
        artwork_path TEXT,
        bpm REAL,
        bpm_source TEXT,
        musical_key TEXT,
        camelot_key TEXT,
        key_source TEXT,
        replaygain_db REAL,
        energy REAL,
        waveform_peaks TEXT,
        intro_cue_sec REAL,
        outro_cue_sec REAL,
        analysis_status TEXT NOT NULL DEFAULT 'pending',
        is_missing INTEGER NOT NULL DEFAULT 0,
        play_count INTEGER NOT NULL DEFAULT 0,
        last_played_at INTEGER,
        added_at INTEGER NOT NULL,
        metadata_edited_at INTEGER,
        liked_at INTEGER
      );

      INSERT INTO folders (path, name, is_active, last_scanned_at, created_at)
      VALUES ('/Music/Legacy', 'Legacy', 1, NULL, 1000);

      INSERT INTO tracks (
        folder_id, file_path, file_size, file_mtime, format,
        title, artist, album, duration, added_at
      ) VALUES (
        1, '/Music/Legacy/track1.mp3', 1024, 2000, 'mp3',
        'Legacy Track', 'Legacy Artist', 'Legacy Album', 180, 3000
      );
    `)
    legacyDb.close()

    const migratedDb = createDatabase(dbPath)
    const columns = migratedDb.prepare('PRAGMA table_info(tracks)').all() as Array<{ name: string }>
    expect(columns.some((col) => col.name === 'hot_cues')).toBe(true)
    expect(columns.some((col) => col.name === 'beatgrid_offset_sec')).toBe(true)

    const repos = createRepositories(migratedDb)
    const legacyTrack = repos.tracks.getById(1)
    expect(legacyTrack).not.toBeNull()
    expect(legacyTrack?.hotCues).toEqual([])
    expect(legacyTrack?.beatgridOffsetSec).toBeNull()

    repos.tracks.setHotCue(1, { slot: 0, timeSec: 16.5, label: 'Drop', color: DEFAULT_HOT_CUE_COLORS[0] })
    repos.tracks.setBeatgridOffset(1, 0.085)
    migratedDb.close()

    // Re-opening must be idempotent and retain migrated values
    const reopenedDb = createDatabase(dbPath)
    openDbs.push(reopenedDb)
    const reopenedRepos = createRepositories(reopenedDb)
    const afterReopen = reopenedRepos.tracks.getById(1)
    expect(afterReopen?.hotCues).toEqual([
      { slot: 0, timeSec: 16.5, label: 'Drop', color: '#ef4444' }
    ])
    expect(afterReopen?.beatgridOffsetSec).toBe(0.085)
  })

  it('upserts, overwrites, sorts, clamps bounds, and validates hot cues via setHotCue', () => {
    const { repos } = openTestDb()
    const folder = repos.folders.add(musicPath('HotCues'))
    repos.tracks.upsertBatch([makeTrackInput(folder.id, 'cue1', { duration: 200 })])
    const track = repos.tracks.getByFilePath(musicPath('cue1.mp3'))!

    expect(track.hotCues).toEqual([])
    expect(repos.tracks.setHotCue(999_999, { slot: 0, timeSec: 10 })).toBeNull()

    // Insert out of slot order; result should always be sorted ascending by slot
    repos.tracks.setHotCue(track.id, {
      slot: 3,
      timeSec: 144.25,
      label: '  Outro  ',
      color: DEFAULT_HOT_CUE_COLORS[3]
    })
    repos.tracks.setHotCue(track.id, {
      slot: 1,
      timeSec: 32,
      label: 'Build'
    })
    const afterOutOfOrder = repos.tracks.setHotCue(track.id, {
      slot: 0,
      timeSec: 0,
      color: DEFAULT_HOT_CUE_COLORS[0]
    })!

    expect(afterOutOfOrder.hotCues).toEqual([
      { slot: 0, timeSec: 0, label: null, color: '#ef4444' },
      { slot: 1, timeSec: 32, label: 'Build', color: null },
      { slot: 3, timeSec: 144.25, label: 'Outro', color: '#38bdf8' }
    ])

    // Overwrite existing slot without disturbing other slots or track metadata
    const overwritten = repos.tracks.setHotCue(track.id, {
      slot: 1,
      timeSec: 48.125,
      label: 'Main Drop',
      color: DEFAULT_HOT_CUE_COLORS[1]
    })!
    expect(overwritten.hotCues).toEqual([
      { slot: 0, timeSec: 0, label: null, color: '#ef4444' },
      { slot: 1, timeSec: 48.125, label: 'Main Drop', color: '#f59e0b' },
      { slot: 3, timeSec: 144.25, label: 'Outro', color: '#38bdf8' }
    ])
    expect(overwritten.title).toBe('Title cue1')
    expect(overwritten.bpm).toBe(128)
    expect(overwritten.metadataEditedAt).toBeNull()

    // Bounds clamping for timeSec (< 0 -> 0, > duration -> duration)
    const clampedLow = repos.tracks.setHotCue(track.id, { slot: 0, timeSec: -12.5 })!
    expect(clampedLow.hotCues.find((c) => c.slot === 0)?.timeSec).toBe(0)

    const clampedHigh = repos.tracks.setHotCue(track.id, { slot: 2, timeSec: 999 })!
    expect(clampedHigh.hotCues.find((c) => c.slot === 2)?.timeSec).toBe(200)
    expect(clampedHigh.hotCues.map((c) => c.slot)).toEqual([0, 1, 2, 3])

    // Also surfaced through tracks.query()
    const queried = repos.tracks.query()
    expect(queried).toHaveLength(1)
    expect(queried[0].hotCues).toEqual(clampedHigh.hotCues)

    // Invalid slot & non-finite timeSec rejected
    expect(() =>
      repos.tracks.setHotCue(track.id, { slot: 4 as HotCueIndex, timeSec: 10 })
    ).toThrow()
    expect(() =>
      repos.tracks.setHotCue(track.id, { slot: -1 as HotCueIndex, timeSec: 10 })
    ).toThrow()
    expect(() =>
      repos.tracks.setHotCue(track.id, { slot: 0, timeSec: Number.NaN })
    ).toThrow()
    expect(() =>
      repos.tracks.setHotCue(track.id, { slot: 0, timeSec: Number.POSITIVE_INFINITY })
    ).toThrow()
  })

  it('sanitizes malformed hot_cues JSON rows when mapping tracks', () => {
    const { db, repos } = openTestDb()
    const folder = repos.folders.add(musicPath('CorruptCues'))
    repos.tracks.upsertBatch([makeTrackInput(folder.id, 'corrupt')])
    const track = repos.tracks.getByFilePath(musicPath('corrupt.mp3'))!

    db.prepare('UPDATE tracks SET hot_cues = ? WHERE id = ?').run(
      JSON.stringify([
        { slot: 3, timeSec: 90, label: 'Valid 3' },
        { slot: 5, timeSec: 10, label: 'Bad Slot' },
        { slot: 1, timeSec: -4, label: 'Negative Time' },
        { slot: 0, timeSec: 12.5, label: 'Valid 0', color: '#ef4444' },
        { slot: 2, timeSec: null }
      ]),
      track.id
    )

    const loaded = repos.tracks.getById(track.id)!
    expect(loaded.hotCues).toEqual([
      { slot: 0, timeSec: 12.5, label: 'Valid 0', color: '#ef4444' },
      { slot: 3, timeSec: 90, label: 'Valid 3', color: null }
    ])

    db.prepare('UPDATE tracks SET hot_cues = ? WHERE id = ?').run('{not-json', track.id)
    expect(repos.tracks.getById(track.id)?.hotCues).toEqual([])
  })

  it('clears individual hot cues via clearHotCue and preserves remaining cues', () => {
    const { db, repos } = openTestDb()
    const folder = repos.folders.add(musicPath('ClearCues'))
    repos.tracks.upsertBatch([makeTrackInput(folder.id, 'clear1')])
    const track = repos.tracks.getByFilePath(musicPath('clear1.mp3'))!

    expect(repos.tracks.clearHotCue(999_999, 0)).toBeNull()

    repos.tracks.setHotCue(track.id, { slot: 0, timeSec: 10, label: 'Intro' })
    repos.tracks.setHotCue(track.id, { slot: 2, timeSec: 60, label: 'Drop' })

    const afterClear0 = repos.tracks.clearHotCue(track.id, 0)!
    expect(afterClear0.hotCues).toEqual([{ slot: 2, timeSec: 60, label: 'Drop', color: null }])

    // Clearing an already-empty slot is a safe no-op
    const afterClearEmpty = repos.tracks.clearHotCue(track.id, 1)!
    expect(afterClearEmpty.hotCues).toEqual([{ slot: 2, timeSec: 60, label: 'Drop', color: null }])

    // Clearing last cue stores NULL in DB and returns empty array
    const afterClearLast = repos.tracks.clearHotCue(track.id, 2)!
    expect(afterClearLast.hotCues).toEqual([])
    const rawRow = db.prepare('SELECT hot_cues FROM tracks WHERE id = ?').get(track.id) as {
      hot_cues: string | null
    }
    expect(rawRow.hot_cues).toBeNull()
  })

  it('sets, clears, and preserves beatgridOffsetSec and hotCues across metadata/rescan updates', () => {
    const { repos } = openTestDb()
    const folder = repos.folders.add(musicPath('Beatgrid'))
    repos.tracks.upsertBatch([
      makeTrackInput(folder.id, 'bg1', {
        fileSize: 5_000_000,
        fileMtime: 1_700_000_000_000,
        duration: 210
      })
    ])
    const track = repos.tracks.getByFilePath(musicPath('bg1.mp3'))!

    expect(track.beatgridOffsetSec).toBeNull()
    expect(repos.tracks.setBeatgridOffset(999_999, 0.25)).toBeNull()

    const positive = repos.tracks.setBeatgridOffset(track.id, 0.3125)!
    expect(positive.beatgridOffsetSec).toBe(0.3125)
    expect(positive.title).toBe('Title bg1')

    const negative = repos.tracks.setBeatgridOffset(track.id, -0.045)!
    expect(negative.beatgridOffsetSec).toBe(-0.045)

    // Exposed in tracks.query()
    expect(repos.tracks.query()[0].beatgridOffsetSec).toBe(-0.045)

    // Hot cue + beatgrid offset survive rescans and metadata edits
    repos.tracks.setHotCue(track.id, { slot: 1, timeSec: 42, label: 'Hook' })
    repos.tracks.upsertBatch([
      makeTrackInput(folder.id, 'bg1', {
        fileSize: 5_100_000,
        fileMtime: 1_700_000_500_000,
        title: 'Rescanned Title'
      })
    ])
    const afterRescan = repos.tracks.getById(track.id)!
    expect(afterRescan.title).toBe('Rescanned Title')
    expect(afterRescan.beatgridOffsetSec).toBe(-0.045)
    expect(afterRescan.hotCues).toEqual([{ slot: 1, timeSec: 42, label: 'Hook', color: null }])

    // Clearing to null and rejecting non-finite values
    expect(repos.tracks.setBeatgridOffset(track.id, null)?.beatgridOffsetSec).toBeNull()
    repos.tracks.setBeatgridOffset(track.id, 0.1)
    expect(repos.tracks.setBeatgridOffset(track.id, Number.NaN)?.beatgridOffsetSec).toBeNull()
  })

  it('persists and sanitizes audio outputDeviceId, cueOutputDeviceId, and cueVolume settings', () => {
    const { repos } = openTestDb()
    const defaults = repos.settings.getAll()
    expect(defaults.audio).toEqual(DEFAULT_AUDIO_SETTINGS)
    expect(defaults.audio.outputDeviceId).toBe('')
    expect(defaults.audio.cueOutputDeviceId).toBe('')
    expect(defaults.audio.cueVolume).toBe(0.85)

    const updated = repos.settings.set('audio', {
      ...defaults.audio,
      outputDeviceId: '  device-main-001  ',
      cueOutputDeviceId: '  device-headphones-002  ',
      cueVolume: 0.65
    })
    expect(updated.audio.outputDeviceId).toBe('device-main-001')
    expect(updated.audio.cueOutputDeviceId).toBe('device-headphones-002')
    expect(updated.audio.cueVolume).toBe(0.65)

    // Verify sanitization bounds: 256-char trim and cueVolume clamped to 0..1
    const longId = `  ${'x'.repeat(400)}  `
    const clampedHigh = repos.settings.set('audio', {
      ...updated.audio,
      outputDeviceId: longId,
      cueOutputDeviceId: longId,
      cueVolume: 2.5
    })
    expect(clampedHigh.audio.outputDeviceId).toHaveLength(256)
    expect(clampedHigh.audio.cueOutputDeviceId).toHaveLength(256)
    expect(clampedHigh.audio.cueVolume).toBe(1)

    const clampedLow = repos.settings.set('audio', {
      ...updated.audio,
      cueVolume: -0.4
    })
    expect(clampedLow.audio.cueVolume).toBe(0)

    // Corrupted raw values fall back to defaults cleanly
    repos.settings.setRaw('audio', {
      outputDeviceId: 12345,
      cueOutputDeviceId: null,
      cueVolume: 'loud'
    })
    const recovered = repos.settings.getAll()
    expect(recovered.audio.outputDeviceId).toBe('')
    expect(recovered.audio.cueOutputDeviceId).toBe('')
    expect(recovered.audio.cueVolume).toBe(DEFAULT_AUDIO_SETTINGS.cueVolume)
  })
})
