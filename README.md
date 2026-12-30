![PulseDeck](docs/banner.jpg)

# PulseDeck

A sleek, **Layered Studio Slate** desktop music player and DJ instrument for **Windows**, **macOS**, and **Linux** featuring a **4-mode adaptive workspace** (`Listen`, `Crate`, `DJ Booth`, `Party Hub`), a **Global Command Palette (`Ctrl+K`)**, automatic desktop search & link downloads, background DSP audio analysis, synced lyrics, a built-in metadata editor, automatic GitHub updates, an optional Dual-Deck Auto-Mix DJ engine, and **LAN Party Mode** for live guest song requests & voting.

![PulseDeck 2.0 Listen Workspace & Docked Lyrics Drawer](docs/screenshots/library.png)

---

## Screenshots

<table>
  <tr>
    <td><strong>Crate Prep: Camelot Wheel, Harmonic Sequencer &amp; Inline Track Inspector</strong><br/><img src="docs/screenshots/crate.png" alt="PulseDeck 2.0 Crate Prep Workspace" /></td>
    <td><strong>DJ Booth 2.0: Stacked Waveforms, SVG Rotary Knobs &amp; Auto-Mix</strong><br/><img src="docs/screenshots/dual-deck.png" alt="PulseDeck 2.0 DJ Booth" /></td>
  </tr>
  <tr>
    <td><strong>Party Hub: LAN Crowd DJ Console &amp; Live TV Monitor</strong><br/><img src="docs/screenshots/party-mode.png" alt="PulseDeck 2.0 Party Hub" /></td>
    <td><strong>Party TV Window &amp; Karaoke Lyrics</strong><br/><img src="docs/screenshots/party-tv.png" alt="PulseDeck Party TV Window" /></td>
  </tr>
  <tr>
    <td><strong>Settings 2.0: Font Sizes, Deck Colors, Downloads &amp; Auto-Updates</strong><br/><img src="docs/screenshots/settings.png" alt="PulseDeck 2.0 Settings" /></td>
    <td align="center"><strong>Party Mode: Mobile Guest Web App (No Install)</strong><br/><img src="docs/screenshots/party-guest.png" alt="PulseDeck Party Mode Guest Web App" width="240" /></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><strong>Global Command Palette (<code>Ctrl+K</code>) &amp; Online Catalog Search</strong><br/><img src="docs/screenshots/command-palette.png" alt="PulseDeck 2.0 Global Command Palette" width="760" /></td>
  </tr>
</table>

---

## Download

Download the latest installers from the [**Releases**](https://github.com/davide108/pulsedeck/releases/latest) page:

### Windows (10 / 11 x64)
- **`PulseDeck-Setup-2.1.0.exe`** — Standard Windows installer (Start Menu & Desktop shortcuts, uninstaller, and automatic in-app updates)
- **`PulseDeck-2.1.0-portable.exe`** — Portable executable (runs directly without installation)

> **Windows SmartScreen Note:** Because PulseDeck is currently unsigned, Windows may display *"Windows protected your PC"* on first launch. Click **More info** → **Run anyway** to proceed.

### macOS (Apple Silicon & Intel)
- **`PulseDeck-2.1.0-mac-arm64.dmg`** — For Apple Silicon Macs (M1 / M2 / M3 / M4)
- **`PulseDeck-2.1.0-mac-x64.dmg`** — For Intel Macs

> **macOS Gatekeeper Note:** Because builds are currently unsigned/notarized, macOS may warn that the app cannot be verified on first launch. Open **System Settings → Privacy & Security → Open Anyway**, or run `xattr -cr /Applications/PulseDeck.app` after dragging PulseDeck into Applications.

### Linux (x64 — Ubuntu, Debian, Fedora, Arch, Mint, openSUSE)
- **`PulseDeck-2.1.0-linux-amd64.deb`** (`.deb`, recommended for Ubuntu, Debian, Linux Mint, Pop!_OS) — Native package with **automatic in-app updates** (`sudo apt install ./PulseDeck-2.1.0-linux-*.deb`)
- **`PulseDeck-2.1.0-linux-x86_64.rpm`** (`.rpm`, recommended for Fedora, RHEL, Nobara, openSUSE) — Native package with **automatic in-app updates** (`sudo dnf install ./PulseDeck-2.1.0-linux-*.rpm`)
- **`PulseDeck-2.1.0-linux-x86_64.AppImage`** (`.AppImage`) — Universal runnable for all major Linux distros with **automatic in-app updates** (`chmod +x PulseDeck-2.1.0-linux-x86_64.AppImage && ./PulseDeck-2.1.0-linux-x86_64.AppImage`; on Ubuntu 24.04+, install `libfuse2t64` / `libfuse2` if needed)

---

## Features

### 4-Mode Adaptive Workspace & Global Command Palette (`Ctrl+K`)
- **`Listen` | `Crate` | `DJ Booth` | `Party Hub`:** Switch effortlessly between relaxed everyday playback, harmonic DJ prep, live dual-deck mixing, and LAN Party hosting from the adaptive title bar.
- **Global Command Palette (`Ctrl+K` / `⌘+K`):** Jump to tracks, switch workspace modes, load Deck A/B, enqueue tracks, search/download online catalog results, toggle Auto-Mix, adjust font size presets, or inspect tags from anywhere in the app.
- **Listen Workspace & Docked Right Drawer:** Click the active track in the Player Bar or toggle the right drawer (`L`) for large cover art, metadata chips, embedded synced **LRCLIB** lyrics, and the **Up Next** queue—right alongside your library without leaving what you're browsing.

### Music Library, Online Search & Direct Link Downloads
- **Normal Playback by Default:** Plays tracks sequentially one after another with **Previous**, **Play/Pause**, **Next**, **Shuffle** (`S`), and **Repeat** (`R` — Off, Repeat All, Repeat One).
- **Automatic Online Search & Spotify / YouTube Link Downloads:** Type a song or artist in the library search bar to browse local matches alongside live online catalog results, or paste a **Spotify** or **YouTube / YouTube Music** track link directly into the search bar to download permanently into your configured **Download Folder** (`Settings → Library & DSP Analyzer`, defaulting to `<Music>/PulseDeck Downloads`)—automatically watched, indexed, and DSP-analyzed (`yt-dlp`, `ffmpeg`, and `spotdl` supported).
- **Watched Folders & Wide Format Support:** Add, toggle, or rescan local music folders with live file-watcher updates across `.mp3`, `.flac`, `.wav`, `.ogg`, `.m4a`, `.aac`, and `.opus` files, with clean filename fallback parsing (`Artist - Title`) when tags are missing.
- **Instant Search & Smart Views:** Fast SQLite-backed filtering by Track, Artist, Album, Genre, BPM range, Camelot Key, and Source Folder, plus custom Playlists and Smart Views (*Liked Songs*, *Recently Added*, *Most Played*, *High Energy*).
- **Liked Songs (`H`):** Click the Heart button (`♥`) on any track row, the Player Bar, Now Playing drawer, Mini-Player, or right-click menu—or press `H` while playing—to save favorites and mix directly from them using the **`Liked`** Auto-Mix scope.
- **Wi-Fi Sync (Send to Mobile):** Click **Send to Mobile** on any custom Playlist, **Liked Songs**, Crate, or single/multi-selected tracks (via right-click menu or batch bar) to spin up a local QR + 4-digit PIN transfer server (`http://<lan-ip>:4546`) for **PulseDeck Mobile**—matching songs already on your phone, streaming missing audio files and cover artwork over Wi-Fi, and showing live transfer progress.
- **Multi-Artist Support:** Comma-separated artist tags (e.g. `Artist A, Artist B`) and multi-value audio tags are automatically split and merged case-insensitively in the **Artists** view (preserving exceptions like `Tyler, The Creator` and `Earth, Wind & Fire`), and inform Auto-Mix anti-repeat scoring and primary-artist lyrics fallback.

### Crate Prep Workspace
- **Interactive 24-Segment Camelot Wheel:** Filter your pool by Camelot key and harmonically compatible keys (`±1`, same key, relative major/minor) paired with dual-thumb BPM range controls.
- **Virtualized Harmonic Setlist Sequencer:** Curate playlists/crates with virtualized drag-and-drop reordering, live pairwise harmonic/BPM transition compatibility badges, and one-click **Launch in DJ Booth**.
- **Inline Track Inspector:** Click any track to inspect and edit Title, Artist, Album, Genre, BPM, Camelot Key, Cover Artwork, ReplayGain, and Hot Cue status right inside the Crate view.

### DJ Booth 2.0, Dual-Deck Mixing & Optional Auto-Mix
- **Stacked Parallel Dual Waveforms, Scratchable Vinyl Platters & Hardware Mixer:** View **Deck A** and **Deck B** phase-aligned waveforms stacked side-by-side at the top above spinning 33⅓ RPM **scratchable vinyl platters** (with forward/reverse Web Audio scratching and album-art center labels), a centered hardware-style mixer with **SVG Rotary EQ & Bipolar Color Filter Knobs**, stereo VU meters, channel volume faders, collapsible **Performance Pads** (**Loop 4/8/16**, **Hot Cues 1–4**, **Beatgrid Align/Nudge**), and an interactive **Crossfader** (`A` / `50/50` / `B`).
- **4 Switchable Deck Color Pairings:** Customize Deck A/B colors in **Settings → Appearance & Theme** (Warm Amber + Crisp Teal default, Cobalt Blue + Coral Red, Copper Orange + Ice Steel, and Emerald + Sunset Gold).
- **Audio Output Device Selector & Headphone Cue (PFL):** Choose your **Main Audio Output Device** and a separate **Headphone Cue (Pre-Fade Listen)** device (e.g., USB headphones) via `setSinkId` in **Settings → Audio Output & PFL**, with per-deck **PFL** toggles and an independent **Headphone Cue Volume** slider.
- **Opt-In Harmonic Auto-Mix (`D`):** Toggle **Auto-Mix** anytime to blend tracks automatically at outro cues using BPM proximity (including half/double-time), Camelot Wheel harmony, genre/energy flow, and anti-repeat scoring with **Equal-Power**, **Bass-Swap**, or **Quick Cut** transitions (**Mix Next** controls surface automatically whenever Auto-Mix is active).

### Party Hub (LAN Crowd DJ & Live TV Preview)
- **Dedicated 2-Column Host Console:** Switch to **Party Hub** for a full-screen LAN crowd DJ control room—scannable **QR code** (click to enlarge), rotating **4-digit PIN**, live connected guest count, Moderation Inbox (**Accept** / **Dismiss** / **Auto-Approve**), and an integrated live **16:9 Party TV Preview** toggleable between **Now Playing** and **Karaoke Lyrics**.
- **Zero-Install Mobile Guest Web App:** Guests scan the QR code in any mobile browser to watch live **Now Playing** progress, search your library, paste **Spotify** or **YouTube / YouTube Music** links, search an external catalog, track request status, and **upvote (`▲`)** tracks in **Up Next**.
- **Multi-Monitor Party TV Window & Karaoke Lyrics:** Pop out **Party TV** into its own movable window (auto-placed on a secondary display/TV when connected) with large cover art, live spectrum visualizer, dynamic album-art theming, top 3 **Up Next** picks, QR + PIN badge, synced **Karaoke Lyrics** (`L` + click-to-seek), and hover transport controls.
- **Per-Party Session Recap & Guardrails:** View session stats anytime (guests, requests, played count, total upvotes, top artist/track), with per-guest rate limits, PIN brute-force lockouts, duplicate cooldowns, strict `https:` URL allowlisting, `shell: false` subprocess execution, optional temp auto-cleanup, and instant **Stop Party**.

### Synced Lyrics, Metadata Editor & Studio Design System
- **Synced & Static Lyrics (`L`):** Checks local `.lrc`/`.txt` sidecars, embedded tags, and **LRCLIB**, with real-time line highlighting, smooth auto-scroll, click-any-line seeking, timing offset controls (`-0.5s` / `+0.5s`), import, and custom search.
- **Track Info & Metadata Editor (`I`):** Inspect audio container, codec, bitrate, sample rate, and channels; edit tags and cover artwork with edits preserved across rescans.
- **Layered Studio Slate Design, Accessibility & Performance:** Solid surface hierarchy (`#0A0B0F` → `#171A24`) with zero stacked blur-on-blur, WCAG AA contrast, 4 safe **Font Size** presets (`Compact`, `Default`, `Comfortable`, `Large`), decluttered 2-column sticky-nav **Settings**, virtualized Track/Album/Artist/Crate views, **Reduced Effects Mode**, and automatic **GitHub Updates** on Windows installer and Linux AppImage / `.deb` / `.rpm`.

---

## Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl + K` / `⌘ + K` | Open Global Command Palette |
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
| `L` | Toggle Listen Right Drawer / Lyrics view |
| `I` | Open Track Info & Metadata Editor |
| `F` / `Ctrl + F` / `⌘ + F` | Focus library search |
| `Ctrl + ,` / `⌘ + ,` | Open Settings |
| `Esc` | Close active modal / Command Palette |
| Media Keys | OS Play/Pause, Next, Previous, Stop |

---

## License

Released under the [MIT License](LICENSE).
