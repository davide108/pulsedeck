# PulseDeck Wi-Fi Playlist Sync Protocol (v1)

PulseDeck Desktop exposes an ephemeral local LAN HTTP server (`PlaylistSyncService`) when the user clicks **Send to Mobile** on a custom Playlist, **Liked Songs**, or one or more selected songs (via right-click menu or multi-select batch bar).

Default preferred port: **`4546`** (automatically falls back to an OS-assigned ephemeral port if `4546` is busy).

---

## 1. Discovery & Authentication

### QR Code Format
The QR code displayed on PC encodes a URL in the form:
```
http://<host-lan-ip>:<port>/sync?token=<24-hex-token>
```
When **PulseDeck Mobile** scans this QR code (or the user pastes the link), parse:
- `baseUrl = "${protocol}//${host}"` (e.g. `http://192.168.1.42:4546`)
- `token = url.searchParams.get('token')`

### Manual Entry Format
Users can also enter the displayed **Host Address** (`http://192.168.1.x:4546`) and **4-Digit PIN** manually.

### Auth Headers / Query Params
All `/api/sync/v1/*` requests require **either**:
- `X-Sync-Token: <token>` header (or `?token=<token>`), **OR**
- `X-Sync-Pin: <pin>` header (or `?pin=<pin>`).

Responses:
- `401 Unauthorized` — missing/invalid token or PIN
- `429 Too Many Requests` — locked for 60s after 10 invalid PIN attempts from the same IP

*(Opening `/sync?token=...` in a normal browser serves a read-only helper page displaying the playlist name, sync link, and 4-digit PIN.)*

---

## 2. Endpoints

### `GET /api/sync/v1/manifest`
Returns the playlist metadata and ordered track list (`PlaylistSyncManifest`):

```json
{
  "protocolVersion": 1,
  "sessionId": "uuid",
  "hostName": "DESKTOP-PC",
  "sourceType": "playlist", // "playlist" | "liked" | "tracks"
  "playlistName": "Night Drive",
  "description": null,
  "totalTracks": 24,
  "totalBytes": 195421000,
  "tracks": [
    {
      "index": 0,
      "trackId": 42,
      "filename": "01 - Track Title.mp3",
      "format": "mp3",
      "mimeType": "audio/mpeg",
      "fileSize": 8412304,
      "title": "Track Title",
      "artist": "Artist Name",
      "album": "Album Name",
      "albumArtist": "Artist Name",
      "genre": "Synthwave",
      "year": 2024,
      "trackNumber": 1,
      "duration": 214.5,
      "hasArtwork": true,
      "downloadPath": "/api/sync/v1/tracks/42/file",
      "artworkPath": "/api/sync/v1/tracks/42/artwork"
    }
  ]
}
```

### `GET /api/sync/v1/tracks/:trackId/file`
Streams the raw audio file for an allowlisted track in this session (`404` for any other track ID).
- Supports full `200 OK` downloads and HTTP `Range: bytes=<start>-<end>` (`206 Partial Content` / `416 Range Not Satisfiable`).
- Sets `Content-Type`, `Content-Length`, `Accept-Ranges: bytes`, and `Content-Disposition`.

### `GET /api/sync/v1/tracks/:trackId/artwork`
Streams the cached 640px album cover (`image/jpeg`, `image/png`, or `image/webp`) if `hasArtwork === true`; otherwise returns `404`.

### `POST /api/sync/v1/complete`
Sent by **PulseDeck Mobile** once the sync finishes so the PC modal displays a completion summary:

```json
{
  "matchedCount": 14,
  "downloadedCount": 10,
  "skippedCount": 0,
  "deviceName": "Pixel 8 Pro"
}
```
Returns `200 OK` `{ "ok": true }`.

---

## 3. Recommended Mobile Import Flow

1. Fetch `/api/sync/v1/manifest`.
2. For each track in `manifest.tracks` (in `index` order):
   - Try matching an existing `MobileTrack` on the phone by exact normalized `filename` (case-insensitive), falling back to normalized `title` + `artist` (+ duration within ±2s if available).
   - If matched, reuse that local `MobileTrack.id` (no audio transfer needed).
   - If not matched, download `baseUrl + item.downloadPath` (with `X-Sync-Token` / `X-Sync-Pin`) into a PulseDeck synced music folder on the phone (e.g., `PulseDeck Sync/<Playlist Name>/<filename>`), optionally fetch `item.artworkPath`, and insert/index the track into mobile SQLite.
3. Create (or update) the mobile playlist with `manifest.playlistName` and insert all resolved track IDs in `manifest.tracks` order (or mark them liked if `manifest.sourceType === 'liked'`, or import directly into the library / optional selection folder if `manifest.sourceType === 'tracks'`).
4. `POST /api/sync/v1/complete` with `{ matchedCount, downloadedCount, skippedCount, deviceName }`.
