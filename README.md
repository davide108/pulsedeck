![PulseDeck](docs/banner.jpg)

# PulseDeck

A sleek, dark-first desktop music player for **Windows**, **macOS**, and **Linux** with local library indexing, background DSP audio analysis, synced lyrics, a built-in metadata editor, automatic GitHub updates, an optional Dual-Deck Auto-Mix DJ engine, and **LAN Party Mode** for live guest song requests & voting.

![PulseDeck Music Library](docs/screenshots/library.png)

---

## Screenshots

<table>
  <tr>
    <td><strong>DJ Booth: Dual-Deck Controls, Drag &amp; Drop &amp; Library Browser</strong><br/><img src="docs/screenshots/dual-deck.png" alt="PulseDeck DJ Booth" /></td>
    <td><strong>Party Mode: Host QR, PIN, Tool Status &amp; Request Inbox</strong><br/><img src="docs/screenshots/party-mode.png" alt="PulseDeck Party Mode Host" /></td>
  </tr>
  <tr>
    <td><strong>Synced Lyrics &amp; Now Playing</strong><br/><img src="docs/screenshots/lyrics.png" alt="PulseDeck Synced Lyrics" /></td>
    <td><strong>Party TV Window &amp; Karaoke Lyrics</strong><br/><img src="docs/screenshots/party-tv.png" alt="PulseDeck Party TV Window" /></td>
  </tr>
  <tr>
    <td><strong>Settings &amp; Automatic GitHub Updates</strong><br/><img src="docs/screenshots/settings.png" alt="PulseDeck Settings and Software Updates" /></td>
    <td align="center"><strong>Party Mode: Mobile Guest Web App (No Install)</strong><br/><img src="docs/screenshots/party-guest.png" alt="PulseDeck Party Mode Guest Web App" width="240" /></td>
  </tr>
</table>

---

## Download

Download the latest installers from the [**Releases**](https://github.com/davide108/pulsedeck/releases/latest) page:

### Windows (10 / 11 x64)
- **`PulseDeck-Setup-1.8.0.exe`** — Standard Windows installer (Start Menu & Desktop shortcuts, uninstaller, and automatic in-app updates)
- **`PulseDeck-1.8.0-portable.exe`** — Portable executable (runs directly without installation)

> **Windows SmartScreen Note:** Because PulseDeck is currently unsigned, Windows may display *"Windows protected your PC"* on first launch. Click **More info** → **Run anyway** to proceed.

### macOS (Apple Silicon & Intel)
- **`PulseDeck-1.8.0-mac-arm64.dmg`** — For Apple Silicon Macs (M1 / M2 / M3 / M4)
- **`PulseDeck-1.8.0-mac-x64.dmg`** — For Intel Macs

> **macOS Gatekeeper Note:** Because builds are currently unsigned/notarized, macOS may warn that the app cannot be verified on first launch. Open **System Settings → Privacy & Security → Open Anyway**, or run `xattr -cr /Applications/PulseDeck.app` after dragging PulseDeck into Applications.

### Linux (x64 — Ubuntu, Debian, Fedora, Arch, Mint, openSUSE)
- **`PulseDeck-1.8.0-linux-x86_64.AppImage`** (`.AppImage`) — Universal runnable for all major Linux distros with **automatic in-app updates** (`chmod +x PulseDeck-1.8.0-linux-x86_64.AppImage && ./PulseDeck-1.8.0-linux-x86_64.AppImage`; on Ubuntu 24.04+, install `libfuse2t64` / `libfuse2` if needed)
- **`PulseDeck-1.8.0-linux-amd64.deb`** (`.deb`) — Ubuntu, Debian, Linux Mint, Pop!_OS with **automatic in-app updates** (`sudo apt install ./PulseDeck-1.8.0-linux-*.deb`)
- **`PulseDeck-1.8.0-linux-x86_64.rpm`** (`.rpm`) — Fedora, RHEL, Nobara, openSUSE with **automatic in-app updates** (`sudo dnf install ./PulseDeck-1.8.0-linux-*.rpm`)

---

## Features

### Music Library & Playback
- **Normal Playback by Default:** Plays tracks sequentially one after another with **Previous**, **Play/Pause**, **Next**, **Shuffle** (`S`), and **Repeat** (`R` — Off, Repeat All, Repeat One).
- **Watched Folders & File Watching:** Add, toggle, or rescan local music folders with automatic live updates when files are added, modified, or removed.
- **Wide Format Support:** Supports `.mp3`, `.flac`, `.wav`, `.ogg`, `.m4a`, `.aac`, and `.opus` with clean filename fallback parsing (`Artist - Title`) when tags are missing.
- **Instant Search & Smart Views:** Fast SQLite-backed filtering by Track, Artist, Album, Genre, BPM range, Camelot Key, and Source Folder, plus custom Playlists and Smart Views (*Liked Songs*, *Recently Added*, *Most Played*, *High Energy*).
- **Liked Songs (`H`):** Click the Heart button (`♥`) on any track row, the Player Bar, Now Playing overlay, Mini-Player, or right-click menu—or press `H` while playing—to save favorites to the dedicated **Liked Songs** tab and mix directly from them using the **`Liked`** Auto-Mix source scope.
- **Wi-Fi Playlist Sync (Send to Mobile):** Click **Send to Mobile** on any custom Playlist or **Liked Songs** to spin up a local QR + 4-digit PIN transfer server (`http://<lan-ip>:4546`) for **PulseDeck Mobile**—matching songs already on your phone, streaming missing audio files and cover artwork over Wi-Fi, and showing live transfer progress.
- **Multi-Artist Support:** Comma-separated artist tags (e.g. `Artist A, Artist B`) and multi-value audio tags are automatically split and merged case-insensitively in the **Artists** view (while preserving exceptions like `Tyler, The Creator` and `Earth, Wind & Fire`), and also inform Auto-Mix anti-repeat scoring and primary-artist lyrics fallback.

### DJ Booth, Dual-Deck Mixing & Optional Auto-Mix
- **Sidepanel DJ Booth:** Open **DJ Booth** directly from the left sidebar to access independent **Deck A** and **Deck B**, drag and drop tracks straight onto either deck (or click **`A` / `B`**), and browse either your **Up Next (Auto-Mix)** queue, your **Whole Library**, or the live **Party** tab.
- **Full Per-Deck DJ Controls:** Independent **Play/Pause**, **Cue / Set Cue**, **BPM Sync**, **4 / 8 / 16 Beat Loops**, **Tempo ±12%** fader with pitch nudge & reset, **3-Band EQ** with per-band **Kill** switches, bipolar **LPF/HPF Color Filter**, **Channel Volume**, interactive dual waveforms, an interactive **Crossfader** (`A` / `50/50` / `B`), and 4 switchable **Deck Color Pairings** in **Settings → Appearance & Interface** (Warm Amber + Crisp Teal default, Cobalt Blue + Coral Red, Copper Orange + Ice Steel, and Emerald + Sunset Gold).
- **Hot Cues (1–4) & Saved Beatgrids:** Up to 4 color-coded Hot Cues per track persisted in SQLite (`1`–`4` to set/jump, `Shift + 1`–`4` or right-click to clear) plus interactive beatgrid phase nudging & markers on deck waveforms.
- **Audio Output Device Selector & Headphone Cue (PFL):** Choose your **Main Audio Output Device** and a separate **Headphone Cue (Pre-Fade Listen)** device (e.g., USB headphones) via `setSinkId` in **Settings → Audio Output & DSP**, with per-deck **PFL** toggle buttons and an independent **Headphone Cue Volume** slider.
- **Opt-In Harmonic Auto-Mix (`D`):** Toggle **Auto-Mix** anytime to blend tracks automatically at outro cues using BPM proximity (including half/double-time), Camelot Wheel harmony, genre/energy flow, and anti-repeat scoring with **Equal-Power**, **Bass-Swap**, or **Quick Cut** transitions.
- **Transparent Queue & Real-Time Adaptation:** Lock, reorder, remove, reroll, or enqueue picks from your library. Manually selecting or skipping a track smoothly crossfades and re-anchors the Auto-Mix queue in the new direction.

### Party Mode (LAN Crowd DJ)
- **Zero-Install Mobile Web App:** Start **Party Mode** from the DJ Booth's **Party** tab to spin up a local LAN server with a scannable **QR code** (click to enlarge) and a fresh rotating **4-digit PIN** per session.
- **Guest Search, Requests & Upvotes (`▲`):** Guests join in any mobile browser to see **Now Playing** live progress, search your local library, paste **Spotify** or **YouTube / YouTube Music** track links, search an external catalog, track request status, and **upvote** tracks in **Up Next** so popular picks rise to the top.
- **Host Moderation & Auto-Approve:** Review incoming requests in the **Pending** inbox (**Accept** / **Dismiss**) or toggle **Auto-Approve** to lock requests straight into **Up Next** (even when Auto-Mix is off).
- **Multi-Monitor Party TV Window & Karaoke Lyrics:** Open **Party TV** in its own dedicated, movable window (auto-placed on a secondary display/TV when connected) displaying big album art, live spectrum visualizer, dynamic album-art theming, top 3 upvoted **Up Next** tracks, scannable QR code + PIN, synced **Karaoke Lyrics** (`L` + click-to-seek), and hover transport controls—while keeping Deck A/B and the host request inbox visible in the main window.
- **Per-Party Session Recap:** Stopping Party Mode displays a session summary card (duration, total guests, requests played, total upvotes, top requested artist, and most-upvoted track) that can also be reopened anytime.
- **Optional Missing-Song Downloads (`spotdl` → `yt-dlp`):** When enabled and external CLI tools (`yt-dlp`, `ffmpeg`, `spotdl`) are installed on the host, PulseDeck automatically downloads, indexes, and analyzes requested missing tracks into a temporary `Party Downloads` folder—with optional **Auto-Clean** when Party Mode stops.
- **Built-In Guardrails:** Per-guest rate limits, PIN brute-force lockouts, duplicate-track cooldowns, strict `https:` URL allowlisting, `shell: false` subprocess execution, and instant one-click **Stop Party**.

### Synced & Static Lyrics (`L`)
- **Automatic Lookup (Synced First):** Automatically checks local `.lrc`/`.txt` sidecars, embedded tags, and **LRCLIB**, prioritizing time-synced LRC lyrics over static text.
- **Interactive Synced View:** Real-time line highlighting, smooth auto-scroll, click-any-line seeking, and persisted timing offset controls (`-0.5s` / `+0.5s`).
- **Import & Custom Search:** Import `.lrc` / `.txt` files, paste or edit lyrics directly, or run a custom title/artist search.

### Track Info & Metadata Editor (`I`)
- Right-click any track (or click the Info icon / press `I`) to inspect container, codec, bitrate, sample rate, channels, and file details.
- Edit **Title**, **Artist** (separate multiple artists with commas to preview and group them individually), **Album**, **Album Artist**, **Genre**, **Year**, **Track #**, **BPM**, **Musical/Camelot Key**, and **Cover Artwork**—all edits are preserved across folder rescans.

### Background Audio Analysis, Visuals & Automatic Updates
- **Non-Blocking DSP Analyzer:** Automatically computes BPM, Camelot key (`1A–12B`), ReplayGain loudness normalization, Energy score, 200-bar clickable waveforms, and intro/outro silence cues.
- **Dynamic Glassmorphic UI:** Accent colors adapt to the active track's album art (or pick your own preset in Settings), paired with a 60fps frequency spectrum visualizer and an always-on-top **Mini-Player** mode.
- **Low-End PC & Large-Library Performance:** Virtualized Track, Album, and Artist views, code-split lazy views, on-demand waveform peak loading, deduplicated 640px artwork caching, idle DSP worker cleanup, and a **Performance / Reduced Effects Mode** toggle in **Settings → Appearance & Interface** (replaces glass blur with solid surfaces, disables ambient glows, and caps visualizer FPS).
- **Automatic GitHub Updates:** Open **Settings → Software Updates** (or let PulseDeck check quietly on startup) to check GitHub Releases for new versions, download with live progress, and restart to install automatically on **Windows installer** and **Linux AppImage / `.deb` / `.rpm`** builds (or jump straight to the matching direct download link for macOS and Windows portable).

---

## Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `Space` | Play / Pause |
| `S` | Toggle Shuffle |
| `R` | Cycle Repeat (`Off` / `Repeat All` / `Repeat One`) |
| `D` | Toggle Auto-Mix |
| `H` | Like / Unlike active track |
| `M` | Mute / Unmute |
| `←` / `→` | Seek backward / forward (`Shift` for 3x) |
| `↑` / `↓` | Volume up / down (`±5%`) |
| `1` – `4` | Set or jump to Hot Cue 1–4 on active deck |
| `Shift + 1` – `4` | Clear Hot Cue 1–4 on active deck |
| `L` | Toggle Lyrics view |
| `I` | Open Track Info & Metadata Editor |
| `F` / `Ctrl + F` / `⌘ + F` | Focus library search |
| `Ctrl + ,` / `⌘ + ,` | Open Settings |
| `Esc` | Close active modal / Now Playing overlay |
| Media Keys | OS Play/Pause, Next, Previous, Stop |

---

## License

Released under the [MIT License](LICENSE).
