/* ==========================================================================
   HIGH PERFORMANCE TENNIS & PADEL — COACH PORTAL (app.js)
   Modular ES6+ Client: Offline Queue, Current-Month Reports, Unified Search,
   Post-Assign WhatsApp Modal, Live Auto-Sync, Sound/Haptics & Letterhead PDF
   ========================================================================== */

const DEFAULT_GAS_URL = 'https://script.google.com/macros/s/AKfycbyUv9GutmI_aJMgkngm4x5Hy8sPbwRav_vBiWCJ1puzBoYKHE_fwU1xBuvrEDhZINyhbg/exec';
const LOGO_SVG_URL = 'https://misse-a.github.io/high-performance/mainlogo.svg';
const PIN_REGEX = /^[A-Za-z0-9]{4}$/;
const OFFLINE_QUEUE_KEY = 'hp_offline_lesson_queue_v1';

const DEFAULT_COURT_LOCATIONS = [
  'Center Court 1',
  'Padel Glass Arena A',
  'Karen Country Club — Court 2',
  'Oshwal Academy Courts',
  'Muthaiga Padel Panorama 1',
  'Red Clay Show Court'
];

let deferredInstallPrompt = null;
let autoRefreshTimer = null;
let isAutoSyncing = false;
let lastDataFingerprint = '';
let hasCompletedInitialSync = false;
let logoTapCount = 0;
let logoTapTimer = null;
let cachedLogoPngDataUrl = null;
let isSubmittingLogin = false;
let activeOpenedNotifId = null;
let tabHistoryStack = ['home'];
let suppressHistoryPush = false;
let sharedAudioCtx = null;

// Render signatures prevent redundant DOM rebuilds when switching tabs
let renderedHomeSig = '';
let renderedReportsSig = '';
let renderedChatSig = '';

const appState = {
  apiUrl: localStorage.getItem('hp_gas_url') || DEFAULT_GAS_URL,
  theme: localStorage.getItem('hp_theme') || 'light',
  soundEnabled: localStorage.getItem('hp_sound_alerts') !== '0',
  vibrationEnabled: localStorage.getItem('hp_vibrate_alerts') !== '0',
  isLoading: false,
  hasLoadedOnce: false,
  currentUser: null,
  activeTab: 'home',
  homeChartMode: 'activity',
  homeLogExpanded: false,
  selectedHomeDayIso: '',
  formSport: 'TENNIS',
  formDuration: 60,
  reportPreset: 'month',
  reportSport: 'ALL',
  reportQueryFilter: '',
  lastSeenChatCount: 0,

  sandboxUsers: [
    { id: 'U1', name: 'Main Admin', email: 'admin@highperf.com', phone: '254700000001', role: 'ADMIN', pin: '1234', status: 'ACTIVE', resetCode: '' },
    { id: 'U2', name: 'Hillary', email: 'hillary@highperf.com', phone: '254712345678', role: 'COACH', pin: '2026', status: 'ACTIVE', resetCode: '' },
    { id: 'U3', name: 'Sofia Chen', email: 'sofia@highperf.com', phone: '254722998877', role: 'COACH', pin: 'HP26', status: 'ACTIVE', resetCode: '' }
  ],
  coaches: [],
  lessons: [],
  chat: [],
  notifications: []
};

/* ==================== DATE & FORMAT HELPERS ==================== */

function toLocalIsoDate(dateObj = new Date()) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getTodayIso() {
  return toLocalIsoDate(new Date());
}

function shiftIsoDate(offsetDays) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return toLocalIsoDate(d);
}

function getCurrentMonthBounds() {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const first = toLocalIsoDate(new Date(y, m, 1));
  const last = toLocalIsoDate(new Date(y, m + 1, 0));
  const label = now.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
  return { first, last, label };
}

function getSandboxSeedLessons() {
  const today = getTodayIso();
  return [
    { id: 'LES-201', sport: 'TENNIS', clientName: 'Sofia Castellanos', playerContact: '+254 712 440 190', coach: 'Hillary', coachEmail: 'hillary@highperf.com', location: 'Oshwal Academy Courts', date: today, time: '17:00', duration: 60, sessionType: '1-on-1 Private', instructions: 'High-ball forehand depth & second-serve return positioning.' },
    { id: 'LES-202', sport: 'PADEL', clientName: 'Karanja & Mendez', playerContact: 'Club Pair', coach: 'Hillary', coachEmail: 'hillary@highperf.com', location: 'Padel Glass Arena A', date: today, time: '18:30', duration: 90, sessionType: 'Semi-Private', instructions: 'Bandeja depth control to corner glass and net recovery.' },
    { id: 'LES-203', sport: 'PADEL', clientName: 'Elena & Marco Rossi', playerContact: '+254 734 112 900', coach: 'Sofia Chen', coachEmail: 'sofia@highperf.com', location: 'Muthaiga Padel Panorama 1', date: today, time: '19:00', duration: 90, sessionType: 'Semi-Private', instructions: 'Vibora slice off side glass & defensive footwork.' },
    { id: 'LES-109', sport: 'TENNIS', clientName: 'Liam Vance', playerContact: '+254 722 819 304', coach: 'Hillary', coachEmail: 'hillary@highperf.com', location: 'Karen Country Club — Court 2', date: shiftIsoDate(-1), time: '10:00', duration: 60, sessionType: '1-on-1 Private', instructions: 'Open-stance recovery speed & cross-court patterns.' }
  ];
}

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function cleanPhone(p) {
  return String(p || '').replace(/[^0-9]/g, '');
}

function formatSportName(sport) {
  return String(sport || '').toUpperCase() === 'PADEL' ? 'Padel' : 'Tennis';
}

function formatShortDate(iso) {
  if (!iso) return '';
  const today = getTodayIso();
  if (iso === today) return 'Today';
  if (iso === shiftIsoDate(1)) return 'Tomorrow';
  const parts = String(iso).slice(0, 10).split('-').map(Number);
  if (parts.length !== 3 || !parts[0]) return iso;
  return new Date(parts[0], parts[1] - 1, parts[2]).toLocaleDateString('en-US', {
    weekday: 'short',
    day: 'numeric',
    month: 'short'
  });
}

function formatTime12(t24) {
  if (!t24) return '';
  const [hS, mS] = String(t24).split(':');
  let h = parseInt(hS, 10);
  if (isNaN(h)) return t24;
  const suf = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${(mS || '00').slice(0, 2)} ${suf}`;
}

/* ==================== SOUND CHIME & VIBRATION ALERTS ==================== */

function unlockAudioContext() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!sharedAudioCtx) sharedAudioCtx = new AudioCtx();
    if (sharedAudioCtx.state === 'suspended') sharedAudioCtx.resume();
  } catch (e) {}
}

document.addEventListener('pointerdown', unlockAudioContext, { once: true });

function playSubtleChime() {
  if (!appState.soundEnabled) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!sharedAudioCtx) sharedAudioCtx = new AudioCtx();
    if (sharedAudioCtx.state === 'suspended') sharedAudioCtx.resume();

    const now = sharedAudioCtx.currentTime;
    [659.25, 987.77].forEach((freq, idx) => {
      const osc = sharedAudioCtx.createOscillator();
      const gain = sharedAudioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.11);

      gain.gain.setValueAtTime(0.0001, now + idx * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.1, now + idx * 0.11 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.11 + 0.34);

      osc.connect(gain);
      gain.connect(sharedAudioCtx.destination);
      osc.start(now + idx * 0.11);
      osc.stop(now + idx * 0.11 + 0.36);
    });
  } catch (e) {}
}

function triggerHapticVibration(pattern = [70, 45, 90]) {
  if (!appState.vibrationEnabled) return;
  try {
    if ('vibrate' in navigator) navigator.vibrate(pattern);
  } catch (e) {}
}

function notifyIncomingAlert(toastTitle, toastDetail) {
  playSubtleChime();
  triggerHapticVibration([80, 50, 110]);
  if (toastTitle) showToast(toastTitle, toastDetail);
}

function syncAlertSwitchesUI() {
  const sBtn = document.getElementById('soundToggleSwitch');
  const vBtn = document.getElementById('vibrateToggleSwitch');
  if (sBtn) {
    sBtn.setAttribute('data-on', appState.soundEnabled ? 'true' : 'false');
    sBtn.setAttribute('aria-checked', appState.soundEnabled ? 'true' : 'false');
  }
  if (vBtn) {
    vBtn.setAttribute('data-on', appState.vibrationEnabled ? 'true' : 'false');
    vBtn.setAttribute('aria-checked', appState.vibrationEnabled ? 'true' : 'false');
  }
}

function toggleSoundAlerts() {
  appState.soundEnabled = !appState.soundEnabled;
  localStorage.setItem('hp_sound_alerts', appState.soundEnabled ? '1' : '0');
  syncAlertSwitchesUI();
  if (appState.soundEnabled) {
    unlockAudioContext();
    playSubtleChime();
    showToast('Sound Chime On', 'Plays when new updates arrive.');
  } else {
    showToast('Sound Chime Muted');
  }
}

function toggleVibrationAlerts() {
  appState.vibrationEnabled = !appState.vibrationEnabled;
  localStorage.setItem('hp_vibrate_alerts', appState.vibrationEnabled ? '1' : '0');
  syncAlertSwitchesUI();
  if (appState.vibrationEnabled) {
    triggerHapticVibration([65]);
    showToast('Vibration On');
  } else {
    showToast('Vibration Off');
  }
}

/* ==================== PERSISTENT SNAPSHOT & OFFLINE QUEUE ==================== */

function getSnapshotCacheKey() {
  if (!appState.currentUser) return '';
  return 'hp_data_cache_v2_' + appState.currentUser.email.toLowerCase();
}

function saveBootstrapSnapshot() {
  const key = getSnapshotCacheKey();
  if (!key) return;
  try {
    localStorage.setItem(key, JSON.stringify({
      lessons: appState.lessons,
      coaches: appState.coaches,
      notifications: appState.notifications,
      chat: appState.chat
    }));
  } catch (e) {}
}

function restoreBootstrapSnapshot() {
  const key = getSnapshotCacheKey();
  if (!key) return false;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    const localReadSet = getLocalReadNotifSet();
    appState.lessons = Array.isArray(parsed.lessons) ? parsed.lessons : [];
    appState.coaches = Array.isArray(parsed.coaches) ? parsed.coaches : [];
    appState.notifications = (Array.isArray(parsed.notifications) ? parsed.notifications : []).map((n) => ({
      ...n,
      unread: localReadSet.has(String(n.id)) ? false : Boolean(n.unread)
    }));
    appState.chat = Array.isArray(parsed.chat) ? parsed.chat : [];
    appState.lastSeenChatCount = appState.chat.length;
    return appState.lessons.length > 0 || appState.chat.length > 0 || appState.notifications.length > 0;
  } catch (e) {
    return false;
  }
}

function getOfflineQueue() {
  try {
    const arr = JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]');
    return Array.isArray(arr) ? arr : [];
  } catch (e) {
    return [];
  }
}

function saveOfflineQueue(queue) {
  try {
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue));
  } catch (e) {}
}

function enqueueOfflineLesson(payload) {
  const queue = getOfflineQueue();
  queue.push(payload);
  saveOfflineQueue(queue);
  updateNetworkBanner();
}

async function flushOfflineQueueAndSync() {
  const queue = getOfflineQueue();
  if (queue.length > 0 && navigator.onLine) {
    const remaining = [];
    for (const item of queue) {
      try {
        const res = await apiCall(item);
        if (!res || !res.ok) remaining.push(item);
      } catch (e) {
        remaining.push(item);
      }
    }
    saveOfflineQueue(remaining);
  }
  updateNetworkBanner();
  await refreshFromDatabase(true, false);
}

function updateNetworkBanner() {
  const banner = document.getElementById('networkStatusBanner');
  const textEl = document.getElementById('networkStatusText');
  if (!banner || !textEl) return;

  const queueLen = getOfflineQueue().length;
  const offline = !navigator.onLine;

  if (offline) {
    banner.className = 'network-banner';
    textEl.textContent = queueLen > 0
      ? `Offline — ${queueLen} session${queueLen === 1 ? '' : 's'} queued for sync.`
      : 'Offline mode — showing cached schedule & statements.';
    banner.classList.remove('hidden');
  } else if (queueLen > 0) {
    banner.className = 'network-banner network-banner--online';
    textEl.textContent = `${queueLen} queued session${queueLen === 1 ? '' : 's'} ready to sync.`;
    banner.classList.remove('hidden');
  } else {
    banner.classList.add('hidden');
  }
}

/* ==================== UI HELPERS ==================== */

function setButtonBusy(btn, busy, busyLabel = 'Working...') {
  if (!btn) return;
  if (busy) {
    if (!btn.dataset.origHtml) btn.dataset.origHtml = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = `<span class="btn-spinner"></span><span>${esc(busyLabel)}</span>`;
  } else {
    btn.disabled = false;
    if (btn.dataset.origHtml) {
      btn.innerHTML = btn.dataset.origHtml;
      delete btn.dataset.origHtml;
    }
  }
}

function showToast(title, detail = '') {
  const stack = document.getElementById('toastStack');
  if (!stack) return;
  const el = document.createElement('div');
  el.className = 'toast-pill';
  el.innerHTML = `
    <span class="toast-pill__icon">✓</span>
    <div style="min-width: 0; flex: 1;">
      <p class="truncate" style="font-family: var(--font-display); font-weight: 700; font-size: 0.8125rem;">${esc(title)}</p>
      ${detail ? `<p class="truncate" style="font-size: 0.72rem; color: rgba(255,255,255,0.78); margin-top: 2px;">${esc(detail)}</p>` : ''}
    </div>
  `;
  stack.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 220);
  }, 2800);
}

function handleLogoSecretTap() {
  logoTapCount++;
  clearTimeout(logoTapTimer);
  logoTapTimer = setTimeout(() => { logoTapCount = 0; }, 900);
  if (logoTapCount >= 3) {
    logoTapCount = 0;
    if (appState.currentUser && !isAdminUser()) return;
    openApiConfigModal();
  }
}

function toggleEyeIcon(inputId, btnId) {
  const inp = document.getElementById(inputId);
  const btn = document.getElementById(btnId);
  if (!inp || !btn) return;
  const makeVisible = inp.type === 'password';
  inp.type = makeVisible ? 'text' : 'password';
  const openSvg = btn.querySelector('.eye-open');
  const closedSvg = btn.querySelector('.eye-closed');
  if (openSvg && closedSvg) {
    openSvg.classList.toggle('hidden', makeVisible);
    closedSvg.classList.toggle('hidden', !makeVisible);
  }
}

/* ==================== BACK NAVIGATION & OVERLAYS ==================== */

function closeTopOverlay() {
  const ordered = [
    'whatsappForwardModal',
    'notifDetailModal',
    'lessonDetailModal',
    'notifyCoachModal',
    'resetPasswordModal',
    'apiConfigModal',
    'iosInstallModal'
  ];
  for (const id of ordered) {
    const el = document.getElementById(id);
    if (el && !el.classList.contains('hidden')) {
      el.classList.add('hidden');
      return true;
    }
  }
  const pop = document.getElementById('notifPopover');
  if (pop && !pop.classList.contains('hidden')) {
    pop.classList.add('hidden');
    return true;
  }
  const searchRes = document.getElementById('globalSearchResults');
  if (searchRes && !searchRes.classList.contains('hidden')) {
    clearGlobalSearch();
    return true;
  }
  const repMenu = document.getElementById('repUnifiedSuggestMenu');
  if (repMenu && !repMenu.classList.contains('hidden')) {
    repMenu.classList.add('hidden');
    return true;
  }
  return false;
}

function pushModalHistoryState() {
  history.pushState({ hpModal: true, tab: appState.activeTab }, '');
}

window.addEventListener('popstate', () => {
  if (closeTopOverlay()) return;
  if (!appState.currentUser) return;

  if (tabHistoryStack.length > 1) {
    tabHistoryStack.pop();
    const prevTab = tabHistoryStack[tabHistoryStack.length - 1] || 'home';
    suppressHistoryPush = true;
    switchTab(prevTab);
    suppressHistoryPush = false;
  } else if (appState.activeTab !== 'home') {
    suppressHistoryPush = true;
    switchTab('home');
    suppressHistoryPush = false;
  }
});

/* ==================== PWA INSTALL & ASSET PREP ==================== */

function isAppInstalledStandalone() {
  return Boolean(
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches ||
    window.navigator.standalone === true ||
    localStorage.getItem('hp_pwa_installed') === '1'
  );
}

function syncInstallVisibility() {
  const installed = isAppInstalledStandalone();
  const profileCard = document.getElementById('profileDownloadAppCard');
  const profileRow = document.getElementById('profileInstallAppRow');
  const topBanner = document.getElementById('pwaInstallBanner');
  if (profileCard) profileCard.classList.toggle('hidden', installed);
  if (profileRow) profileRow.classList.toggle('hidden', installed);
  if (installed && topBanner) topBanner.classList.add('hidden');
}

async function prepareLogoAssets() {
  syncInstallVisibility();

  window.addEventListener('appinstalled', () => {
    localStorage.setItem('hp_pwa_installed', '1');
    syncInstallVisibility();
    showToast('High Performance APP Installed', 'Find its logo icon in your app menu or home screen.');
  });

  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = LOGO_SVG_URL;
    await new Promise((res, rej) => {
      img.onload = res;
      img.onerror = rej;
    });

    const naturalW = img.naturalWidth || 320;
    const naturalH = img.naturalHeight || 160;
    const scale = 380 / Math.max(naturalW, naturalH);
    const pdfCanvas = document.createElement('canvas');
    pdfCanvas.width = Math.round(naturalW * scale);
    pdfCanvas.height = Math.round(naturalH * scale);
    pdfCanvas.getContext('2d').drawImage(img, 0, 0, pdfCanvas.width, pdfCanvas.height);
    cachedLogoPngDataUrl = {
      dataUrl: pdfCanvas.toDataURL('image/png'),
      ratio: pdfCanvas.width / pdfCanvas.height
    };
  } catch (e) {}

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  if (isAppInstalledStandalone()) return;

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    syncInstallVisibility();
    if (!sessionStorage.getItem('hp_pwa_dismissed') && !isAppInstalledStandalone()) {
      document.getElementById('pwaInstallBanner').classList.remove('hidden');
    }
  });

  if (!sessionStorage.getItem('hp_pwa_dismissed') && !isAppInstalledStandalone()) {
    setTimeout(() => {
      if (!isAppInstalledStandalone()) {
        document.getElementById('pwaInstallBanner').classList.remove('hidden');
      }
    }, 1400);
  }
}

async function triggerPwaInstall() {
  if (isAppInstalledStandalone()) {
    syncInstallVisibility();
    return;
  }
  if (deferredInstallPrompt) {
    deferredInstallPrompt.prompt();
    const choice = await deferredInstallPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      localStorage.setItem('hp_pwa_installed', '1');
      syncInstallVisibility();
    }
    deferredInstallPrompt = null;
  } else {
    pushModalHistoryState();
    document.getElementById('iosInstallModal').classList.remove('hidden');
  }
}

function dismissPwaBanner() {
  sessionStorage.setItem('hp_pwa_dismissed', '1');
  document.getElementById('pwaInstallBanner').classList.add('hidden');
}

/* ==================== LOCAL READ NOTIFICATIONS CACHE ==================== */

function getLocalReadNotifSet() {
  if (!appState.currentUser) return new Set();
  const key = 'hp_read_notifs_' + appState.currentUser.email.toLowerCase();
  try {
    return new Set(JSON.parse(localStorage.getItem(key) || '[]'));
  } catch (e) {
    return new Set();
  }
}

function saveLocalReadNotifIds(idsArray) {
  if (!appState.currentUser) return;
  const key = 'hp_read_notifs_' + appState.currentUser.email.toLowerCase();
  const set = getLocalReadNotifSet();
  idsArray.forEach((id) => {
    if (id) set.add(String(id));
  });
  localStorage.setItem(key, JSON.stringify(Array.from(set).slice(-200)));
}

/* ==================== TOP-4 SMART AUTOCOMPLETE (SESSION FORM) ==================== */

function getKnownLocationsPool() {
  const map = new Map();
  appState.lessons.forEach((l) => {
    const loc = String(l.location || '').trim();
    if (loc && !map.has(loc.toLowerCase())) map.set(loc.toLowerCase(), loc);
  });
  DEFAULT_COURT_LOCATIONS.forEach((loc) => {
    if (!map.has(loc.toLowerCase())) map.set(loc.toLowerCase(), loc);
  });
  return Array.from(map.values());
}

function getKnownPlayersPool() {
  const map = new Map();
  appState.lessons.forEach((l) => {
    const name = String(l.clientName || '').trim();
    if (name && !map.has(name.toLowerCase())) {
      map.set(name.toLowerCase(), { name, contact: String(l.playerContact || '').trim() });
    }
  });
  return Array.from(map.values());
}

function showSmartSuggestions(type, rawQuery) {
  const q = String(rawQuery || '').trim().toLowerCase();
  const menu = document.getElementById(type === 'player' ? 'playerSuggestMenu' : 'locationSuggestMenu');
  if (!menu) return;
  if (!q) {
    menu.classList.add('hidden');
    return;
  }

  if (type === 'location') {
    const matches = getKnownLocationsPool()
      .filter((loc) => loc.toLowerCase().includes(q))
      .sort((a, b) => (a.toLowerCase().startsWith(q) ? 0 : 1) - (b.toLowerCase().startsWith(q) ? 0 : 1))
      .slice(0, 4);

    if (matches.length === 0 || (matches.length === 1 && matches[0].toLowerCase() === q)) {
      menu.classList.add('hidden');
      return;
    }
    menu.innerHTML = matches.map((loc) => `
      <button type="button" onmousedown="pickSmartSuggestion('location', '${esc(loc)}', '')" onclick="pickSmartSuggestion('location', '${esc(loc)}', '')" class="suggest-option">
        <span class="truncate" style="font-weight: 600;">${esc(loc)}</span>
        <span class="suggest-kind-badge">Court</span>
      </button>
    `).join('');
    menu.classList.remove('hidden');
  } else {
    const matches = getKnownPlayersPool()
      .filter((p) => p.name.toLowerCase().includes(q))
      .sort((a, b) => (a.name.toLowerCase().startsWith(q) ? 0 : 1) - (b.name.toLowerCase().startsWith(q) ? 0 : 1))
      .slice(0, 4);

    if (matches.length === 0 || (matches.length === 1 && matches[0].name.toLowerCase() === q)) {
      menu.classList.add('hidden');
      return;
    }
    menu.innerHTML = matches.map((p) => `
      <button type="button" onmousedown="pickSmartSuggestion('player', '${esc(p.name)}', '${esc(p.contact)}')" onclick="pickSmartSuggestion('player', '${esc(p.name)}', '${esc(p.contact)}')" class="suggest-option">
        <span class="truncate" style="font-weight: 600;">${esc(p.name)}</span>
        <span class="suggest-kind-badge">${esc(p.contact || 'Player')}</span>
      </button>
    `).join('');
    menu.classList.remove('hidden');
  }
}

function pickSmartSuggestion(type, val, contact) {
  if (type === 'location') {
    document.getElementById('nlLocation').value = val;
    document.getElementById('locationSuggestMenu').classList.add('hidden');
  } else {
    document.getElementById('nlClient').value = val;
    if (contact && !document.getElementById('nlPlayerContact').value) {
      document.getElementById('nlPlayerContact').value = contact;
    }
    document.getElementById('playerSuggestMenu').classList.add('hidden');
  }
}

/* ==================== UNIFIED REPORTS SEARCH (COACH + PLAYER + COURT) ==================== */

function handleUnifiedReportSearch(rawVal) {
  const q = String(rawVal || '').trim();
  appState.reportQueryFilter = q;

  const clearBtn = document.getElementById('repUnifiedClearBtn');
  const menu = document.getElementById('repUnifiedSuggestMenu');
  if (clearBtn) clearBtn.classList.toggle('hidden', !q);

  if (menu) {
    const lower = q.toLowerCase();
    const visible = getVisibleLessons();
    const candidates = [];
    const seen = new Set();

    const addCand = (label, kind) => {
      const clean = String(label || '').trim();
      if (!clean) return;
      const key = `${kind}:${clean.toLowerCase()}`;
      if (seen.has(key)) return;
      if (!lower || clean.toLowerCase().includes(lower)) {
        seen.add(key);
        candidates.push({ label: clean, kind });
      }
    };

    visible.forEach((l) => {
      addCand(l.clientName, 'Player');
      if (isAdminUser()) addCand(l.coach, 'Coach');
      addCand(l.location, 'Court');
    });

    if (isAdminUser()) {
      appState.coaches.forEach((c) => addCand(c.name, 'Coach'));
    }

    const top = candidates.slice(0, 7);
    if (top.length === 0) {
      menu.classList.add('hidden');
    } else {
      menu.innerHTML = top.map((c) => `
        <button type="button" onmousedown="pickUnifiedReportFilter('${esc(c.label)}')" onclick="pickUnifiedReportFilter('${esc(c.label)}')" class="suggest-option">
          <span class="truncate" style="font-weight: 600;">${esc(c.label)}</span>
          <span class="suggest-kind-badge">${esc(c.kind)}</span>
        </button>
      `).join('');
      menu.classList.remove('hidden');
    }
  }

  renderReportsTab(true);
}

function pickUnifiedReportFilter(val) {
  const inp = document.getElementById('reportKeywordSearch');
  const menu = document.getElementById('repUnifiedSuggestMenu');
  const clearBtn = document.getElementById('repUnifiedClearBtn');
  if (inp) inp.value = val;
  appState.reportQueryFilter = val;
  if (clearBtn) clearBtn.classList.remove('hidden');
  if (menu) menu.classList.add('hidden');
  renderReportsTab(true);
}

function clearUnifiedReportSearch() {
  const inp = document.getElementById('reportKeywordSearch');
  const menu = document.getElementById('repUnifiedSuggestMenu');
  const clearBtn = document.getElementById('repUnifiedClearBtn');
  if (inp) inp.value = '';
  appState.reportQueryFilter = '';
  if (clearBtn) clearBtn.classList.add('hidden');
  if (menu) menu.classList.add('hidden');
  renderReportsTab(true);
}

/* ==================== WHATSAPP HELPERS & POST-ASSIGN MODAL ==================== */

function buildWhatsAppUrl(phone, text) {
  const num = cleanPhone(phone);
  const encoded = encodeURIComponent(text);
  return num ? `https://wa.me/${num}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

function findCoachPhone(coachEmail, coachName) {
  const found = appState.coaches.find((c) =>
    (coachEmail && String(c.email).toLowerCase() === String(coachEmail).toLowerCase()) ||
    (coachName && String(c.name).toLowerCase() === String(coachName).toLowerCase())
  );
  return found ? cleanPhone(found.phone) : '';
}

function openWhatsappForwardModal(coachName, phone, messageText) {
  if (!isAdminUser()) return;
  pushModalHistoryState();
  document.getElementById('waForwardCoachName').textContent = coachName || 'Coach';
  document.getElementById('waForwardPreviewBox').textContent = messageText;
  document.getElementById('waForwardConfirmLink').href = buildWhatsAppUrl(phone, messageText);
  document.getElementById('whatsappForwardModal').classList.remove('hidden');
}

function closeWhatsappForwardModal() {
  document.getElementById('whatsappForwardModal').classList.add('hidden');
}

/* ==================== API & SANDBOX ==================== */

function isLiveSheetsConnected() {
  return Boolean(appState.apiUrl && appState.apiUrl.startsWith('https://script.google.com/'));
}

async function apiCall(payload) {
  if (!isLiveSheetsConnected()) return simulateSandboxApi(payload);
  const res = await fetch(appState.apiUrl, {
    method: 'POST',
    redirect: 'follow',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(payload)
  });
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Error('Check Apps Script deployment ("Who has access: Anyone").');
  }
}

async function simulateSandboxApi(body) {
  await new Promise((r) => setTimeout(r, 260));
  if (!localStorage.getItem('hp_sb_v8')) {
    localStorage.setItem('hp_sb_users_v8', JSON.stringify(appState.sandboxUsers));
    localStorage.setItem('hp_sb_lessons_v8', JSON.stringify(getSandboxSeedLessons()));
    localStorage.setItem('hp_sb_notifs_v8', JSON.stringify([
      { id: 'NTF-101', targetEmail: 'ALL', targetName: 'All Coaches', title: 'Welcome to High Performance APP', meta: 'Sound & vibration alerts are active for new dispatches.', sender: 'Main Admin', unread: true }
    ]));
    localStorage.setItem('hp_sb_chat_v8', JSON.stringify([
      { id: 'M1', senderName: 'Main Admin', senderEmail: 'admin@highperf.com', role: 'ADMIN', text: 'Welcome coaches! Broadcast chat auto-updates every 15s.', createdAt: new Date().toISOString() }
    ]));
    localStorage.setItem('hp_sb_v8', '1');
  }

  const users = JSON.parse(localStorage.getItem('hp_sb_users_v8'));
  let lessons = JSON.parse(localStorage.getItem('hp_sb_lessons_v8'));
  let notifs = JSON.parse(localStorage.getItem('hp_sb_notifs_v8'));
  const chat = JSON.parse(localStorage.getItem('hp_sb_chat_v8'));

  if (body.action === 'login') {
    const idf = String(body.identifier || '').trim().toLowerCase();
    const pin = String(body.pin || '').trim();
    const u = users.find((x) => x.email.toLowerCase() === idf || x.name.toLowerCase() === idf);
    if (!u) return { ok: false, error: `No coach account matched "${body.identifier}".` };
    if (u.status === 'PENDING_SETUP' || !u.pin) return { ok: false, needsSetup: true, email: u.email, error: 'First-time PIN setup required. Tap the link below.' };
    if (u.pin.toUpperCase() !== pin.toUpperCase()) return { ok: false, error: 'Incorrect 4-character PIN. Please try again.' };
    return { ok: true, user: { id: u.id, name: u.name, email: u.email, phone: u.phone || '', role: u.role, status: u.status } };
  }

  if (body.action === 'requestReset') {
    const idf = String(body.identifier || '').trim().toLowerCase();
    const u = users.find((x) => x.email.toLowerCase() === idf || x.name.toLowerCase() === idf);
    if (!u) return { ok: false, error: 'Account not found in database.' };
    u.resetCode = '246810';
    localStorage.setItem('hp_sb_users_v8', JSON.stringify(users));
    return { ok: true, email: u.email, message: 'Sandbox verification code: 246810' };
  }

  if (body.action === 'completeReset') {
    const u = users.find((x) => x.email.toLowerCase() === body.email.toLowerCase());
    if (!u || u.resetCode !== body.code) return { ok: false, error: 'Invalid 6-digit verification code.' };
    u.pin = body.newPin.toUpperCase();
    u.status = 'ACTIVE';
    u.resetCode = '';
    localStorage.setItem('hp_sb_users_v8', JSON.stringify(users));
    return { ok: true, user: { id: u.id, name: u.name, email: u.email, phone: u.phone || '', role: u.role, status: u.status } };
  }

  if (body.action === 'getBootstrap') {
    const caller = users.find((x) => x.email.toLowerCase() === String(body.email || '').toLowerCase()) ||
      users.find((x) => x.name.toLowerCase() === String(body.name || '').toLowerCase());
    if (!caller) return { ok: false, error: 'Session user not found.' };
    const isAdmin = caller.role === 'ADMIN';
    const visLessons = isAdmin
      ? lessons
      : lessons.filter((l) => l.coachEmail.toLowerCase() === caller.email.toLowerCase() || l.coach.toLowerCase() === caller.name.toLowerCase());
    const visNotifs = notifs.filter((n) => isAdmin || n.targetEmail === 'ALL' || n.targetEmail.toLowerCase() === caller.email.toLowerCase());
    return { ok: true, lessons: visLessons, coaches: users, notifications: visNotifs, chat };
  }

  if (body.action === 'saveLesson') {
    const caller = users.find((x) => x.email.toLowerCase() === body.callerEmail.toLowerCase());
    const isAdmin = caller && caller.role === 'ADMIN';
    const l = { ...body.lesson };
    let cObj = caller;
    if (isAdmin && l.coachEmail) cObj = users.find((x) => x.email.toLowerCase() === l.coachEmail.toLowerCase()) || caller;

    const targetId = l.id || l.clientTempId;
    if (targetId && lessons.some((ex) => ex.id === targetId)) {
      lessons = lessons.map((ex) => (ex.id === targetId ? { ...ex, ...l, id: targetId, coach: cObj.name, coachEmail: cObj.email } : ex));
      l.id = targetId;
    } else {
      l.id = targetId || 'LES-' + Math.floor(300 + Math.random() * 699);
      lessons.unshift({ ...l, coach: cObj.name, coachEmail: cObj.email });
    }

    if (isAdmin) {
      notifs.unshift({
        id: 'NTF-' + Date.now(),
        targetEmail: cObj.email,
        targetName: cObj.name,
        title: `New Lesson: ${l.clientName}`,
        meta: `${l.sport} • ${l.date} at ${l.time} (${l.location})`,
        sender: caller.name,
        unread: true
      });
      localStorage.setItem('hp_sb_notifs_v8', JSON.stringify(notifs));
    }
    localStorage.setItem('hp_sb_lessons_v8', JSON.stringify(lessons));
    return { ok: true, coachPhone: cObj.phone || '', lesson: { ...l, coach: cObj.name, coachEmail: cObj.email } };
  }

  if (body.action === 'deleteLesson') {
    lessons = lessons.filter((x) => x.id !== body.lessonId);
    localStorage.setItem('hp_sb_lessons_v8', JSON.stringify(lessons));
    return { ok: true };
  }

  if (body.action === 'addCoach') {
    if (users.some((x) => x.email.toLowerCase() === body.email.toLowerCase())) return { ok: false, error: 'Email already registered.' };
    const nc = { id: 'U' + Date.now(), name: body.name, email: body.email.toLowerCase(), phone: cleanPhone(body.phone), role: 'COACH', pin: '', status: 'PENDING_SETUP', resetCode: '' };
    users.push(nc);
    localStorage.setItem('hp_sb_users_v8', JSON.stringify(users));
    return { ok: true, coach: nc };
  }

  if (body.action === 'sendNotification') {
    notifs.unshift({ id: 'NTF-' + Date.now(), targetEmail: body.targetEmail, targetName: body.targetName, title: body.title, meta: body.message, sender: body.sender, unread: true });
    localStorage.setItem('hp_sb_notifs_v8', JSON.stringify(notifs));
    return { ok: true };
  }

  if (body.action === 'markSingleNotifRead') {
    notifs = notifs.map((n) => (n.id === body.notifId ? { ...n, unread: false } : n));
    localStorage.setItem('hp_sb_notifs_v8', JSON.stringify(notifs));
    return { ok: true };
  }

  if (body.action === 'markNotifsRead') {
    notifs.forEach((n) => (n.unread = false));
    localStorage.setItem('hp_sb_notifs_v8', JSON.stringify(notifs));
    return { ok: true };
  }

  if (body.action === 'updateCredentials') {
    const u = users.find((x) => x.email.toLowerCase() === body.email.toLowerCase());
    if (!u) return { ok: false, error: 'User not found' };
    const old = u.name;
    if (body.newName) {
      u.name = body.newName;
      lessons.forEach((l) => {
        if (l.coach === old || l.coachEmail === u.email) l.coach = body.newName;
      });
      localStorage.setItem('hp_sb_lessons_v8', JSON.stringify(lessons));
    }
    if (body.newPhone !== undefined) u.phone = cleanPhone(body.newPhone);
    if (body.newPin) u.pin = body.newPin.toUpperCase();
    localStorage.setItem('hp_sb_users_v8', JSON.stringify(users));
    return { ok: true, user: { id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role } };
  }

  if (body.action === 'sendChat') {
    chat.push({ id: 'MSG-' + Date.now(), senderName: body.senderName, senderEmail: body.senderEmail, role: body.role, text: body.text, createdAt: new Date().toISOString() });
    localStorage.setItem('hp_sb_chat_v8', JSON.stringify(chat));
    return { ok: true };
  }
  if (body.action === 'getChat') return { ok: true, chat };
  return { ok: false, error: 'Unknown action' };
}

/* ==================== LOGIN & 4-CHAR AUTO-SUBMIT ==================== */

function showLoginInlineAlert(msg, type = 'error') {
  const box = document.getElementById('loginInlineAlert');
  if (!box) return;
  if (type === 'loading') {
    box.className = 'inline-alert inline-alert--loading';
    box.innerHTML = `<span class="btn-spinner"></span><span>${esc(msg)}</span>`;
  } else {
    box.className = 'inline-alert inline-alert--error shake-alert';
    box.innerHTML = `<span>⚠</span><span class="truncate">${esc(msg)}</span>`;
  }
  box.classList.remove('hidden');
}

function clearLoginInlineAlert() {
  const box = document.getElementById('loginInlineAlert');
  if (box) box.classList.add('hidden');
}

function showResetInlineAlert(msg, isError = true) {
  const box = document.getElementById('resetInlineAlert');
  if (!box) return;
  box.className = isError ? 'inline-alert inline-alert--error shake-alert' : 'inline-alert inline-alert--success';
  box.textContent = msg;
  box.classList.remove('hidden');
}

function handleLoginPinTyping(inputEl) {
  clearLoginInlineAlert();
  const cleaned = inputEl.value.replace(/[^A-Za-z0-9]/g, '').slice(0, 4);
  inputEl.value = cleaned;

  if (cleaned.length === 4 && !isSubmittingLogin) {
    const identifier = document.getElementById('loginIdentifier').value.trim();
    if (!identifier) {
      showLoginInlineAlert('Enter your username or email first.');
      document.getElementById('loginIdentifier').focus();
      return;
    }
    performPinLogin(identifier, cleaned);
  }
}

async function submitPinLogin(e) {
  e.preventDefault();
  if (isSubmittingLogin) return;
  await performPinLogin(
    document.getElementById('loginIdentifier').value.trim(),
    document.getElementById('loginPin').value.trim()
  );
}

async function performPinLogin(identifier, pin) {
  if (!identifier) {
    showLoginInlineAlert('Please enter your username or email.');
    return;
  }
  if (!PIN_REGEX.test(pin)) {
    showLoginInlineAlert('Your PIN must be 4 letters or numbers.');
    return;
  }

  isSubmittingLogin = true;
  const btn = document.getElementById('loginSubmitBtn');
  setButtonBusy(btn, true, 'Signing in...');
  showLoginInlineAlert('Verifying your PIN...', 'loading');

  try {
    const res = await apiCall({ action: 'login', identifier, pin });
    if (!res.ok) {
      showLoginInlineAlert(res.error || 'Incorrect PIN.');
      document.getElementById('loginPin').select();
      if (res.needsSetup) document.getElementById('resetIdentifierInput').value = res.email || identifier;
      return;
    }
    clearLoginInlineAlert();
    completeSessionLogin(res.user);
  } catch (err) {
    showLoginInlineAlert(err.message || 'Unable to connect to database.');
  } finally {
    isSubmittingLogin = false;
    setButtonBusy(btn, false);
  }
}

function completeSessionLogin(user) {
  appState.currentUser = user;
  localStorage.setItem('hp_session_user', JSON.stringify(user));
  document.getElementById('authGateScreen').classList.add('hidden');
  document.getElementById('authenticatedApp').classList.remove('hidden');

  renderedHomeSig = '';
  renderedReportsSig = '';
  renderedChatSig = '';
  hasCompletedInitialSync = false;
  appState.hasLoadedOnce = false;

  const requestedTab = new URLSearchParams(window.location.search).get('tab');
  const initialTab = ['home', 'new', 'chat', 'reports', 'profile'].includes(requestedTab) ? requestedTab : 'home';

  tabHistoryStack = [initialTab];
  history.replaceState({ tab: initialTab }, '');

  configureRoleUI();
  setReportPreset('month');

  const hadCache = restoreBootstrapSnapshot();
  if (hadCache) {
    appState.hasLoadedOnce = true;
    populateSelectDropdowns();
    renderNotifications();
    renderHomeTab(true);
    renderReportsTab(true);
    renderBroadcastChat(true);
    renderAdminRoster();
  } else {
    renderHomeLoadingState();
  }

  suppressHistoryPush = true;
  switchTab(initialTab);
  suppressHistoryPush = false;

  updateNetworkBanner();
  refreshFromDatabase(false, hadCache);

  if (autoRefreshTimer) clearInterval(autoRefreshTimer);
  autoRefreshTimer = setInterval(() => {
    if (!document.hidden && appState.currentUser && navigator.onLine) {
      refreshFromDatabase(false, true);
    }
  }, 15000);
}

function signOutUser() {
  appState.currentUser = null;
  localStorage.removeItem('hp_session_user');
  if (autoRefreshTimer) clearInterval(autoRefreshTimer);
  lastDataFingerprint = '';
  hasCompletedInitialSync = false;
  appState.hasLoadedOnce = false;
  renderedHomeSig = '';
  renderedReportsSig = '';
  renderedChatSig = '';
  document.getElementById('loginPin').value = '';
  clearLoginInlineAlert();
  document.getElementById('authenticatedApp').classList.add('hidden');
  document.getElementById('authGateScreen').classList.remove('hidden');
}

/* ==================== BIOMETRICS ==================== */

async function enrollBiometricsForCurrentUser() {
  if (!window.PublicKeyCredential) {
    showToast('HTTPS Required', 'Biometrics require HTTPS on a supported device.');
    return;
  }
  const btn = document.getElementById('enrollBiometricBtn');
  setButtonBusy(btn, true, 'Linking...');
  try {
    const u = appState.currentUser;
    const cred = await navigator.credentials.create({
      publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        rp: { name: 'High Performance APP' },
        user: { id: new TextEncoder().encode(u.email), name: u.email, displayName: u.name },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required' },
        timeout: 60000
      }
    });
    const rawId = btoa(String.fromCharCode(...new Uint8Array(cred.rawId)));
    localStorage.setItem('hp_biometric_cred', JSON.stringify({ credId: rawId, user: u }));
    setButtonBusy(btn, false);
    syncBiometricUI();
    showToast('Biometrics Enabled');
  } catch (e) {
    setButtonBusy(btn, false);
    showToast('Canceled', 'Device screen lock must be active.');
  }
}

async function loginWithBiometrics() {
  const saved = localStorage.getItem('hp_biometric_cred');
  if (!saved) {
    showLoginInlineAlert('Sign in once with your PIN, then enable Biometrics in Profile.');
    return;
  }
  try {
    showLoginInlineAlert('Waiting for biometrics...', 'loading');
    const parsed = JSON.parse(saved);
    const idBytes = Uint8Array.from(atob(parsed.credId), (c) => c.charCodeAt(0));
    await navigator.credentials.get({
      publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        allowCredentials: [{ id: idBytes, type: 'public-key' }],
        userVerification: 'required'
      }
    });
    clearLoginInlineAlert();
    completeSessionLogin(parsed.user);
  } catch (e) {
    showLoginInlineAlert('Biometric check canceled. Enter your 4-character PIN.');
  }
}

function syncBiometricUI() {
  const saved = localStorage.getItem('hp_biometric_cred');
  const btn = document.getElementById('enrollBiometricBtn');
  if (!btn || !appState.currentUser) return;
  try {
    const parsed = saved ? JSON.parse(saved) : null;
    btn.textContent = parsed && parsed.user && parsed.user.email === appState.currentUser.email ? 'Enabled ✓' : 'Enable';
  } catch (e) {
    btn.textContent = 'Enable';
  }
}

/* ==================== PIN RESET MODAL ==================== */

function openResetModal() {
  pushModalHistoryState();
  document.getElementById('resetInlineAlert').classList.add('hidden');
  document.getElementById('resetStep1Form').classList.remove('hidden');
  document.getElementById('resetStep2Form').classList.add('hidden');
  document.getElementById('resetPasswordModal').classList.remove('hidden');
}

function closeResetModal() {
  document.getElementById('resetPasswordModal').classList.add('hidden');
}

async function submitResetRequest(e) {
  e.preventDefault();
  document.getElementById('resetInlineAlert').classList.add('hidden');
  const identifier = document.getElementById('resetIdentifierInput').value.trim();
  const btn = document.getElementById('resetStep1Btn');
  setButtonBusy(btn, true, 'Sending code...');
  try {
    const res = await apiCall({ action: 'requestReset', identifier });
    if (!res.ok) {
      showResetInlineAlert(res.error);
      return;
    }
    document.getElementById('resetResolvedEmail').value = res.email;
    document.getElementById('resetStep1Form').classList.add('hidden');
    document.getElementById('resetStep2Form').classList.remove('hidden');
    document.getElementById('resetCodeSentNotice').textContent = res.message;
  } catch (err) {
    showResetInlineAlert(err.message);
  } finally {
    setButtonBusy(btn, false);
  }
}

async function submitResetCompletion(e) {
  e.preventDefault();
  document.getElementById('resetInlineAlert').classList.add('hidden');
  const email = document.getElementById('resetResolvedEmail').value;
  const code = document.getElementById('resetCodeInput').value.trim();
  const newPin = document.getElementById('resetNewPinInput').value.trim();
  if (!PIN_REGEX.test(newPin)) {
    showResetInlineAlert('Choose a 4-character PIN.');
    return;
  }
  const btn = document.getElementById('resetStep2Btn');
  setButtonBusy(btn, true, 'Saving PIN...');
  try {
    const res = await apiCall({ action: 'completeReset', email, code, newPin });
    if (!res.ok) {
      showResetInlineAlert(res.error);
      return;
    }
    closeResetModal();
    completeSessionLogin(res.user);
  } catch (err) {
    showResetInlineAlert(err.message);
  } finally {
    setButtonBusy(btn, false);
  }
}

/* ==================== DATA SYNC & LOADING STATE ==================== */

function renderHomeLoadingState() {
  document.getElementById('homeHeadline').textContent = 'Loading your schedule...';
  document.getElementById('upNextHeroWrapper').innerHTML = `
    <div class="premium-card form-stack">
      <div class="card-header-row">
        <span class="loading-status-chip">
          <span class="btn-spinner"></span>
          <span>Loading your schedule...</span>
        </span>
        <div class="skeleton" style="width: 72px; height: 24px;"></div>
      </div>
      <div class="skeleton" style="width: 74%; height: 26px;"></div>
      <div class="skeleton skeleton-box" style="width: 100%; height: 74px;"></div>
    </div>
  `;
  document.getElementById('homeSummaryGraphStage').innerHTML = `<div class="skeleton skeleton-box" style="width: 100%; height: 108px;"></div>`;
  document.getElementById('homeLessonLogList').innerHTML = `
    <div class="session-row" style="pointer-events: none;">
      <div style="flex: 1; display: flex; flex-direction: column; gap: 8px;">
        <div class="skeleton" style="width: 58%; height: 18px;"></div>
        <div class="skeleton" style="width: 42%; height: 14px;"></div>
      </div>
      <div class="skeleton" style="width: 68px; height: 28px;"></div>
    </div>
  `;
}

function computeDataFingerprint(res, localReadSet) {
  const lPart = (res.lessons || []).map((l) => `${l.id}:${l.date}:${l.time}:${l.coach}:${l.location}:${l.duration}:${l.clientName}`).join('|');
  const nPart = (res.notifications || []).map((n) => `${n.id}:${localReadSet.has(String(n.id)) ? '0' : n.unread}`).join('|');
  const cPart = (res.chat || []).map((m) => m.id).join('|');
  const uPart = (res.coaches || []).map((c) => `${c.email}:${c.name}:${c.phone}`).join('|');
  return `${lPart}##${nPart}##${cPart}##${uPart}`;
}

async function refreshFromDatabase(manual = false, silentBackground = false) {
  if (!appState.currentUser) return;
  if (silentBackground && (isAutoSyncing || appState.isLoading)) return;

  const spin = document.getElementById('syncSpinIcon');
  if (silentBackground) {
    isAutoSyncing = true;
  } else {
    appState.isLoading = true;
    if (spin) spin.classList.add('animate-spin');
    if (!appState.hasLoadedOnce && !manual) renderHomeLoadingState();
  }

  try {
    const res = await apiCall({
      action: 'getBootstrap',
      email: appState.currentUser.email,
      name: appState.currentUser.name
    });
    appState.isLoading = false;
    appState.hasLoadedOnce = true;

    if (!res.ok) {
      if (!silentBackground) {
        showToast('Database Notice', res.error || 'Could not load records');
        renderHomeTab(true);
        renderReportsTab(true);
      }
      return;
    }

    const localReadSet = getLocalReadNotifSet();
    const nextFingerprint = computeDataFingerprint(res, localReadSet);
    const hasNewChanges = nextFingerprint !== lastDataFingerprint;

    const nowTimeStr = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });
    const syncLbl = document.getElementById('lastSyncedLabel');
    if (syncLbl) syncLbl.textContent = `Auto-sync (15s) • Updated ${nowTimeStr}`;

    if (silentBackground && !hasNewChanges && hasCompletedInitialSync) {
      return;
    }

    const prevLessonIds = new Set(appState.lessons.map((l) => String(l.id)));
    const prevUnreadNotifIds = new Set(appState.notifications.filter((n) => n.unread).map((n) => String(n.id)));
    const prevChatIds = new Set(appState.chat.map((m) => String(m.id)));
    const myEmailLower = appState.currentUser.email.toLowerCase();

    const incomingLessons = Array.isArray(res.lessons) ? res.lessons : [];
    const incomingNotifs = (Array.isArray(res.notifications) ? res.notifications : []).map((n) => ({
      ...n,
      unread: localReadSet.has(String(n.id)) ? false : Boolean(n.unread)
    }));
    const incomingChat = Array.isArray(res.chat) ? res.chat : [];

    if (hasCompletedInitialSync && !manual) {
      const addedLessons = incomingLessons.filter((l) => !prevLessonIds.has(String(l.id)));
      const addedUnreadNotifs = incomingNotifs.filter((n) => n.unread && !prevUnreadNotifIds.has(String(n.id)));
      const addedRemoteChats = incomingChat.filter((m) =>
        !prevChatIds.has(String(m.id)) &&
        String(m.id) !== 'TMP' &&
        String(m.senderEmail || '').toLowerCase() !== myEmailLower
      );

      if (addedLessons.length > 0) {
        const first = addedLessons[0];
        notifyIncomingAlert('New Lesson Assigned', `${first.clientName} • ${formatShortDate(first.date)} ${formatTime12(first.time)}`);
      } else if (addedUnreadNotifs.length > 0) {
        notifyIncomingAlert(addedUnreadNotifs[0].title, addedUnreadNotifs[0].meta);
      } else if (addedRemoteChats.length > 0) {
        const lastMsg = addedRemoteChats[addedRemoteChats.length - 1];
        notifyIncomingAlert(`Message from ${lastMsg.senderName}`, lastMsg.text);
      }
    }

    lastDataFingerprint = nextFingerprint;
    hasCompletedInitialSync = true;

    const prevChatLen = appState.chat.length;
    appState.lessons = incomingLessons;
    appState.coaches = Array.isArray(res.coaches) ? res.coaches : [];
    appState.notifications = incomingNotifs;
    appState.chat = incomingChat;

    saveBootstrapSnapshot();
    updateNetworkBanner();

    if (appState.activeTab === 'chat') {
      appState.lastSeenChatCount = appState.chat.length;
    } else if (prevChatLen > 0 && appState.chat.length > appState.lastSeenChatCount) {
      document.getElementById('navChatBadge').classList.remove('hidden');
    } else if (prevChatLen === 0) {
      appState.lastSeenChatCount = appState.chat.length;
    }

    const assignSel = document.getElementById('nlAssignedCoach');
    const prevAssignVal = assignSel ? assignSel.value : '';
    populateSelectDropdowns();
    if (assignSel && prevAssignVal) {
      const exists = Array.from(assignSel.options).some((o) => o.value === prevAssignVal);
      if (exists) assignSel.value = prevAssignVal;
    }

    renderNotifications();
    renderHomeTab(false);
    renderReportsTab(false);
    renderBroadcastChat(false);
    renderAdminRoster();

    if (manual) showToast('Synced', `${appState.lessons.length} sessions up to date.`);
  } catch (err) {
    appState.isLoading = false;
    appState.hasLoadedOnce = true;
    updateNetworkBanner();
    if (!silentBackground) {
      renderHomeTab(true);
      renderReportsTab(true);
      showToast('Showing Cached Data', navigator.onLine ? err.message : 'Device is offline.');
    }
  } finally {
    appState.isLoading = false;
    isAutoSyncing = false;
    if (spin) spin.classList.remove('animate-spin');
  }
}

function isAdminUser() {
  return appState.currentUser && String(appState.currentUser.role).toUpperCase() === 'ADMIN';
}

function getVisibleLessons() {
  if (!appState.currentUser) return [];
  if (isAdminUser()) return appState.lessons;
  const em = String(appState.currentUser.email || '').toLowerCase();
  const nm = String(appState.currentUser.name || '').toLowerCase();
  return appState.lessons.filter((l) =>
    String(l.coachEmail || '').toLowerCase() === em ||
    String(l.coach || '').toLowerCase() === nm
  );
}

function configureRoleUI() {
  const admin = isAdminUser();
  const u = appState.currentUser;
  document.getElementById('greetingUsername').textContent = u.name;
  document.getElementById('headerInlineRole').textContent = admin ? 'ADMIN' : 'COACH';
  document.getElementById('homeHoursTitle').textContent = admin ? 'Coaching Hours Overview' : 'Work Hours Summary';
  document.getElementById('navNewLabel').textContent = admin ? 'Assign' : 'Log';

  document.getElementById('adminAssignCoachWrap').classList.toggle('hidden', !admin);
  document.getElementById('adminExtraFieldsWrap').classList.toggle('hidden', !admin);
  document.getElementById('popoverSendAlertBtn').classList.toggle('hidden', !admin);
  document.getElementById('adminNotifyCoachCard').classList.toggle('hidden', !admin);
  document.getElementById('adminAddCoachCard').classList.toggle('hidden', !admin);
  document.getElementById('adminCoachLeaderboardCard').classList.toggle('hidden', !admin);

  const dbWrap = document.getElementById('adminDbSettingsWrap');
  if (dbWrap) dbWrap.classList.toggle('hidden', !admin);

  document.getElementById('repUnifiedSearchLabel').textContent = admin
    ? 'Filter by Player, Coach, or Court'
    : 'Filter by Player or Court';
  document.getElementById('reportKeywordSearch').placeholder = admin
    ? 'Search player, coach, or court...'
    : 'Search player or court...';

  document.getElementById('reportsScopeEyebrow').textContent = admin ? 'All Coaches' : `${u.name}'s Statement`;

  document.getElementById('profileDisplayName').textContent = u.name;
  document.getElementById('profileEmailLabel').textContent = u.email;
  document.getElementById('profileRoleText').textContent = admin ? 'TENNIS & PADEL — ADMIN' : 'TENNIS & PADEL — COACH';
  document.getElementById('profNameInput').value = u.name;
  document.getElementById('profPhoneInput').value = u.phone || '';
  document.getElementById('profileAvatarInitials').textContent = u.name.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase() || 'HP';

  syncAlertSwitchesUI();
  syncInstallVisibility();
  resetLessonFormMode();
  syncBiometricUI();
}

function populateSelectDropdowns() {
  const list = appState.coaches.length ? appState.coaches : [appState.currentUser];
  document.getElementById('nlAssignedCoach').innerHTML = list
    .map((c) => `<option value="${esc(c.email)}" data-name="${esc(c.name)}" data-phone="${esc(c.phone || '')}">${esc(c.name)}</option>`)
    .join('');
}

/* ==================== HOME TAB RENDERING ==================== */

function setMetricText(id, val, dec = 0, suf = '') {
  const el = document.getElementById(id);
  if (!el) return;
  el.textContent = (dec > 0 ? val.toFixed(dec) : Math.round(val)) + suf;
}

function renderHomeTab(forceRender = false) {
  if (appState.isLoading && !appState.hasLoadedOnce && appState.lessons.length === 0) {
    renderHomeLoadingState();
    return;
  }

  const roleLessons = getVisibleLessons();
  const homeSig = JSON.stringify({
    ids: roleLessons.map((l) => `${l.id}:${l.date}:${l.time}:${l.duration}:${l.location}:${l.coach}:${l.clientName}`),
    mode: appState.homeChartMode,
    exp: appState.homeLogExpanded,
    selDay: appState.selectedHomeDayIso,
    theme: appState.theme,
    role: isAdminUser()
  });

  if (!forceRender && homeSig === renderedHomeSig) return;
  renderedHomeSig = homeSig;

  const today = getTodayIso();
  const upcoming = roleLessons
    .filter((l) => !l.date || l.date >= today)
    .sort((a, b) => `${a.date}T${a.time}`.localeCompare(`${b.date}T${b.time}`));

  const headlineEl = document.getElementById('homeHeadline');
  const heroWrap = document.getElementById('upNextHeroWrapper');

  if (upcoming.length === 0) {
    headlineEl.textContent = roleLessons.length > 0 ? 'All scheduled sessions completed' : 'No sessions scheduled yet';
    heroWrap.innerHTML = `
      <div class="premium-card empty-state-card">
        <div class="empty-state-icon">
          <svg width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true">
            <rect x="3" y="4" width="18" height="18" rx="3" />
            <path d="M16 2v4M8 2v4M3 10h18" />
          </svg>
        </div>
        <p class="card-title">No upcoming sessions</p>
        <p class="card-subtitle">Tap ${isAdminUser() ? 'Assign' : 'Log'} below to schedule a Tennis or Padel court session.</p>
      </div>
    `;
  } else {
    headlineEl.textContent = upcoming.length === 1 ? '1 upcoming session' : `${upcoming.length} upcoming sessions`;
    const u = upcoming[0];
    const isPadel = u.sport === 'PADEL';
    const sportLabel = formatSportName(u.sport);

    heroWrap.innerHTML = `
      <div onclick="openLessonDetail('${esc(u.id)}')" role="button" tabindex="0" class="upnext-card">
        <div class="upnext-card__top">
          <span class="upnext-status-pill">
            <span class="live-pulse-dot"></span>
            <span>UP NEXT</span>
          </span>
          <div class="upnext-card__badges">
            ${isAdminUser() ? `<span class="hero-coach-chip">${esc(u.coach)}</span>` : ''}
            <span class="sport-tag ${isPadel ? 'sport-tag--hero-padel' : 'sport-tag--hero-tennis'}">${esc(sportLabel)}</span>
          </div>
        </div>

        <div class="upnext-card__body">
          <h2 class="upnext-card__player">${esc(u.clientName)}</h2>
          <p class="upnext-card__format">${esc(u.sessionType || `${sportLabel} Session`)} &bull; ${u.duration} mins</p>
        </div>

        <div class="upnext-meta-tray tabular-nums">
          <div class="upnext-meta-item">
            <p class="upnext-meta-label">Date</p>
            <p class="upnext-meta-value">${formatShortDate(u.date)}</p>
          </div>
          <div class="upnext-meta-item">
            <p class="upnext-meta-label">Start Time</p>
            <p class="upnext-meta-value">${formatTime12(u.time)}</p>
          </div>
          <div class="upnext-meta-item upnext-meta-item--full">
            <span class="upnext-meta-label">Court</span>
            <span class="upnext-meta-value truncate">${esc(u.location)}</span>
          </div>
        </div>

        <div class="upnext-card__brief">
          <span class="truncate">${u.instructions ? esc(u.instructions) : 'Tap for court brief &amp; actions'}</span>
          <span style="font-weight: 700; flex-shrink: 0;">Details →</span>
        </div>
      </div>
    `;
  }

  renderHomeSummaryGraph();

  const sorted = [...roleLessons].sort((a, b) => `${b.date}T${b.time}`.localeCompare(`${a.date}T${a.time}`));
  const vis = appState.homeLogExpanded ? sorted : sorted.slice(0, 5);
  const btn = document.getElementById('viewAllLogBtn');
  btn.classList.toggle('hidden', sorted.length <= 5);
  btn.textContent = appState.homeLogExpanded ? 'Show Less' : `View All (${sorted.length})`;

  document.getElementById('homeLessonLogList').innerHTML = vis.length === 0
    ? `<p class="card-subtitle" style="text-align: center; padding: var(--space-3) 0;">No lessons logged yet.</p>`
    : vis.map((item) => {
        const isPadel = item.sport === 'PADEL';
        const sportLabel = formatSportName(item.sport);
        return `
          <div onclick="openLessonDetail('${esc(item.id)}')" role="button" tabindex="0" class="session-row">
            <div class="session-row__main">
              <div class="session-row__top">
                <p class="session-row__client truncate">${esc(item.clientName)}</p>
                <span class="sport-tag ${isPadel ? 'sport-tag--padel' : 'sport-tag--tennis'}">${esc(sportLabel)}</span>
              </div>
              <p class="session-row__meta truncate">${esc(item.location)}${isAdminUser() ? ` &bull; ${esc(item.coach)}` : ''}</p>
            </div>
            <div class="session-row__time tabular-nums">
              <p class="session-row__clock">${formatTime12(item.time)}</p>
              <p class="session-row__date">${formatShortDate(item.date)}</p>
            </div>
          </div>
        `;
      }).join('');
}

function setHomeChartMode(mode) {
  appState.homeChartMode = mode;
  document.getElementById('homeChartMode_activity').setAttribute('data-active', mode === 'activity' ? 'true' : 'false');
  document.getElementById('homeChartMode_split').setAttribute('data-active', mode === 'split' ? 'true' : 'false');
  renderHomeTab(true);
}

function renderHomeSummaryGraph() {
  const roleLessons = getVisibleLessons();
  const today = getTodayIso();
  const total = roleLessons.length;
  const hrs = roleLessons.reduce((s, l) => s + Number(l.duration || 60), 0) / 60;
  const upCnt = roleLessons.filter((l) => l.date >= today).length;

  setMetricText('homeSumSessions', total, 0, '');
  setMetricText('homeSumHours', hrs, 1, 'h');
  setMetricText('homeSumUpcoming', upCnt, 0, '');

  const stage = document.getElementById('homeSummaryGraphStage');
  if (appState.homeChartMode === 'split') {
    const tHrs = roleLessons.filter((l) => l.sport === 'TENNIS').reduce((s, l) => s + Number(l.duration || 60), 0) / 60;
    const pHrs = Math.max(0, hrs - tHrs);
    const tPct = hrs > 0 ? Math.round((tHrs / hrs) * 100) : 50;
    const pPct = hrs > 0 ? 100 - tPct : 50;

    stage.innerHTML = `
      <div class="sport-mix-box">
        <div class="sport-mix-track">
          <div class="sport-mix-seg sport-mix-seg--tennis" style="width: ${Math.max(tPct, 6)}%;"></div>
          <div class="sport-mix-seg sport-mix-seg--padel" style="width: ${Math.max(pPct, 6)}%;"></div>
        </div>
        <div class="sport-mix-legend tabular-nums">
          <span style="color: var(--accent-text);">Tennis: ${tHrs.toFixed(1)}h (${tPct}%)</span>
          <span style="color: var(--status-danger);">Padel: ${pHrs.toFixed(1)}h (${pPct}%)</span>
        </div>
      </div>
    `;
    return;
  }

  const days = [-4, -3, -2, -1, 0, 1, 2].map((off) => {
    const iso = shiftIsoDate(off);
    const dt = new Date();
    dt.setDate(dt.getDate() + off);
    const items = roleLessons.filter((l) => l.date === iso);
    return {
      date: iso,
      label: off === 0 ? 'Today' : dt.toLocaleDateString('en-US', { weekday: 'short' }),
      isToday: off === 0,
      count: items.length,
      hours: items.reduce((s, l) => s + Number(l.duration || 60), 0) / 60
    };
  });
  window.__homePts = days;
  const maxH = Math.max(1.5, ...days.map((d) => d.hours));

  stage.innerHTML = `
    <div class="weekly-bars-grid" role="group" aria-label="7-Day Hours Bars">
      ${days.map((d, idx) => {
        const pct = d.hours > 0 ? Math.max(14, Math.round((d.hours / maxH) * 100)) : 0;
        const selected = appState.selectedHomeDayIso === d.date;
        return `
          <button
            type="button"
            data-today="${d.isToday ? 'true' : 'false'}"
            data-selected="${selected ? 'true' : 'false'}"
            onclick="inspectHomePoint(${idx})"
            class="day-bar-btn tabular-nums"
          >
            <span class="day-bar-btn__hrs">${d.hours > 0 ? `${d.hours.toFixed(1)}h` : '—'}</span>
            <span class="day-bar-btn__track">
              ${pct > 0 ? `<span class="day-bar-btn__fill" style="height: ${pct}%;"></span>` : ''}
            </span>
            <span class="day-bar-btn__label">${esc(d.label)}</span>
          </button>
        `;
      }).join('')}
    </div>
  `;
}

function inspectHomePoint(idx) {
  const d = (window.__homePts || [])[idx];
  if (!d) return;
  appState.selectedHomeDayIso = d.date;
  renderHomeSummaryGraph();
  document.getElementById('homeGraphTooltip').innerHTML = `
    <strong style="color: var(--text-primary);">${esc(d.label)} (${esc(d.date)})</strong>
    <span style="color: var(--accent-text); font-weight: 700;">${d.hours.toFixed(1)} hrs &bull; ${d.count} session${d.count === 1 ? '' : 's'}</span>
  `;
}

function toggleHomeLogExpand() {
  appState.homeLogExpanded = !appState.homeLogExpanded;
  renderHomeTab(true);
}

/* ==================== LESSON DETAIL & CRUD ==================== */

function openLessonDetail(id) {
  const item = getVisibleLessons().find((l) => l.id === id);
  if (!item) return;
  pushModalHistoryState();

  const isPadel = item.sport === 'PADEL';
  const sportLabel = formatSportName(item.sport);
  const coachPhone = findCoachPhone(item.coachEmail, item.coach);
  const waText = `*High Performance Lesson*\nHi ${item.coach}, ${sportLabel} session with *${item.clientName}*\nDate: ${formatShortDate(item.date)} at ${formatTime12(item.time)} (${item.duration}m)\nCourt: ${item.location}${item.instructions ? '\nNotes: ' + item.instructions : ''}`;
  const waHref = buildWhatsAppUrl(coachPhone, waText);

  document.getElementById('lessonDetailBody').innerHTML = `
    <div class="sheet-header">
      <span class="sport-tag ${isPadel ? 'sport-tag--hero-padel' : 'sport-tag--hero-tennis'}" style="background: ${isPadel ? 'var(--status-danger)' : 'var(--accent-primary)'}; color: #fff;">${esc(sportLabel)}</span>
      <button type="button" onclick="closeLessonDetail()" aria-label="Close session details" class="icon-btn">✕</button>
    </div>

    <div>
      <h3 class="card-title" style="font-size: 1.25rem;">${esc(item.clientName)}</h3>
      <p class="card-subtitle" style="color: var(--accent-text); font-weight: 600;">Coach ${esc(item.coach)}${item.sessionType ? ` &bull; ${esc(item.sessionType)}` : ''}</p>
    </div>

    <div class="sheet-inset-box field-row-2 tabular-nums">
      <div>
        <p class="eyebrow">Date &amp; Time</p>
        <p style="font-weight: 700; margin-top: 3px;">${formatShortDate(item.date)} &bull; ${formatTime12(item.time)}</p>
      </div>
      <div>
        <p class="eyebrow">Court &amp; Duration</p>
        <p style="font-weight: 700; margin-top: 3px;">${esc(item.location)} (${item.duration}m)</p>
      </div>
    </div>

    ${item.instructions ? `
      <div class="sheet-inset-box selectable-text">
        <p class="eyebrow">Coaching Brief</p>
        <p style="margin-top: 4px;">${esc(item.instructions)}</p>
      </div>
    ` : ''}

    ${isAdminUser() ? `
      <div class="form-stack" style="gap: var(--space-1);">
        <a href="${waHref}" target="_blank" rel="noopener" class="btn btn--whatsapp btn--full" style="text-decoration: none;">
          Forward to WhatsApp
        </a>
        <div class="btn-row">
          <button type="button" onclick="startAdminEditLesson('${esc(item.id)}')" class="btn btn--primary" style="flex: 1;">Edit Lesson</button>
          <button type="button" onclick="handleAdminDeleteLesson('${esc(item.id)}', this)" class="btn btn--danger-soft">Delete</button>
        </div>
      </div>
    ` : ''}
  `;
  document.getElementById('lessonDetailModal').classList.remove('hidden');
}

function closeLessonDetail() {
  document.getElementById('lessonDetailModal').classList.add('hidden');
}

function startAdminEditLesson(id) {
  const item = appState.lessons.find((l) => l.id === id);
  if (!item) return;
  closeLessonDetail();
  switchTab('new');
  document.getElementById('editingLessonId').value = item.id;
  document.getElementById('newTabTitle').textContent = 'Edit Lesson';
  document.getElementById('newLessonSubmitText').textContent = 'Update Lesson';
  document.getElementById('cancelEditLessonBtn').classList.remove('hidden');
  selectFormSport(item.sport);
  document.getElementById('nlClient').value = item.clientName;
  document.getElementById('nlPlayerContact').value = item.playerContact || '';
  document.getElementById('nlLocation').value = item.location;
  document.getElementById('nlDate').value = item.date;
  document.getElementById('nlTime').value = item.time;
  selectDurationChip(Number(item.duration || 60));
  const sel = document.getElementById('nlAssignedCoach');
  const opt = Array.from(sel.options).find((o) => o.value.toLowerCase() === String(item.coachEmail || '').toLowerCase());
  if (opt) sel.value = opt.value;
  document.getElementById('nlFormat').value = item.sessionType || '1-on-1 Private';
  document.getElementById('nlInstructions').value = item.instructions || '';
}

function resetLessonFormMode() {
  const admin = isAdminUser();
  document.getElementById('editingLessonId').value = '';
  document.getElementById('cancelEditLessonBtn').classList.add('hidden');
  document.getElementById('newTabEyebrow').textContent = admin ? 'Admin Dispatch' : 'Coach Logbook';
  document.getElementById('newTabTitle').textContent = admin ? 'Assign Lesson' : 'Log Session';
  document.getElementById('newLessonSubmitText').textContent = admin ? 'Assign Lesson' : 'Log Session';
  document.getElementById('nlClient').value = '';
  document.getElementById('nlPlayerContact').value = '';
  document.getElementById('nlLocation').value = '';
  document.getElementById('nlInstructions').value = '';
  document.getElementById('nlDate').value = getTodayIso();
}

async function handleAdminDeleteLesson(lessonId, btnEl) {
  setButtonBusy(btnEl, true, 'Deleting...');
  try {
    const res = await apiCall({ action: 'deleteLesson', callerEmail: appState.currentUser.email, lessonId });
    if (!res.ok) {
      showToast('Error', res.error);
      return;
    }
    closeLessonDetail();
    showToast('Lesson Deleted');
    refreshFromDatabase(false, false);
  } finally {
    setButtonBusy(btnEl, false);
  }
}

function selectFormSport(sport) {
  appState.formSport = sport;
  document.getElementById('sportBtnTennis').setAttribute('data-active', sport === 'TENNIS' ? 'true' : 'false');
  document.getElementById('sportBtnPadel').setAttribute('data-active', sport === 'PADEL' ? 'true' : 'false');
}

function selectDurationChip(mins) {
  appState.formDuration = mins;
  document.getElementById('durationReadoutLabel').textContent = `${mins} mins`;
  document.querySelectorAll('.dur-chip').forEach((b) => {
    b.setAttribute('data-active', Number(b.dataset.dur) === mins ? 'true' : 'false');
  });
}

async function submitLessonForm(e) {
  e.preventDefault();
  const admin = isAdminUser();
  const editingId = document.getElementById('editingLessonId').value;
  const sel = document.getElementById('nlAssignedCoach');
  const opt = sel.options[sel.selectedIndex];

  const coachName = admin && opt ? opt.dataset.name : appState.currentUser.name;
  const coachEmail = admin && opt ? opt.value : appState.currentUser.email;
  const coachPhone = admin && opt ? opt.dataset.phone : '';
  const clientTempId = editingId ? '' : `TMP-${Date.now()}-${Math.floor(100 + Math.random() * 899)}`;

  const lessonPayload = {
    id: editingId || '',
    clientTempId,
    sport: appState.formSport,
    clientName: document.getElementById('nlClient').value.trim(),
    playerContact: document.getElementById('nlPlayerContact').value.trim(),
    location: document.getElementById('nlLocation').value.trim(),
    date: document.getElementById('nlDate').value,
    time: document.getElementById('nlTime').value,
    duration: appState.formDuration,
    coachEmail,
    coach: coachName,
    sessionType: admin ? document.getElementById('nlFormat').value : '',
    instructions: admin ? document.getElementById('nlInstructions').value.trim() : ''
  };

  const requestPayload = {
    action: 'saveLesson',
    callerEmail: appState.currentUser.email,
    lesson: lessonPayload
  };

  const btn = document.getElementById('newLessonSubmitBtn');
  setButtonBusy(btn, true, editingId ? 'Updating...' : (admin ? 'Assigning...' : 'Saving...'));

  const sportLabel = formatSportName(lessonPayload.sport);
  const waMsg = `*High Performance — ${editingId ? 'Updated' : 'New'} ${sportLabel} Lesson*\nHi ${coachName}, session assigned:\nPlayer: *${lessonPayload.clientName}*\nDate: ${formatShortDate(lessonPayload.date)} at ${formatTime12(lessonPayload.time)} (${lessonPayload.duration}m)\nCourt: ${lessonPayload.location}${lessonPayload.instructions ? '\nBrief: ' + lessonPayload.instructions : ''}`;

  try {
    const res = await apiCall(requestPayload);
    if (!res.ok) {
      showToast('Save Failed', res.error);
      return;
    }

    setButtonBusy(btn, false);
    resetLessonFormMode();
    switchTab('home');
    showToast(editingId ? 'Lesson Updated' : (admin ? 'Lesson Assigned' : 'Session Logged'));

    if (admin) {
      openWhatsappForwardModal(coachName, res.coachPhone || coachPhone, waMsg);
    }

    await refreshFromDatabase(false, false);
  } catch (err) {
    if (!editingId) {
      enqueueOfflineLesson(requestPayload);
      appState.lessons.unshift({ ...lessonPayload, id: clientTempId });
      saveBootstrapSnapshot();
      setButtonBusy(btn, false);
      resetLessonFormMode();
      switchTab('home');
      showToast('Saved Offline', 'Will sync automatically when back online.');
      if (admin) openWhatsappForwardModal(coachName, coachPhone, waMsg);
    } else {
      showToast('Update Failed', err.message);
    }
  } finally {
    setButtonBusy(btn, false);
  }
}

/* ==================== BROADCAST CHAT ==================== */

function renderBroadcastChat(forceRender = false) {
  const box = document.getElementById('broadcastChatStream');
  if (!box) return;
  const chatSig = appState.chat.map((m) => `${m.id}:${m.text}`).join('|');
  if (!forceRender && chatSig === renderedChatSig) return;
  renderedChatSig = chatSig;

  const myEmail = appState.currentUser ? appState.currentUser.email.toLowerCase() : '';
  box.innerHTML = appState.chat.length === 0
    ? `<p class="card-subtitle" style="text-align: center; padding: var(--space-4) 0;">No broadcast messages yet.</p>`
    : appState.chat.map((m) => {
        const me = String(m.senderEmail || '').toLowerCase() === myEmail;
        const tm = m.createdAt ? new Date(m.createdAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
        return me
          ? `<div class="chat-msg chat-msg--mine"><div class="chat-bubble">${esc(m.text)}</div><span class="chat-meta">You &bull; ${esc(tm)}</span></div>`
          : `<div class="chat-msg chat-msg--theirs"><span class="chat-meta">${esc(m.senderName)} &bull; ${esc(tm)}</span><div class="chat-bubble">${esc(m.text)}</div></div>`;
      }).join('');
  box.scrollTop = box.scrollHeight;
}

async function sendBroadcastMessage(e) {
  e.preventDefault();
  const inp = document.getElementById('broadcastChatInput');
  const btn = document.getElementById('chatSendBtn');
  const text = inp.value.trim();
  if (!text) return;

  inp.value = '';
  appState.chat.push({
    id: 'TMP',
    senderName: appState.currentUser.name,
    senderEmail: appState.currentUser.email,
    role: appState.currentUser.role,
    text,
    createdAt: new Date().toISOString()
  });
  renderBroadcastChat(true);

  btn.disabled = true;
  const prevHtml = btn.innerHTML;
  btn.innerHTML = `<span class="btn-spinner"></span>`;
  try {
    await apiCall({
      action: 'sendChat',
      senderName: appState.currentUser.name,
      senderEmail: appState.currentUser.email,
      role: appState.currentUser.role,
      text
    });
    await refreshFromDatabase(false, true);
  } finally {
    btn.disabled = false;
    btn.innerHTML = prevHtml;
  }
}

/* ==================== REPORTS (CURRENT MONTH DEFAULT + UNIFIED FILTER) ==================== */

function setReportPreset(preset) {
  appState.reportPreset = preset;
  document.querySelectorAll('.rep-pill').forEach((b) => b.setAttribute('data-active', 'false'));
  const activeBtn = document.getElementById(`repPreset_${preset}`);
  if (activeBtn) activeBtn.setAttribute('data-active', 'true');

  const f = document.getElementById('repFromDate');
  const t = document.getElementById('repToDate');
  if (preset === 'month') {
    const bounds = getCurrentMonthBounds();
    f.value = bounds.first;
    t.value = bounds.last;
  } else if (preset === '7days') {
    f.value = shiftIsoDate(-7);
    t.value = shiftIsoDate(7);
  } else if (preset === 'all') {
    f.value = '2024-01-01';
    t.value = '2028-12-31';
  }
  renderReportsTab(true);
}

function onCustomRangeEdit() {
  appState.reportPreset = 'range';
  document.querySelectorAll('.rep-pill').forEach((b) => b.setAttribute('data-active', 'false'));
  renderReportsTab(true);
}

function setReportSport(sport) {
  appState.reportSport = sport;
  ['ALL', 'TENNIS', 'PADEL'].forEach((k) => {
    const btn = document.getElementById(`repSport_${k}`);
    if (btn) btn.setAttribute('data-active', k === sport ? 'true' : 'false');
  });
  renderReportsTab(true);
}

function getFilteredReportLessons() {
  const f = document.getElementById('repFromDate').value;
  const t = document.getElementById('repToDate').value;
  const q = String(appState.reportQueryFilter || document.getElementById('reportKeywordSearch').value || '').trim().toLowerCase();

  return getVisibleLessons()
    .filter((i) => appState.reportSport === 'ALL' || i.sport === appState.reportSport)
    .filter((i) => (!f || !i.date || i.date >= f) && (!t || !i.date || i.date <= t))
    .filter((i) => {
      if (!q) return true;
      const haystack = isAdminUser()
        ? `${i.clientName} ${i.coach} ${i.location} ${i.sport}`
        : `${i.clientName} ${i.location} ${i.sport}`;
      return haystack.toLowerCase().includes(q);
    })
    .sort((a, b) => `${b.date}T${b.time}`.localeCompare(`${a.date}T${a.time}`));
}

function renderReportsTab(forceRender = false) {
  const list = getFilteredReportLessons();
  const fromVal = document.getElementById('repFromDate').value;
  const toVal = document.getElementById('repToDate').value;
  const queryVal = appState.reportQueryFilter;

  const repSig = JSON.stringify({
    ids: list.map((l) => `${l.id}:${l.duration}:${l.sport}:${l.coach}:${l.date}`),
    preset: appState.reportPreset,
    from: fromVal,
    to: toVal,
    sport: appState.reportSport,
    q: queryVal
  });

  if (!forceRender && repSig === renderedReportsSig) return;
  renderedReportsSig = repSig;

  const cnt = list.length;
  const mins = list.reduce((s, l) => s + Number(l.duration || 60), 0);
  const tCnt = list.filter((l) => l.sport === 'TENNIS').length;
  const tPct = cnt ? Math.round((tCnt / cnt) * 100) : 0;
  const pPct = cnt ? 100 - tPct : 0;

  const periodLabelEl = document.getElementById('letterheadPeriodLabel');
  if (appState.reportPreset === 'month') {
    periodLabelEl.textContent = getCurrentMonthBounds().label;
  } else if (appState.reportPreset === 'all') {
    periodLabelEl.textContent = 'All Recorded Dates';
  } else {
    periodLabelEl.textContent = `${fromVal} → ${toVal}`;
  }

  const chipRow = document.getElementById('repActiveFilterRow');
  if (queryVal) {
    chipRow.classList.remove('hidden');
    chipRow.innerHTML = `
      <span class="active-filter-pill">
        <span>Filter: ${esc(queryVal)}</span>
        <button type="button" onclick="clearUnifiedReportSearch()" aria-label="Remove filter" style="font-weight: 800; padding: 0 2px;">✕</button>
      </span>
    `;
  } else {
    chipRow.classList.add('hidden');
    chipRow.innerHTML = '';
  }

  setMetricText('repKpiLessons', cnt, 0, '');
  setMetricText('repKpiHours', mins / 60, 1, '');
  document.getElementById('repKpiSplit').textContent = cnt ? `${tPct}/${pPct}%` : '0/0%';

  const buckets = [0, 1, 2, 3, 4].map((i) => ({ label: `Wk ${i + 1}`, t: 0, p: 0 }));
  list.forEach((i) => {
    const idx = Math.min(4, Math.floor(((parseInt((i.date || '').slice(8, 10), 10) || 1) - 1) / 7));
    const h = Number(i.duration || 60) / 60;
    if (i.sport === 'PADEL') buckets[idx].p += h;
    else buckets[idx].t += h;
  });
  const maxB = Math.max(2, ...buckets.map((b) => b.t + b.p));

  document.getElementById('activityBarChartContainer').innerHTML = `
    <div class="dist-bars-row tabular-nums">
      ${buckets.map((b) => {
        const sum = b.t + b.p;
        const tH = Math.round((b.t / maxB) * 92);
        const pH = Math.round((b.p / maxB) * 92);
        return `
          <div class="dist-col">
            <span class="dist-col__val">${sum > 0 ? `${sum.toFixed(1)}h` : '—'}</span>
            <div class="dist-col__track">
              <div class="dist-col__stack">
                ${pH ? `<div style="height: ${Math.max(pH, 8)}px; border-radius: 9999px; background: var(--status-danger);"></div>` : ''}
                ${tH ? `<div style="height: ${Math.max(tH, 8)}px; border-radius: 9999px; background: var(--accent-primary);"></div>` : ''}
              </div>
            </div>
            <span class="dist-col__label">${b.label}</span>
          </div>
        `;
      }).join('')}
    </div>
  `;

  if (isAdminUser()) {
    const map = {};
    list.forEach((l) => {
      const k = l.coach || 'Coach';
      map[k] = (map[k] || 0) + Number(l.duration || 60) / 60;
    });
    const entries = Object.entries(map).sort((a, b) => b[1] - a[1]);
    const maxC = Math.max(1, ...entries.map((e) => e[1]));
    document.getElementById('adminCoachBarsList').innerHTML = entries.length === 0
      ? `<p class="card-subtitle">No coach hours in this range.</p>`
      : entries.map(([c, h]) => `
          <div class="workload-row">
            <div class="workload-row__top tabular-nums">
              <strong style="color: var(--text-primary);">${esc(c)}</strong>
              <strong style="color: var(--accent-text);">${h.toFixed(1)} hrs</strong>
            </div>
            <div class="workload-track">
              <div class="workload-fill" style="width: ${Math.round((h / maxC) * 100)}%;"></div>
            </div>
          </div>
        `).join('');
  }

  document.getElementById('repHistoryCount').textContent = `${cnt} session${cnt === 1 ? '' : 's'}`;
  document.getElementById('reportsHistoryList').innerHTML = cnt === 0
    ? `<p class="card-subtitle" style="text-align: center; padding: var(--space-3) 0;">No matching sessions in this period.</p>`
    : list.map((i) => {
        const isPadel = i.sport === 'PADEL';
        const sportLabel = formatSportName(i.sport);
        return `
          <div onclick="openLessonDetail('${esc(i.id)}')" role="button" tabindex="0" class="session-row">
            <div class="session-row__main">
              <div class="session-row__top">
                <p class="session-row__client truncate">${esc(i.clientName)}</p>
                <span class="sport-tag ${isPadel ? 'sport-tag--padel' : 'sport-tag--tennis'}">${esc(sportLabel)}</span>
              </div>
              <p class="session-row__meta truncate">${esc(i.location)} (${i.duration}m)${isAdminUser() ? ` &bull; ${esc(i.coach)}` : ''}</p>
            </div>
            <div class="session-row__time tabular-nums">
              <p class="session-row__clock">${formatShortDate(i.date)}</p>
              <p class="session-row__date">${formatTime12(i.time)}</p>
            </div>
          </div>
        `;
      }).join('');
}

async function exportLetterheadPDF() {
  const rows = getFilteredReportLessons();
  if (!rows.length) {
    showToast('No Sessions', 'Adjust your filters to include lessons before exporting.');
    return;
  }
  const pdfBtn = document.getElementById('exportPdfBtn');
  setButtonBusy(pdfBtn, true, 'Generating PDF...');

  try {
    if (!window.jspdf || !window.jspdf.jsPDF) {
      window.print();
      return;
    }
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();

    const totalMins = rows.reduce((s, r) => s + Number(r.duration || 60), 0);
    const totalHrs = (totalMins / 60).toFixed(1);
    const tennisCnt = rows.filter((r) => r.sport === 'TENNIS').length;
    const padelCnt = rows.length - tennisCnt;
    const filterNote = appState.reportQueryFilter ? `  |  Filter: ${appState.reportQueryFilter}` : '';
    const scopeLabel = isAdminUser()
      ? 'All Academy Coaches (Filtered Master Report)'
      : `Coach: ${appState.currentUser.name} (${appState.currentUser.email})`;
    const periodText = appState.reportPreset === 'month'
      ? `This Month (${getCurrentMonthBounds().label})`
      : appState.reportPreset === 'all'
        ? 'All Recorded Sessions'
        : `${document.getElementById('repFromDate').value} to ${document.getElementById('repToDate').value}`;
    const generatedDate = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    const refCode = 'HP-' + Date.now().toString().slice(-6);

    doc.setFillColor(22, 75, 120);
    doc.rect(0, 0, pageW, 8, 'F');

    let textStartX = 44;
    if (cachedLogoPngDataUrl && cachedLogoPngDataUrl.dataUrl) {
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(215, 226, 238);
      doc.setLineWidth(1.2);
      doc.circle(68, 50, 25, 'FD');

      const logoH = 34;
      const logoW = Math.min(36, Math.round(logoH * (cachedLogoPngDataUrl.ratio || 1)));
      doc.addImage(cachedLogoPngDataUrl.dataUrl, 'PNG', 68 - logoW / 2, 50 - logoH / 2, logoW, logoH);
      textStartX = 105;
    }

    doc.setTextColor(16, 32, 51);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(17);
    doc.text('HIGH PERFORMANCE', textStartX, 46);

    doc.setTextColor(22, 75, 120);
    doc.setFontSize(9.5);
    doc.text('TENNIS & PADEL  •  OFFICIAL COACHING HOURS STATEMENT', textStartX, 62);

    doc.setTextColor(100, 116, 139);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text(`Ref: ${refCode}`, pageW - 44, 42, { align: 'right' });
    doc.text(`Issued: ${generatedDate}`, pageW - 44, 56, { align: 'right' });

    doc.setDrawColor(22, 75, 120);
    doc.setLineWidth(1.4);
    doc.line(44, 86, pageW - 44, 86);
    doc.setDrawColor(200, 35, 60);
    doc.setLineWidth(1.4);
    doc.line(44, 86, 135, 86);

    doc.setFontSize(9.5);
    doc.setTextColor(78, 97, 120);
    doc.setFont('helvetica', 'bold');
    doc.text('Prepared For:', 44, 108);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(16, 32, 51);
    doc.text(scopeLabel, 118, 108);

    doc.setTextColor(78, 97, 120);
    doc.setFont('helvetica', 'bold');
    doc.text('Period:', 44, 124);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(16, 32, 51);
    doc.text(`${periodText}  |  Sport: ${appState.reportSport === 'ALL' ? 'All Sports' : formatSportName(appState.reportSport)}${filterNote}`, 118, 124);

    doc.setFillColor(245, 247, 250);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.8);
    doc.roundedRect(44, 140, pageW - 88, 52, 8, 8, 'FD');

    const colW = (pageW - 88) / 4;
    [
      { label: 'TOTAL SESSIONS', val: String(rows.length) },
      { label: 'HOURS WORKED', val: `${totalHrs} hrs` },
      { label: 'TENNIS', val: String(tennisCnt) },
      { label: 'PADEL', val: String(padelCnt) }
    ].forEach((k, idx) => {
      const x = 58 + idx * colW;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(100, 116, 139);
      doc.text(k.label, x, 159);
      doc.setFontSize(13.5);
      doc.setTextColor(idx === 1 ? 22 : 16, idx === 1 ? 75 : 32, idx === 1 ? 120 : 51);
      doc.text(k.val, x, 178);
    });

    doc.autoTable({
      startY: 208,
      margin: { left: 44, right: 44, bottom: 54 },
      head: [['Date', 'Time', 'Sport', 'Player / Client', 'Coach', 'Court / Location', 'Duration']],
      body: rows.map((r) => [
        r.date,
        formatTime12(r.time),
        formatSportName(r.sport),
        r.clientName,
        r.coach,
        r.location,
        `${r.duration} mins`
      ]),
      theme: 'grid',
      headStyles: { fillColor: [22, 75, 120], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8.8, cellPadding: 7 },
      bodyStyles: { textColor: [16, 32, 51], fontSize: 8.6, cellPadding: 6.5 },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      styles: { lineColor: [226, 232, 240], lineWidth: 0.5 }
    });

    const totalPages = doc.internal.getNumberOfPages();
    for (let p = 1; p <= totalPages; p++) {
      doc.setPage(p);
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.7);
      doc.line(44, pageH - 38, pageW - 44, pageH - 38);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(120, 140, 162);
      doc.text('High Performance Tennis & Padel  •  Official Coach Work Hours Ledger', 44, pageH - 24);
      doc.text(`Page ${p} of ${totalPages}`, pageW - 44, pageH - 24, { align: 'right' });
    }

    doc.save(`High-Performance-Hours-${getTodayIso()}.pdf`);
    showToast('PDF Exported', 'Filtered statement downloaded.');
  } finally {
    setButtonBusy(pdfBtn, false);
  }
}

/* ==================== NOTIFICATIONS ==================== */

function renderNotifications() {
  const dot = document.getElementById('notifDot');
  const unreadCount = appState.notifications.filter((n) => n.unread).length;
  if (unreadCount > 0) {
    dot.textContent = unreadCount > 9 ? '9+' : String(unreadCount);
    dot.classList.remove('hidden');
  } else {
    dot.classList.add('hidden');
  }

  const box = document.getElementById('notifItemsContainer');
  if (appState.notifications.length === 0) {
    box.innerHTML = `<p class="card-subtitle" style="text-align: center; padding: var(--space-3);">No notifications yet.</p>`;
    return;
  }

  box.innerHTML = appState.notifications.map((n) => `
    <button
      type="button"
      onclick="openNotificationItem('${esc(n.id)}')"
      class="notif-item ${n.unread ? 'notif-item--unread' : ''}"
      style="${n.unread ? '' : 'opacity: 0.72;'}"
    >
      <div style="min-width: 0; flex: 1;">
        <p class="truncate" style="font-family: var(--font-display); font-weight: ${n.unread ? '700' : '600'}; font-size: 0.8125rem; color: var(--text-primary);">${esc(n.title)}</p>
        <p class="card-subtitle" style="margin-top: 3px;">${esc(n.meta)}</p>
      </div>
      ${n.unread ? '<span class="notif-unread-dot" title="Unread"></span>' : '<span class="eyebrow" style="margin-top: 4px;">Read</span>'}
    </button>
  `).join('');
}

function openNotificationItem(notifId) {
  const item = appState.notifications.find((n) => String(n.id) === String(notifId));
  if (!item) return;

  document.getElementById('notifPopover').classList.add('hidden');
  activeOpenedNotifId = item.id;
  pushModalHistoryState();

  document.getElementById('notifDetailBadge').textContent = item.unread ? 'New Message' : 'Read Message';
  document.getElementById('notifDetailTitle').textContent = item.title;
  document.getElementById('notifDetailSender').textContent = item.sender ? `From ${item.sender}` : '';
  document.getElementById('notifDetailBody').textContent = item.meta || 'No additional details.';

  const markBtn = document.getElementById('notifDetailMarkBtn');
  markBtn.innerHTML = item.unread ? '<span>Mark as Read &amp; Close</span>' : '<span>Close</span>';
  document.getElementById('notifDetailModal').classList.remove('hidden');

  if (item.unread) markSingleNotifAsRead(item.id, false);
}

async function confirmSingleNotifRead() {
  if (activeOpenedNotifId) await markSingleNotifAsRead(activeOpenedNotifId, true);
  closeNotifDetailModal();
}

async function markSingleNotifAsRead(notifId, showSpinner) {
  const btn = document.getElementById('notifDetailMarkBtn');
  if (showSpinner) setButtonBusy(btn, true, 'Marking read...');
  try {
    const target = appState.notifications.find((n) => String(n.id) === String(notifId));
    if (target) target.unread = false;
    saveLocalReadNotifIds([notifId]);
    saveBootstrapSnapshot();
    renderNotifications();

    if (appState.currentUser) {
      await apiCall({ action: 'markSingleNotifRead', email: appState.currentUser.email, notifId: String(notifId) });
    }
  } finally {
    if (showSpinner) setButtonBusy(btn, false);
  }
}

function closeNotifDetailModal() {
  document.getElementById('notifDetailModal').classList.add('hidden');
  activeOpenedNotifId = null;
}

function toggleNotifPopover(e) {
  e.stopPropagation();
  const pop = document.getElementById('notifPopover');
  if (pop.classList.contains('hidden')) pushModalHistoryState();
  pop.classList.toggle('hidden');
}

async function markNotificationsRead() {
  const btn = document.getElementById('markAllNotifBtn');
  const allIds = appState.notifications.map((n) => n.id);
  appState.notifications.forEach((n) => (n.unread = false));
  saveLocalReadNotifIds(allIds);
  saveBootstrapSnapshot();
  renderNotifications();

  if (appState.currentUser) {
    const orig = btn.textContent;
    btn.textContent = 'Saving...';
    try {
      await apiCall({ action: 'markNotifsRead', email: appState.currentUser.email, role: appState.currentUser.role });
    } finally {
      btn.textContent = orig;
    }
  }
}

/* ==================== ADMIN COACH MANAGEMENT ==================== */

function openNotifyCoachModal(preEmail = '') {
  document.getElementById('notifPopover').classList.add('hidden');
  pushModalHistoryState();
  const sel = document.getElementById('notifTargetSelect');
  const coachesOnly = appState.coaches.filter((c) => c.email !== appState.currentUser.email);
  sel.innerHTML = `<option value="ALL" data-name="All Coaches" data-phone="">All Coaches (${coachesOnly.length})</option>` +
    coachesOnly.map((c) => `<option value="${esc(c.email)}" data-name="${esc(c.name)}" data-phone="${esc(c.phone || '')}">${esc(c.name)}</option>`).join('');
  if (preEmail) sel.value = preEmail;
  document.getElementById('notifyCoachModal').classList.remove('hidden');
}

function closeNotifyCoachModal() {
  document.getElementById('notifyCoachModal').classList.add('hidden');
}

async function submitCoachNotification(e) {
  e.preventDefault();
  const sel = document.getElementById('notifTargetSelect');
  const opt = sel.options[sel.selectedIndex];
  const targetEmail = sel.value;
  const targetName = opt ? opt.dataset.name : 'Coach';
  const targetPhone = opt ? opt.dataset.phone : '';
  const title = document.getElementById('notifTitleInput').value.trim();
  const message = document.getElementById('notifMessageInput').value.trim();
  const sendEmailCopy = document.getElementById('notifEmailCopyCheck').checked;
  const openWa = document.getElementById('notifWhatsappCheck').checked;

  const btn = document.getElementById('notifSendSubmitBtn');
  setButtonBusy(btn, true, 'Sending alert...');
  try {
    const res = await apiCall({
      action: 'sendNotification',
      callerRole: appState.currentUser.role,
      targetEmail,
      targetName,
      title,
      message,
      sender: appState.currentUser.name,
      sendEmailCopy
    });
    if (!res.ok) {
      showToast('Error', res.error);
      return;
    }
    document.getElementById('notifTitleInput').value = '';
    document.getElementById('notifMessageInput').value = '';
    closeNotifyCoachModal();
    showToast('Notification Sent');

    if (openWa && targetEmail !== 'ALL') {
      window.open(buildWhatsAppUrl(targetPhone, `*High Performance — ${title}*\nHi ${targetName}, ${message}`), '_blank', 'noopener');
    }
    refreshFromDatabase(false, false);
  } finally {
    setButtonBusy(btn, false);
  }
}

async function handleAdminAddCoach(e) {
  e.preventDefault();
  const name = document.getElementById('newCoachName').value.trim();
  const email = document.getElementById('newCoachEmail').value.trim();
  const phone = document.getElementById('newCoachPhone').value.trim();
  const btn = document.getElementById('addCoachSubmitBtn');
  setButtonBusy(btn, true, 'Adding...');
  try {
    const res = await apiCall({ action: 'addCoach', callerRole: appState.currentUser.role, name, email, phone });
    if (!res.ok) {
      showToast('Error', res.error);
      return;
    }
    document.getElementById('newCoachName').value = '';
    document.getElementById('newCoachEmail').value = '';
    document.getElementById('newCoachPhone').value = '';
    showToast('Coach Added', `${name} can now set their 4-character PIN.`);
    refreshFromDatabase(false, false);
  } finally {
    setButtonBusy(btn, false);
  }
}

function renderAdminRoster() {
  if (!isAdminUser()) return;
  document.getElementById('adminCoachRosterList').innerHTML = appState.coaches.map((c) => `
    <div class="roster-item">
      <div style="min-width: 0;">
        <p class="truncate" style="font-weight: 700; font-size: 0.8125rem; color: var(--text-primary);">${esc(c.name)}</p>
        <p class="card-subtitle truncate">${esc(c.email)}</p>
      </div>
      <button type="button" onclick="openNotifyCoachModal('${esc(c.email)}')" class="btn btn--sm btn--subtle">
        Notify
      </button>
    </div>
  `).join('');
}

async function handleUpdateCredentials(e) {
  e.preventDefault();
  const newName = document.getElementById('profNameInput').value.trim();
  const newPhone = document.getElementById('profPhoneInput').value.trim();
  const newPin = document.getElementById('profPinInput').value.trim();
  if (newPin && !PIN_REGEX.test(newPin)) {
    showToast('Invalid PIN', 'PIN must be 4 letters or numbers.');
    return;
  }

  const btn = document.getElementById('profSaveSubmitBtn');
  setButtonBusy(btn, true, 'Saving changes...');
  try {
    const res = await apiCall({ action: 'updateCredentials', email: appState.currentUser.email, newName, newPhone, newPin });
    if (!res.ok) {
      showToast('Error', res.error);
      return;
    }
    appState.currentUser = { ...appState.currentUser, name: res.user.name, phone: res.user.phone };
    localStorage.setItem('hp_session_user', JSON.stringify(appState.currentUser));
    document.getElementById('profPinInput').value = '';
    configureRoleUI();
    showToast('Profile Updated');
    refreshFromDatabase(false, false);
  } finally {
    setButtonBusy(btn, false);
  }
}

/* ==================== SEARCH, THEME & TAB SWITCHING ==================== */

function renderGlobalSearch(q) {
  const s = String(q || '').trim().toLowerCase();
  const box = document.getElementById('globalSearchResults');
  const clearBtn = document.getElementById('globalSearchClearBtn');
  clearBtn.classList.toggle('hidden', !s);

  if (!s) {
    box.classList.add('hidden');
    return;
  }

  const matches = getVisibleLessons()
    .filter((l) => `${l.clientName} ${l.coach} ${l.location} ${l.sport}`.toLowerCase().includes(s))
    .slice(0, 6);

  box.classList.remove('hidden');
  box.innerHTML = matches.length === 0
    ? `<p class="card-subtitle" style="text-align: center; padding: var(--space-2);">No matching sessions found.</p>`
    : matches.map((i) => `
        <button type="button" onclick="openLessonDetail('${esc(i.id)}'); clearGlobalSearch();" class="suggest-option">
          <div style="min-width: 0; flex: 1;">
            <p class="truncate" style="font-weight: 700; font-size: 0.8125rem;">${esc(i.clientName)} <span class="card-subtitle">(${esc(formatSportName(i.sport))})</span></p>
            <p class="card-subtitle truncate">${esc(i.location)}${isAdminUser() ? ` &bull; ${esc(i.coach)}` : ''}</p>
          </div>
          <span class="period-pill">${formatShortDate(i.date)}</span>
        </button>
      `).join('');
}

function clearGlobalSearch() {
  const inp = document.getElementById('globalSearchInput');
  if (inp) inp.value = '';
  document.getElementById('globalSearchClearBtn').classList.add('hidden');
  document.getElementById('globalSearchResults').classList.add('hidden');
}

function switchTab(tabKey) {
  if (!suppressHistoryPush && appState.activeTab !== tabKey) {
    tabHistoryStack.push(tabKey);
    history.pushState({ tab: tabKey }, '');
  }
  appState.activeTab = tabKey;

  ['home', 'new', 'chat', 'reports', 'profile'].forEach((t) => {
    document.getElementById(`tab-${t}`).classList.toggle('hidden', t !== tabKey);
    const btn = document.getElementById(`navBtn-${t}`);
    btn.setAttribute('data-active', t === tabKey ? 'true' : 'false');
  });

  if (tabKey === 'chat') {
    appState.lastSeenChatCount = appState.chat.length;
    document.getElementById('navChatBadge').classList.add('hidden');
    renderBroadcastChat(false);
  }
  if (tabKey === 'reports') renderReportsTab(false);
  if (tabKey === 'home') renderHomeTab(false);
  if (tabKey === 'profile') {
    syncInstallVisibility();
    syncAlertSwitchesUI();
  }
}

function applyTheme(mode) {
  appState.theme = mode;
  localStorage.setItem('hp_theme', mode);
  document.documentElement.setAttribute('data-theme', mode);
  const lBtn = document.getElementById('themeBtnLight');
  const dBtn = document.getElementById('themeBtnDark');
  if (lBtn && dBtn) {
    lBtn.setAttribute('data-active', mode === 'light' ? 'true' : 'false');
    dBtn.setAttribute('data-active', mode === 'dark' ? 'true' : 'false');
  }
  if (appState.currentUser) {
    renderedHomeSig = '';
    renderHomeTab(true);
  }
}

function openApiConfigModal() {
  if (appState.currentUser && !isAdminUser()) {
    showToast('Admin Only', 'Database connection settings are restricted.');
    return;
  }
  pushModalHistoryState();
  document.getElementById('gasUrlInput').value = appState.apiUrl;
  document.getElementById('apiConfigModal').classList.remove('hidden');
}

function closeApiConfigModal() {
  document.getElementById('apiConfigModal').classList.add('hidden');
}

function saveApiConfigUrl() {
  if (appState.currentUser && !isAdminUser()) return;
  appState.apiUrl = document.getElementById('gasUrlInput').value.trim();
  localStorage.setItem('hp_gas_url', appState.apiUrl);
  lastDataFingerprint = '';
  hasCompletedInitialSync = false;
  closeApiConfigModal();
  showToast('Database URL Saved');
  if (appState.currentUser) refreshFromDatabase(true, false);
}

function clearApiConfigUrl() {
  if (appState.currentUser && !isAdminUser()) return;
  appState.apiUrl = '';
  localStorage.removeItem('hp_gas_url');
  document.getElementById('gasUrlInput').value = '';
  lastDataFingerprint = '';
  hasCompletedInitialSync = false;
  closeApiConfigModal();
  showToast('Sandbox Mode');
}

window.addEventListener('online', () => {
  updateNetworkBanner();
  if (appState.currentUser) flushOfflineQueueAndSync();
});

window.addEventListener('offline', () => {
  updateNetworkBanner();
});

document.addEventListener('click', (e) => {
  const pop = document.getElementById('notifPopover');
  const btn = document.getElementById('headerNotifBtn');
  if (pop && !pop.classList.contains('hidden') && !pop.contains(e.target) && !btn.contains(e.target)) {
    pop.classList.add('hidden');
  }

  const hSearch = document.getElementById('headerSearchWrap');
  if (hSearch && !hSearch.contains(e.target)) {
    document.getElementById('globalSearchResults').classList.add('hidden');
  }

  const pWrap = document.getElementById('playerSuggestWrap');
  if (pWrap && !pWrap.contains(e.target)) document.getElementById('playerSuggestMenu').classList.add('hidden');

  const lWrap = document.getElementById('locationSuggestWrap');
  if (lWrap && !lWrap.contains(e.target)) document.getElementById('locationSuggestMenu').classList.add('hidden');

  const uWrap = document.getElementById('repUnifiedSearchWrap');
  if (uWrap && !uWrap.contains(e.target)) document.getElementById('repUnifiedSuggestMenu').classList.add('hidden');
});

window.addEventListener('DOMContentLoaded', () => {
  applyTheme(appState.theme);
  syncAlertSwitchesUI();
  prepareLogoAssets();
  setReportPreset('month');
  document.getElementById('nlDate').value = getTodayIso();

  const saved = localStorage.getItem('hp_session_user');
  if (saved) {
    try {
      completeSessionLogin(JSON.parse(saved));
    } catch (e) {}
  }
});
