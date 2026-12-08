/**
 * Renders the self-contained mobile Guest Web App HTML served by PartyService on GET /.
 * Uses strict DOM construction (`createElement` + `textContent`) with zero `innerHTML`
 * on untrusted data and works under a strict Content-Security-Policy.
 */
export function renderGuestWebAppHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="theme-color" content="#0A0B0F" />
  <title>PulseDeck Party</title>
  <style>
    :root {
      color-scheme: dark;
      --bg: #0A0B0F;
      --surface: #12151E;
      --surface-raised: #181C28;
      --border: rgba(255, 255, 255, 0.09);
      --border-strong: rgba(255, 255, 255, 0.16);
      --text: #F8FAFC;
      --text-secondary: #CBD5E1;
      --muted: #94A3B8;
      --amber: #F59E0B;
      --amber-light: #FBBF24;
      --amber-soft: rgba(245, 158, 11, 0.14);
      --teal: #14B8A6;
      --teal-light: #5EEAD4;
      --teal-soft: rgba(20, 184, 166, 0.16);
      --emerald: #10B981;
      --rose: #FB7185;
    }

    * {
      box-sizing: border-box;
      -webkit-tap-highlight-color: transparent;
    }

    html, body {
      margin: 0;
      padding: 0;
      min-height: 100%;
      background: var(--bg);
      color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
      -webkit-font-smoothing: antialiased;
    }

    button:focus-visible,
    input:focus-visible,
    [tabindex]:focus-visible {
      outline: 2px solid var(--amber);
      outline-offset: 2px;
    }

    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after {
        animation-duration: 0.01ms !important;
        animation-iteration-count: 1 !important;
        transition-duration: 0.01ms !important;
        scroll-behavior: auto !important;
      }
    }

    .app-shell {
      max-width: 460px;
      margin: 0 auto;
      min-height: 100dvh;
      display: flex;
      flex-direction: column;
      background: var(--bg);
    }

    .header {
      position: sticky;
      top: 0;
      z-index: 20;
      padding: 12px 16px;
      background: rgba(10, 11, 15, 0.92);
      backdrop-filter: blur(12px);
      -webkit-backdrop-filter: blur(12px);
      border-bottom: 1px solid var(--border);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }

    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
    }

    .logo-badge {
      width: 34px;
      height: 34px;
      border-radius: 10px;
      background: var(--surface-raised);
      border: 1px solid rgba(245, 158, 11, 0.45);
      display: flex;
      align-items: center;
      justify-content: center;
      font-weight: 800;
      font-size: 12px;
      letter-spacing: 0.03em;
      color: var(--amber-light);
      flex-shrink: 0;
    }

    .brand-text {
      min-width: 0;
    }

    .brand-title {
      font-size: 14px;
      font-weight: 700;
      color: #FFFFFF;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .brand-sub {
      font-size: 12px;
      color: var(--muted);
      display: flex;
      align-items: center;
      gap: 6px;
      white-space: nowrap;
    }

    .live-dot {
      width: 7px;
      height: 7px;
      border-radius: 999px;
      background: var(--teal);
      display: inline-block;
    }

    .live-dot.offline {
      background: var(--rose);
    }

    .nick-pill {
      flex-shrink: 0;
      min-height: 36px;
      border: 1px solid var(--border-strong);
      background: var(--surface);
      color: var(--text-secondary);
      border-radius: 999px;
      padding: 6px 12px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 3px;
      max-width: 150px;
    }

    .nick-pill span.nick-val {
      color: var(--amber-light);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .content {
      flex: 1;
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 16px;
      padding-bottom: 72px;
    }

    .hidden {
      display: none !important;
    }

    /* Gate & Modal Cards */
    .gate-card {
      border-radius: 16px;
      border: 1px solid var(--border-strong);
      background: var(--surface);
      padding: 20px 18px;
      display: flex;
      flex-direction: column;
      gap: 14px;
      box-shadow: 0 18px 40px rgba(0, 0, 0, 0.45);
    }

    .gate-title {
      font-size: 18px;
      font-weight: 700;
      margin: 0;
      color: #FFFFFF;
    }

    .gate-desc {
      font-size: 13px;
      line-height: 1.5;
      color: var(--muted);
      margin: 0;
    }

    .field-group {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .field-label {
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--muted);
    }

    .text-input {
      width: 100%;
      border-radius: 12px;
      border: 1px solid var(--border-strong);
      background: var(--bg);
      color: #FFFFFF;
      font-size: 16px;
      padding: 11px 13px;
      min-height: 44px;
    }

    .text-input:focus {
      border-color: var(--amber);
      background: #0F121A;
    }

    .primary-btn {
      border: none;
      border-radius: 12px;
      background: var(--amber);
      color: #0A0B0F;
      font-size: 14px;
      font-weight: 700;
      min-height: 44px;
      padding: 11px 16px;
      cursor: pointer;
    }

    .primary-btn:disabled {
      opacity: 0.55;
      cursor: not-allowed;
    }

    .secondary-btn {
      border: 1px solid var(--border-strong);
      border-radius: 10px;
      background: var(--surface);
      color: var(--text-secondary);
      font-size: 13px;
      font-weight: 600;
      min-height: 44px;
      padding: 9px 14px;
      cursor: pointer;
    }

    .error-banner {
      border-radius: 10px;
      border: 1px solid rgba(251, 113, 133, 0.4);
      background: rgba(251, 113, 133, 0.14);
      color: #FECDD3;
      padding: 9px 12px;
      font-size: 12.5px;
    }

    /* Now Playing Card */
    .now-playing {
      border-radius: 16px;
      border: 1px solid var(--border);
      background: var(--surface);
      padding: 14px;
      display: flex;
      flex-direction: column;
      gap: 11px;
    }

    .np-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-size: 11px;
      font-weight: 700;
      color: var(--amber-light);
    }

    .np-badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      letter-spacing: 0.06em;
    }

    .np-pulse {
      width: 7px;
      height: 7px;
      border-radius: 999px;
      background: var(--amber);
    }

    .np-meta-pills {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      color: var(--text-secondary);
      font-weight: 600;
    }

    .np-body {
      display: flex;
      align-items: center;
      gap: 12px;
    }

    .art-box {
      width: 58px;
      height: 58px;
      border-radius: 12px;
      background: var(--surface-raised);
      border: 1px solid rgba(245, 158, 11, 0.25);
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--amber-light);
      font-size: 20px;
      font-weight: 700;
      flex-shrink: 0;
      overflow: hidden;
    }

    .art-box img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }

    .np-info {
      flex: 1;
      min-width: 0;
    }

    .np-title {
      font-size: 15px;
      font-weight: 700;
      color: #FFFFFF;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .np-artist {
      font-size: 13px;
      color: var(--text-secondary);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      margin-top: 2px;
    }

    .progress-track {
      margin-top: 9px;
      height: 5px;
      width: 100%;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.12);
      overflow: hidden;
    }

    .progress-fill {
      height: 100%;
      width: 0%;
      border-radius: 999px;
      background: linear-gradient(90deg, var(--amber), var(--teal));
      transition: width 0.35s linear;
    }

    .progress-times {
      margin-top: 5px;
      display: flex;
      justify-content: space-between;
      font-size: 11px;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      color: var(--muted);
    }

    /* Search Section */
    .search-section {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .search-wrap {
      position: relative;
      display: flex;
      align-items: center;
    }

    .search-input {
      width: 100%;
      border-radius: 12px;
      border: 1px solid var(--border-strong);
      background: var(--surface);
      color: #FFFFFF;
      font-size: 16px;
      min-height: 46px;
      padding: 11px 14px;
      text-overflow: ellipsis;
    }

    .search-input.has-value {
      padding-right: 68px;
    }

    .search-input::placeholder {
      color: var(--muted);
      text-overflow: ellipsis;
    }

    .search-input:focus {
      border-color: var(--amber);
    }

    .clear-btn {
      position: absolute;
      right: 8px;
      border: 1px solid var(--border-strong);
      border-radius: 8px;
      background: var(--surface-raised);
      color: var(--text-secondary);
      font-size: 12px;
      font-weight: 600;
      min-height: 32px;
      padding: 5px 10px;
      cursor: pointer;
    }

    .results-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .result-card {
      border-radius: 12px;
      border: 1px solid var(--border);
      background: var(--surface);
      padding: 10px 12px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }

    .result-card.spotify {
      border-color: rgba(16, 185, 129, 0.35);
      background: rgba(16, 185, 129, 0.08);
    }

    .result-card.youtube {
      border-color: rgba(251, 113, 133, 0.35);
      background: rgba(244, 63, 94, 0.08);
    }

    .result-card.external {
      border-color: rgba(245, 158, 11, 0.32);
      background: rgba(245, 158, 11, 0.08);
    }

    .result-left {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
      flex: 1;
    }

    .thumb-sm {
      width: 40px;
      height: 40px;
      border-radius: 9px;
      background: var(--surface-raised);
      flex-shrink: 0;
      overflow: hidden;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 14px;
      color: var(--muted);
    }

    .thumb-sm img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }

    .item-meta {
      min-width: 0;
      flex: 1;
    }

    .item-title {
      font-size: 13.5px;
      font-weight: 700;
      color: #FFFFFF;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .item-sub {
      font-size: 12px;
      color: var(--muted);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      margin-top: 2px;
    }

    .req-btn {
      flex-shrink: 0;
      border: 1px solid rgba(245, 158, 11, 0.45);
      border-radius: 10px;
      background: var(--amber);
      color: #0A0B0F;
      font-size: 12.5px;
      font-weight: 700;
      min-height: 40px;
      padding: 8px 13px;
      cursor: pointer;
    }

    .req-btn.spotify {
      border-color: rgba(16, 185, 129, 0.5);
      background: #10B981;
      color: #022C22;
    }

    .req-btn.youtube {
      border-color: rgba(244, 63, 94, 0.5);
      background: #F43F5E;
      color: #FFFFFF;
    }

    .req-btn.amber {
      border-color: rgba(245, 158, 11, 0.5);
      background: var(--amber-light);
      color: #0A0B0F;
    }

    .req-btn.upvote {
      border-color: rgba(20, 184, 166, 0.5);
      background: var(--teal-soft);
      color: var(--teal-light);
    }

    /* Tabs */
    .tabs {
      display: flex;
      padding: 4px;
      border-radius: 12px;
      background: var(--surface);
      border: 1px solid var(--border);
      gap: 4px;
    }

    .tab-btn {
      flex: 1;
      border: 1px solid transparent;
      border-radius: 9px;
      min-height: 40px;
      padding: 8px 10px;
      font-size: 12.5px;
      font-weight: 700;
      color: var(--muted);
      background: transparent;
      cursor: pointer;
    }

    .tab-btn.active {
      background: var(--surface-raised);
      border-color: rgba(245, 158, 11, 0.35);
      color: #FFFFFF;
    }

    /* Flattened Mobile Queue & Requests List */
    .list-stack {
      display: flex;
      flex-direction: column;
    }

    .queue-item {
      padding: 12px 2px;
      border-bottom: 1px solid var(--border);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }

    .queue-item:last-child {
      border-bottom: none;
    }

    .queue-title-row {
      display: flex;
      align-items: center;
      gap: 7px;
      min-width: 0;
    }

    .queue-rank {
      font-size: 12px;
      font-weight: 700;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      color: var(--muted);
      flex-shrink: 0;
    }

    .queue-rank.top-rank {
      color: var(--amber-light);
    }

    .by-text {
      color: var(--muted);
      font-weight: 500;
    }

    .vote-btn {
      flex-shrink: 0;
      min-width: 48px;
      min-height: 44px;
      border-radius: 11px;
      border: 1px solid var(--border-strong);
      background: var(--surface);
      color: var(--text-secondary);
      padding: 8px 12px;
      font-size: 13px;
      font-weight: 700;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      cursor: pointer;
      transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
    }

    .vote-btn.voted {
      border-color: var(--teal);
      background: var(--teal-soft);
      color: var(--teal-light);
    }

    .status-pill {
      flex-shrink: 0;
      border-radius: 999px;
      padding: 3px 9px;
      font-size: 11px;
      font-weight: 700;
      text-transform: capitalize;
      background: var(--surface-raised);
      color: var(--text-secondary);
    }

    .status-pill.queued, .status-pill.playing, .status-pill.approved {
      background: rgba(16, 185, 129, 0.18);
      color: #6EE7B7;
    }

    .status-pill.downloading, .status-pill.pending {
      background: var(--teal-soft);
      color: var(--teal-light);
    }

    .status-pill.bookmarked {
      background: var(--amber-soft);
      color: #FDE68A;
    }

    .status-pill.failed, .status-pill.dismissed {
      background: rgba(251, 113, 133, 0.18);
      color: #FDA4AF;
    }

    .empty-state {
      border-radius: 14px;
      border: 1px dashed var(--border-strong);
      padding: 22px 14px;
      text-align: center;
      font-size: 13px;
      color: var(--muted);
    }

    .toast {
      position: fixed;
      left: 50%;
      bottom: 16px;
      transform: translateX(-50%);
      width: min(420px, calc(100vw - 32px));
      z-index: 50;
      border-radius: 12px;
      border: 1px solid rgba(20, 184, 166, 0.45);
      background: rgba(18, 21, 30, 0.96);
      color: #CCFBF1;
      padding: 11px 14px;
      font-size: 13px;
      font-weight: 600;
      text-align: center;
      box-shadow: 0 12px 28px rgba(0, 0, 0, 0.55);
    }

    .toast.error {
      border-color: rgba(251, 113, 133, 0.45);
      color: #FECDD3;
    }

    .modal-backdrop {
      position: fixed;
      inset: 0;
      z-index: 40;
      background: rgba(0, 0, 0, 0.74);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
    }

    .modal-card {
      width: 100%;
      max-width: 360px;
      border-radius: 16px;
      border: 1px solid var(--border-strong);
      background: var(--surface);
      padding: 18px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .modal-actions {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
    }
  </style>
</head>
<body>
  <div class="app-shell">
    <header class="header">
      <div class="brand">
        <div class="logo-badge">PD</div>
        <div class="brand-text">
          <div class="brand-title">PulseDeck Party</div>
          <div class="brand-sub">
            <span id="liveDot" class="live-dot"></span>
            <span id="roomMeta">Connecting...</span>
          </div>
        </div>
      </div>
      <button id="nicknameBtn" type="button" class="nick-pill">
        <span>@</span><span id="nicknameLabel" class="nick-val">Guest</span>
      </button>
    </header>

    <main class="content">
      <!-- PIN / Join Gate -->
      <section id="pinGate" class="gate-card hidden">
        <h1 class="gate-title">Join the Party</h1>
        <p id="gateDesc" class="gate-desc">Enter your name and the 4-digit room PIN shown on the DJ screen.</p>
        <div class="field-group">
          <label for="joinNickInput" class="field-label">Your Name</label>
          <input id="joinNickInput" type="text" maxlength="24" placeholder="e.g. Alex" class="text-input" autocomplete="nickname" />
        </div>
        <div id="joinPinGroup" class="field-group">
          <label for="joinPinInput" class="field-label">Party PIN</label>
          <input id="joinPinInput" type="tel" inputmode="numeric" maxlength="6" placeholder="4-digit PIN" class="text-input" autocomplete="one-time-code" />
        </div>
        <div id="joinError" class="error-banner hidden"></div>
        <button id="joinSubmitBtn" type="button" class="primary-btn">Enter Party Room</button>
      </section>

      <!-- Main Party View -->
      <div id="partyMain" class="hidden" style="display:flex;flex-direction:column;gap:16px;">
        <!-- Now Playing -->
        <section class="now-playing">
          <div class="np-top">
            <span class="np-badge"><span class="np-pulse"></span> NOW PLAYING</span>
            <span id="npMetaPills" class="np-meta-pills"></span>
          </div>
          <div class="np-body">
            <div id="npArtBox" class="art-box">♫</div>
            <div class="np-info">
              <div id="npTitle" class="np-title">Waiting for DJ...</div>
              <div id="npArtist" class="np-artist">No track playing right now</div>
              <div class="progress-track">
                <div id="npProgressFill" class="progress-fill"></div>
              </div>
              <div class="progress-times">
                <span id="npElapsed">0:00</span>
                <span id="npDuration">0:00</span>
              </div>
            </div>
          </div>
        </section>

        <!-- Search or Paste Link -->
        <section class="search-section">
          <label for="guestSearch" class="field-label">Request a Song or Paste Link</label>
          <div class="search-wrap">
            <input
              id="guestSearch"
              type="text"
              maxlength="256"
              placeholder="Search songs or paste Spotify / YT link"
              class="search-input"
            />
            <button id="clearSearchBtn" type="button" class="clear-btn hidden">Clear</button>
          </div>
          <div id="searchResults" class="results-list hidden"></div>
        </section>

        <!-- Queue / Requests Tabs -->
        <div class="tabs">
          <button id="tabQueue" type="button" class="tab-btn active">Up Next (<span id="queueCount">0</span>)</button>
          <button id="tabRequests" type="button" class="tab-btn">My Requests (<span id="reqCount">0</span>)</button>
        </div>

        <div id="queueList" class="list-stack"></div>
        <div id="requestsList" class="list-stack hidden"></div>
      </div>
    </main>
  </div>

  <!-- Nickname Edit Modal -->
  <div id="nickModal" class="modal-backdrop hidden">
    <div class="modal-card">
      <div class="gate-title" style="font-size:15px;">Change Display Name</div>
      <input id="modalNickInput" type="text" maxlength="24" placeholder="Your name" class="text-input" />
      <div class="modal-actions">
        <button id="modalNickCancel" type="button" class="secondary-btn">Cancel</button>
        <button id="modalNickSave" type="button" class="primary-btn" style="padding:8px 16px;font-size:13px;">Save</button>
      </div>
    </div>
  </div>

  <div id="toastBanner" class="toast hidden"></div>

  <script>
    (function () {
      var TOKEN_KEY = 'pulsedeck_party_token';
      var NICK_KEY = 'pulsedeck_party_nickname';

      var token = localStorage.getItem(TOKEN_KEY) || '';
      var nickname = localStorage.getItem(NICK_KEY) || '';
      var partyState = null;
      var activeTab = 'queue';
      var searchTimer = null;
      var eventSource = null;
      var toastTimer = null;
      var lastSearchSeq = 0;

      var liveDot = document.getElementById('liveDot');
      var roomMeta = document.getElementById('roomMeta');
      var nicknameBtn = document.getElementById('nicknameBtn');
      var nicknameLabel = document.getElementById('nicknameLabel');

      var pinGate = document.getElementById('pinGate');
      var gateDesc = document.getElementById('gateDesc');
      var joinNickInput = document.getElementById('joinNickInput');
      var joinPinGroup = document.getElementById('joinPinGroup');
      var joinPinInput = document.getElementById('joinPinInput');
      var joinError = document.getElementById('joinError');
      var joinSubmitBtn = document.getElementById('joinSubmitBtn');

      var partyMain = document.getElementById('partyMain');
      var npMetaPills = document.getElementById('npMetaPills');
      var npArtBox = document.getElementById('npArtBox');
      var npTitle = document.getElementById('npTitle');
      var npArtist = document.getElementById('npArtist');
      var npProgressFill = document.getElementById('npProgressFill');
      var npElapsed = document.getElementById('npElapsed');
      var npDuration = document.getElementById('npDuration');

      var guestSearch = document.getElementById('guestSearch');
      var clearSearchBtn = document.getElementById('clearSearchBtn');
      var searchResults = document.getElementById('searchResults');

      var tabQueue = document.getElementById('tabQueue');
      var tabRequests = document.getElementById('tabRequests');
      var queueCount = document.getElementById('queueCount');
      var reqCount = document.getElementById('reqCount');
      var queueList = document.getElementById('queueList');
      var requestsList = document.getElementById('requestsList');

      var nickModal = document.getElementById('nickModal');
      var modalNickInput = document.getElementById('modalNickInput');
      var modalNickCancel = document.getElementById('modalNickCancel');
      var modalNickSave = document.getElementById('modalNickSave');
      var toastBanner = document.getElementById('toastBanner');

      if (nickname) {
        nicknameLabel.textContent = nickname;
        joinNickInput.value = nickname;
      }

      function clearChildren(el) {
        while (el.firstChild) {
          el.removeChild(el.firstChild);
        }
      }

      function formatTime(sec) {
        if (typeof sec !== 'number' || !isFinite(sec) || sec < 0) return '0:00';
        var total = Math.floor(sec);
        var mins = Math.floor(total / 60);
        var rem = total % 60;
        return mins + ':' + (rem < 10 ? '0' : '') + rem;
      }

      function showToast(message, isError) {
        toastBanner.textContent = message;
        toastBanner.className = isError ? 'toast error' : 'toast';
        if (toastTimer) clearTimeout(toastTimer);
        toastTimer = setTimeout(function () {
          toastBanner.classList.add('hidden');
        }, 3000);
      }

      function makeArtElement(boxClass, trackId, remoteUrl) {
        var box = document.createElement('div');
        box.className = boxClass;
        var fallback = document.createElement('span');
        fallback.textContent = '♫';

        var src = null;
        if (typeof trackId === 'number' && trackId > 0) {
          src = '/api/artwork/' + encodeURIComponent(String(trackId));
        } else if (typeof remoteUrl === 'string' && remoteUrl.indexOf('https://') === 0) {
          src = remoteUrl;
        }

        if (src) {
          var img = document.createElement('img');
          img.alt = '';
          img.loading = 'lazy';
          img.src = src;
          img.addEventListener('error', function () {
            var targetBox = img.parentNode || box;
            clearChildren(targetBox);
            targetBox.appendChild(fallback);
          });
          box.appendChild(img);
        } else {
          box.appendChild(fallback);
        }
        return box;
      }

      function authHeaders() {
        var headers = { 'Content-Type': 'application/json' };
        if (token) headers['Authorization'] = 'Bearer ' + token;
        return headers;
      }

      function renderNowPlaying() {
        var np = partyState && partyState.nowPlaying ? partyState.nowPlaying : null;
        clearChildren(npArtBox);

        if (!np) {
          npTitle.textContent = 'Waiting for DJ...';
          npArtist.textContent = 'No track playing right now';
          npMetaPills.textContent = '';
          npProgressFill.style.width = '0%';
          npElapsed.textContent = '0:00';
          npDuration.textContent = '0:00';
          var fallback = document.createElement('span');
          fallback.textContent = '♫';
          npArtBox.appendChild(fallback);
          return;
        }

        npTitle.textContent = np.title || 'Unknown Title';
        npArtist.textContent = np.artist || 'Unknown Artist';

        var parts = [];
        if (typeof np.bpm === 'number' && isFinite(np.bpm) && np.bpm > 0) {
          parts.push(Math.round(np.bpm) + ' BPM');
        }
        if (np.camelotKey) {
          parts.push(np.camelotKey);
        }
        npMetaPills.textContent = parts.join(' · ');

        var art = makeArtElement('art-box', np.trackId, null);
        while (art.firstChild) {
          npArtBox.appendChild(art.firstChild);
        }
        updateProgressTick();
      }

      function updateProgressTick() {
        var np = partyState && partyState.nowPlaying ? partyState.nowPlaying : null;
        if (!np || typeof np.duration !== 'number' || np.duration <= 0) {
          npProgressFill.style.width = '0%';
          npElapsed.textContent = '0:00';
          npDuration.textContent = '0:00';
          return;
        }
        var base = typeof np.currentTime === 'number' && isFinite(np.currentTime) ? np.currentTime : 0;
        var elapsed = base;
        if (np.isPlaying && typeof np.updatedAtMs === 'number') {
          elapsed += Math.max(0, (Date.now() - np.updatedAtMs) / 1000);
        }
        elapsed = Math.max(0, Math.min(np.duration, elapsed));
        var pct = Math.min(100, Math.max(0, (elapsed / np.duration) * 100));
        npProgressFill.style.width = pct.toFixed(1) + '%';
        npElapsed.textContent = formatTime(elapsed);
        npDuration.textContent = formatTime(np.duration);
      }

      function renderQueue() {
        var list = (partyState && Array.isArray(partyState.upNext)) ? partyState.upNext : [];
        queueCount.textContent = String(list.length);
        clearChildren(queueList);

        if (list.length === 0) {
          var empty = document.createElement('div');
          empty.className = 'empty-state';
          empty.textContent = 'Up Next queue is empty. Search a track above to request it!';
          queueList.appendChild(empty);
          return;
        }

        for (var i = 0; i < list.length; i++) {
          (function (item, idx) {
            var row = document.createElement('div');
            row.className = 'queue-item';

            var meta = document.createElement('div');
            meta.className = 'item-meta';

            var titleRow = document.createElement('div');
            titleRow.className = 'queue-title-row';

            var rank = document.createElement('span');
            rank.className = idx === 0 ? 'queue-rank top-rank' : 'queue-rank';
            rank.textContent = '#' + (idx + 1);

            var title = document.createElement('span');
            title.className = 'item-title';
            title.textContent = item.title || 'Untitled';

            titleRow.appendChild(rank);
            titleRow.appendChild(title);

            var sub = document.createElement('div');
            sub.className = 'item-sub';
            sub.textContent = item.artist || 'Unknown Artist';

            if (item.requestedBy) {
              var byText = document.createElement('span');
              byText.className = 'by-text';
              byText.textContent = ' · @' + item.requestedBy;
              sub.appendChild(byText);
            }

            meta.appendChild(titleRow);
            meta.appendChild(sub);

            var voteBtn = document.createElement('button');
            voteBtn.type = 'button';
            voteBtn.className = item.votedByMe ? 'vote-btn voted' : 'vote-btn';
            voteBtn.setAttribute('aria-pressed', item.votedByMe ? 'true' : 'false');
            voteBtn.setAttribute('aria-label', (item.votedByMe ? 'Remove upvote for ' : 'Upvote ') + (item.title || 'track'));

            var arrow = document.createElement('span');
            arrow.textContent = '▲';
            var count = document.createElement('span');
            count.textContent = String(typeof item.voteCount === 'number' ? item.voteCount : 0);

            voteBtn.appendChild(arrow);
            voteBtn.appendChild(count);
            voteBtn.addEventListener('click', function () {
              toggleVote(item.trackId);
            });

            row.appendChild(meta);
            row.appendChild(voteBtn);
            queueList.appendChild(row);
          })(list[i], i);
        }
      }

      function formatStatusLabel(status) {
        if (status === 'queued') return 'In Queue';
        if (status === 'approved') return 'Approved';
        if (status === 'downloading') return 'Downloading';
        if (status === 'bookmarked') return 'Bookmarked';
        if (status === 'pending') return 'Pending Host';
        if (status === 'playing') return 'Playing';
        if (status === 'played') return 'Played';
        if (status === 'dismissed') return 'Declined';
        if (status === 'failed') return 'Failed';
        return status || 'Pending';
      }

      function renderRequests() {
        var list = (partyState && Array.isArray(partyState.requests)) ? partyState.requests : [];
        reqCount.textContent = String(list.length);
        clearChildren(requestsList);

        if (list.length === 0) {
          var empty = document.createElement('div');
          empty.className = 'empty-state';
          empty.textContent = 'You have not requested any songs yet.';
          requestsList.appendChild(empty);
          return;
        }

        for (var i = 0; i < list.length; i++) {
          var req = list[i];
          var card = document.createElement('div');
          card.className = 'queue-item';
          card.style.alignItems = 'flex-start';

          var meta = document.createElement('div');
          meta.className = 'item-meta';

          var title = document.createElement('div');
          title.className = 'item-title';
          title.textContent = req.title || 'Song Request';

          var sub = document.createElement('div');
          sub.className = 'item-sub';
          var sourceLabel =
            req.source === 'spotify-url'
              ? 'Spotify Link'
              : req.source === 'youtube-url'
                ? 'YouTube Link'
                : req.source === 'missing-search'
                  ? 'External'
                  : 'Host Library';
          sub.textContent = (req.artist || 'Unknown Artist') + ' · ' + sourceLabel;

          meta.appendChild(title);
          meta.appendChild(sub);

          if (req.errorMessage || req.statusNote) {
            var note = document.createElement('div');
            note.className = 'item-sub';
            note.style.color = req.errorMessage ? '#FDA4AF' : '#94A3B8';
            note.textContent = req.errorMessage || req.statusNote;
            meta.appendChild(note);
          }

          var pill = document.createElement('span');
          pill.className = 'status-pill ' + (req.status || 'pending');
          pill.textContent = formatStatusLabel(req.status);

          card.appendChild(meta);
          card.appendChild(pill);
          requestsList.appendChild(card);
        }
      }

      function applyState(nextState) {
        partyState = nextState;
        liveDot.className = nextState.active ? 'live-dot' : 'live-dot offline';
        var guestsCount = typeof nextState.connectedGuests === 'number' ? nextState.connectedGuests : 0;
        roomMeta.textContent = (nextState.active ? 'Live Room' : 'Session Ended') + ' · ' + guestsCount + ' online';

        if (nextState.myNickname) {
          nickname = nextState.myNickname;
          localStorage.setItem(NICK_KEY, nickname);
          nicknameLabel.textContent = nickname;
        }

        var needsGate = (nextState.requirePin && !nextState.authenticated) || !token;
        if (needsGate) {
          pinGate.classList.remove('hidden');
          partyMain.classList.add('hidden');
          joinPinGroup.classList.toggle('hidden', !nextState.requirePin);
          gateDesc.textContent = nextState.requirePin
            ? 'Enter your name and the 4-digit room PIN shown on the DJ screen.'
            : 'Pick a display name to request songs and upvote tracks.';
        } else {
          pinGate.classList.add('hidden');
          partyMain.classList.remove('hidden');
          renderNowPlaying();
          renderQueue();
          renderRequests();
        }
      }

      function fetchState() {
        var url = '/api/state' + (token ? '?token=' + encodeURIComponent(token) : '');
        return fetch(url)
          .then(function (res) { return res.json(); })
          .then(function (data) {
            applyState(data);
            if (data.authenticated && !eventSource) {
              connectSse();
            }
          })
          .catch(function () {
            liveDot.className = 'live-dot offline';
            roomMeta.textContent = 'Reconnecting...';
          });
      }

      function connectSse() {
        if (!token) return;
        if (eventSource) {
          eventSource.close();
          eventSource = null;
        }
        eventSource = new EventSource('/api/events?token=' + encodeURIComponent(token));
        eventSource.addEventListener('state', function (evt) {
          try {
            var data = JSON.parse(evt.data);
            applyState(data);
          } catch (e) {
            // Ignore malformed SSE payload.
          }
        });
        eventSource.onerror = function () {
          liveDot.className = 'live-dot offline';
        };
      }

      function joinParty(nameVal, pinVal) {
        joinError.classList.add('hidden');
        joinSubmitBtn.disabled = true;
        fetch('/api/join', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            nickname: nameVal,
            pin: pinVal,
            guestToken: token || undefined
          })
        })
          .then(function (res) {
            return res.json().then(function (body) {
              return { ok: res.ok, body: body };
            });
          })
          .then(function (result) {
            joinSubmitBtn.disabled = false;
            if (!result.ok) {
              joinError.textContent = result.body.error || 'Could not join party.';
              joinError.classList.remove('hidden');
              return;
            }
            token = result.body.token || '';
            nickname = result.body.nickname || 'Guest';
            localStorage.setItem(TOKEN_KEY, token);
            localStorage.setItem(NICK_KEY, nickname);
            nicknameLabel.textContent = nickname;
            joinPinInput.value = '';
            connectSse();
            return fetchState();
          })
          .catch(function () {
            joinSubmitBtn.disabled = false;
            joinError.textContent = 'Connection error. Please try again.';
            joinError.classList.remove('hidden');
          });
      }

      function toggleVote(trackId) {
        if (!token) return;
        fetch('/api/vote', {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({ trackId: trackId })
        })
          .then(function (res) {
            return res.json().then(function (body) {
              return { ok: res.ok, body: body };
            });
          })
          .then(function (res) {
            if (!res.ok) {
              showToast(res.body.error || 'Could not update vote', true);
              return;
            }
            fetchState();
          })
          .catch(function () {
            showToast('Failed to send vote', true);
          });
      }

      function submitRequest(payload) {
        if (!token) return;
        fetch('/api/request', {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify(payload)
        })
          .then(function (res) {
            return res.json().then(function (body) {
              return { ok: res.ok, body: body };
            });
          })
          .then(function (res) {
            if (!res.ok) {
              showToast(res.body.error || 'Request could not be submitted', true);
              return;
            }
            if (res.body.mode === 'upvoted') {
              showToast('Already queued — added your upvote!');
            } else {
              var st = res.body.request && res.body.request.status;
              if (st === 'approved' || st === 'queued') {
                showToast('Added to queue!');
              } else if (st === 'downloading') {
                showToast('Downloading track for the DJ...');
              } else if (st === 'bookmarked') {
                showToast('Bookmarked for the DJ!');
              } else {
                showToast('Sent request to the DJ booth!');
              }
            }
            guestSearch.value = '';
            guestSearch.classList.remove('has-value');
            clearSearchBtn.classList.add('hidden');
            searchResults.classList.add('hidden');
            clearChildren(searchResults);
            fetchState();
          })
          .catch(function () {
            showToast('Network error sending request', true);
          });
      }

      function renderSearchResponse(query, data, includeExternal) {
        clearChildren(searchResults);
        searchResults.classList.remove('hidden');

        if (data.parsedUrl) {
          var p = data.parsedUrl;
          var isSpot = p.provider === 'spotify';
          var card = document.createElement('div');
          card.className = 'result-card ' + (isSpot ? 'spotify' : 'youtube');

          var left = document.createElement('div');
          left.className = 'result-left';
          left.appendChild(makeArtElement('thumb-sm', null, p.artworkUrl));

          var meta = document.createElement('div');
          meta.className = 'item-meta';

          var title = document.createElement('div');
          title.className = 'item-title';
          title.textContent = p.title || (isSpot ? 'Spotify Track' : 'YouTube Track');

          var sub = document.createElement('div');
          sub.className = 'item-sub';
          sub.textContent = (p.artist || (isSpot ? 'Spotify' : 'YouTube')) + ' · ' + (isSpot ? 'Spotify Link' : 'YouTube Link');

          meta.appendChild(title);
          meta.appendChild(sub);
          left.appendChild(meta);

          var btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'req-btn ' + (isSpot ? 'spotify' : 'youtube');
          btn.textContent = 'Request';
          btn.addEventListener('click', function () {
            submitRequest({
              source: isSpot ? 'spotify-url' : 'youtube-url',
              externalUrl: p.normalizedUrl,
              title: p.title,
              artist: p.artist,
              artworkUrl: p.artworkUrl
            });
          });

          card.appendChild(left);
          card.appendChild(btn);
          searchResults.appendChild(card);
        }

        var locals = Array.isArray(data.localMatches) ? data.localMatches : [];
        for (var i = 0; i < locals.length; i++) {
          (function (track) {
            var card = document.createElement('div');
            card.className = 'result-card';

            var left = document.createElement('div');
            left.className = 'result-left';
            left.appendChild(makeArtElement('thumb-sm', track.id, null));

            var meta = document.createElement('div');
            meta.className = 'item-meta';

            var title = document.createElement('div');
            title.className = 'item-title';
            title.textContent = track.title || 'Untitled';

            var sub = document.createElement('div');
            sub.className = 'item-sub';
            var extras = ['In Host Library'];
            if (typeof track.bpm === 'number' && track.bpm > 0) extras.push(Math.round(track.bpm) + ' BPM');
            if (track.camelotKey) extras.push(track.camelotKey);
            sub.textContent = (track.artist || 'Unknown Artist') + ' · ' + extras.join(' · ');

            meta.appendChild(title);
            meta.appendChild(sub);
            left.appendChild(meta);

            var btn = document.createElement('button');
            btn.type = 'button';
            btn.className = track.inQueue ? 'req-btn upvote' : 'req-btn';
            btn.textContent = track.inQueue ? 'Upvote ▲' : 'Request';
            btn.addEventListener('click', function () {
              if (track.inQueue) {
                toggleVote(track.id);
              } else {
                submitRequest({ source: 'local', trackId: track.id });
              }
            });

            card.appendChild(left);
            card.appendChild(btn);
            searchResults.appendChild(card);
          })(locals[i]);
        }

        var externals = Array.isArray(data.externalResults) ? data.externalResults : [];
        for (var j = 0; j < externals.length; j++) {
          (function (ext) {
            var card = document.createElement('div');
            card.className = 'result-card external';

            var left = document.createElement('div');
            left.className = 'result-left';
            left.appendChild(makeArtElement('thumb-sm', null, ext.artworkUrl));

            var meta = document.createElement('div');
            meta.className = 'item-meta';

            var title = document.createElement('div');
            title.className = 'item-title';
            title.textContent = ext.title;

            var sub = document.createElement('div');
            sub.className = 'item-sub';
            sub.textContent = ext.artist + (ext.durationSec ? ' · ' + formatTime(ext.durationSec) : '') + ' · External';

            meta.appendChild(title);
            meta.appendChild(sub);
            left.appendChild(meta);

            var btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'req-btn amber';
            btn.textContent = 'Request';
            btn.addEventListener('click', function () {
              submitRequest({
                source: 'missing-search',
                title: ext.title,
                artist: ext.artist,
                album: ext.album,
                durationSec: ext.durationSec,
                artworkUrl: ext.artworkUrl
              });
            });

            card.appendChild(left);
            card.appendChild(btn);
            searchResults.appendChild(card);
          })(externals[j]);
        }

        var canMissing = partyState && (partyState.allowMissingDownloads || partyState.allowMissingBookmarks);
        if (!data.parsedUrl && canMissing && query.length >= 2) {
          if (!includeExternal) {
            var extBtn = document.createElement('button');
            extBtn.type = 'button';
            extBtn.className = 'secondary-btn';
            extBtn.textContent = 'Not here? Search External Catalog for "' + query + '"';
            extBtn.addEventListener('click', function () {
              runSearch(query, true);
            });
            searchResults.appendChild(extBtn);
          } else if (externals.length === 0 && locals.length === 0) {
            var customCard = document.createElement('div');
            customCard.className = 'result-card external';

            var cMeta = document.createElement('div');
            cMeta.className = 'item-meta';
            var cTitle = document.createElement('div');
            cTitle.className = 'item-title';
            cTitle.textContent = 'Request "' + query + '"';
            var cSub = document.createElement('div');
            cSub.className = 'item-sub';
            cSub.textContent = 'Send custom song request to the DJ';
            cMeta.appendChild(cTitle);
            cMeta.appendChild(cSub);

            var cBtn = document.createElement('button');
            cBtn.type = 'button';
            cBtn.className = 'req-btn amber';
            cBtn.textContent = 'Request';
            cBtn.addEventListener('click', function () {
              submitRequest({
                source: 'missing-search',
                title: query,
                artist: 'External Search'
              });
            });

            customCard.appendChild(cMeta);
            customCard.appendChild(cBtn);
            searchResults.appendChild(customCard);
          }
        } else if (!data.parsedUrl && locals.length === 0) {
          var none = document.createElement('div');
          none.className = 'empty-state';
          none.textContent = 'No matching tracks found in host library.';
          searchResults.appendChild(none);
        }
      }

      function runSearch(raw, includeExternal) {
        var q = raw.trim();
        if (!q) {
          guestSearch.classList.remove('has-value');
          clearSearchBtn.classList.add('hidden');
          searchResults.classList.add('hidden');
          clearChildren(searchResults);
          return;
        }
        guestSearch.classList.add('has-value');
        clearSearchBtn.classList.remove('hidden');

        var seq = ++lastSearchSeq;
        var url = '/api/search?q=' + encodeURIComponent(q) + '&external=' + (includeExternal ? '1' : '0');
        fetch(url, { headers: authHeaders() })
          .then(function (res) {
            return res.json().then(function (body) {
              return { ok: res.ok, body: body };
            });
          })
          .then(function (res) {
            if (seq !== lastSearchSeq) return;
            if (!res.ok) {
              showToast(res.body.error || 'Search failed', true);
              return;
            }
            renderSearchResponse(q, res.body, includeExternal);
          })
          .catch(function () {
            if (seq === lastSearchSeq) {
              showToast('Search request failed', true);
            }
          });
      }

      guestSearch.addEventListener('input', function () {
        var val = guestSearch.value;
        if (!val.trim()) {
          runSearch('', false);
          return;
        }
        guestSearch.classList.add('has-value');
        clearSearchBtn.classList.remove('hidden');
        if (searchTimer) clearTimeout(searchTimer);
        searchTimer = setTimeout(function () {
          runSearch(val, false);
        }, 280);
      });

      clearSearchBtn.addEventListener('click', function () {
        guestSearch.value = '';
        runSearch('', false);
      });

      tabQueue.addEventListener('click', function () {
        activeTab = 'queue';
        tabQueue.classList.add('active');
        tabRequests.classList.remove('active');
        queueList.classList.remove('hidden');
        requestsList.classList.add('hidden');
      });

      tabRequests.addEventListener('click', function () {
        activeTab = 'requests';
        tabRequests.classList.add('active');
        tabQueue.classList.remove('active');
        requestsList.classList.remove('hidden');
        queueList.classList.add('hidden');
      });

      joinSubmitBtn.addEventListener('click', function () {
        joinParty(joinNickInput.value, joinPinInput.value);
      });

      joinPinInput.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') joinParty(joinNickInput.value, joinPinInput.value);
      });

      nicknameBtn.addEventListener('click', function () {
        modalNickInput.value = nickname || '';
        nickModal.classList.remove('hidden');
        modalNickInput.focus();
      });

      modalNickCancel.addEventListener('click', function () {
        nickModal.classList.add('hidden');
      });

      modalNickSave.addEventListener('click', function () {
        var nextName = modalNickInput.value.trim();
        if (!nextName) return;
        nickModal.classList.add('hidden');
        if (token) {
          joinParty(nextName, '');
        } else {
          nickname = nextName.slice(0, 24);
          localStorage.setItem(NICK_KEY, nickname);
          nicknameLabel.textContent = nickname;
          joinNickInput.value = nickname;
        }
      });

      setInterval(updateProgressTick, 1000);
      setInterval(fetchState, 15000);
      fetchState();
    })();
  </script>
</body>
</html>`
}
