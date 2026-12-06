const LOCAL_KEY = 'edupro_lms_local_v2';
let cloudMode = false;
let authToken = localStorage.getItem('edupro_user_token') || '';
let currentUser = null;
let appData = { config: {}, vouchers: [], topics: [] };
let curTopicId = '', curLessonId = '', curPartIdx = 0;
let hlsInstance = null, currentOrderCode = '', orderPollTimer = null;
let currentSourceType = 'direct';
let selectedTargetTopicId = 'ALL';
let f12StrikeCount = 0, lastStrikeTime = 0, isBanning = false;
let countdownTimerId = null;

// HOLIDAY & UI THEME STATE (đồng bộ 2 chiều theo Admin Panel)
let holidayEnabled = localStorage.getItem('cosia_holiday_cached') === '1';
let uiTheme = localStorage.getItem('cosia_ui_theme') || 'classic';
let hubFilterMode = 'all';
let snowActive = localStorage.getItem('cosia_snow_off') !== '1';
let sparkles = [];

function toast(msg, durationMs = 3400) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  document.getElementById('toastWrap').appendChild(el);

  requestAnimationFrame(() => {
    const rect = el.getBoundingClientRect();
    const w = Math.ceil(rect.width);
    const h = Math.ceil(rect.height);
    if (w > 0 && h > 0) {
      const perim = 2 * (w + h);
      const ns = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('class', 'toast-cd-svg');
      svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
      const r = document.createElementNS(ns, 'rect');
      r.setAttribute('x', '1.25');
      r.setAttribute('y', '1.25');
      r.setAttribute('width', String(Math.max(1, w - 2.5)));
      r.setAttribute('height', String(Math.max(1, h - 2.5)));
      r.style.strokeDasharray = String(perim);
      r.style.strokeDashoffset = '0';
      r.style.transition = `stroke-dashoffset ${durationMs}ms linear`;
      svg.appendChild(r);
      el.appendChild(svg);
      requestAnimationFrame(() => { r.style.strokeDashoffset = String(perim); });
    }
  });

  setTimeout(() => el.remove(), durationMs + 120);
}

function togglePasswordVis(id, btn) {
  const el = document.getElementById(id);
  if (!el) return;
  const show = el.type === 'password';
  el.type = show ? 'text' : 'password';
  btn.textContent = show ? '🙈' : '👁️';
}

function previewCleanUsername(val) {
  const clean = String(val || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .toLowerCase().replace(/[^a-z0-9_.-]/g, '');
  const hint = document.getElementById('cleanUserHint');
  if (!hint) return;
  if (val.trim() && clean !== val) {
    hint.textContent = '→ Tài khoản sẽ lưu là: ' + (clean || '(chưa hợp lệ)');
    hint.classList.remove('hidden');
  } else {
    hint.classList.add('hidden');
  }
}
function fmtVND(n) { return Number(n || 0).toLocaleString('vi-VN') + 'đ'; }
function openModal(id) { document.getElementById(id).classList.remove('hidden'); }
function closeModal(id) { document.getElementById(id).classList.add('hidden'); }

// ================= HOLIDAY THEME ENGINE (ZERO-LAG 30FPS SPRITE SNOW) =================
function applyHolidayTheme() {
  const aurora = document.getElementById('holidayAurora');
  const snowBtn = document.getElementById('snowToggleBtn');
  const themeBtn = document.getElementById('themeBtn');

  if (holidayEnabled) {
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.setAttribute('data-holiday', 'on');
    if (aurora) aurora.classList.remove('hidden');
    if (snowBtn) {
      snowBtn.classList.remove('hidden');
      snowBtn.classList.toggle('btn-soft', snowActive);
      snowBtn.textContent = snowActive ? '❄️ Tuyết: Bật' : '❄️ Tuyết: Tắt';
    }
    if (themeBtn) themeBtn.classList.add('hidden');
  } else {
    document.documentElement.removeAttribute('data-holiday');
    if (aurora) aurora.classList.add('hidden');
    if (snowBtn) snowBtn.classList.add('hidden');
    if (themeBtn) themeBtn.classList.remove('hidden');
    if (localStorage.getItem('edupro_theme') === 'dark') {
      document.documentElement.setAttribute('data-theme', 'dark');
    }
  }
}

function syncHolidayFromConfig() {
  const cfg = appData.config || {};
  if (typeof cfg.holidayMode === 'boolean') {
    holidayEnabled = cfg.holidayMode;
    localStorage.setItem('cosia_holiday_cached', holidayEnabled ? '1' : '0');
  } else {
    holidayEnabled = localStorage.getItem('cosia_holiday_cached') === '1';
  }
  snowActive = localStorage.getItem('cosia_snow_off') !== '1';
  applyHolidayTheme();
}

function toggleSnow() {
  snowActive = !snowActive;
  localStorage.setItem('cosia_snow_off', snowActive ? '0' : '1');
  applyHolidayTheme();
}

function triggerGoldenBurst() {
  const cx = window.innerWidth / 2;
  const cy = window.innerHeight / 2.4;
  for (let i = 0; i < 55; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = Math.random() * 6 + 2;
    sparkles.push({
      x: cx, y: cy,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 1.5,
      size: Math.random() * 3.5 + 2,
      life: 1.0
    });
  }
}

(() => {
  const canvas = document.getElementById('holidaySnowCanvas');
  const ctx = canvas.getContext('2d');
  let w, h, lastFrame = 0;
  let mouse = { x: -999, y: -999 };
  const flakes = [];

  const sprite = document.createElement('canvas');
  sprite.width = sprite.height = 28;
  const sctx = sprite.getContext('2d');
  const grad = sctx.createRadialGradient(14, 14, 0, 14, 14, 14);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.88)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  sctx.fillStyle = grad;
  sctx.fillRect(0, 0, 28, 28);

  const resize = () => { w = canvas.width = window.innerWidth; h = canvas.height = window.innerHeight; };
  window.addEventListener('resize', resize, { passive: true });
  resize();

  window.addEventListener('mousemove', e => { mouse.x = e.clientX; mouse.y = e.clientY; }, { passive: true });

  const count = w < 768 ? 20 : 38;
  for (let i = 0; i < count; i++) {
    flakes.push({
      x: Math.random() * w,
      y: Math.random() * h,
      z: Math.random() * 0.7 + 0.35,
      size: Math.random() * 9 + 5,
      sway: Math.random() * Math.PI * 2
    });
  }

  function loop(now) {
    requestAnimationFrame(loop);
    if (document.hidden) return;
    if (now - lastFrame < 32) return;
    lastFrame = now;

    const showSnow = holidayEnabled && snowActive;
    if (!showSnow && sparkles.length === 0) {
      ctx.clearRect(0, 0, w, h);
      return;
    }

    ctx.clearRect(0, 0, w, h);

    if (showSnow) {
      for (let i = 0; i < flakes.length; i++) {
        const f = flakes[i];
        f.y += (0.75 + f.z * 1.05);
        f.x += Math.sin(f.sway += 0.02) * 0.45 * f.z + 0.18;

        const dx = f.x - mouse.x, dy = f.y - mouse.y;
        const distSq = dx * dx + dy * dy;
        if (distSq < 12100 && distSq > 1) {
          const dist = Math.sqrt(distSq);
          const push = (110 - dist) / 110;
          f.x += (dx / dist) * push * 4.2;
          f.y += (dy / dist) * push * 2.0;
        }

        if (f.y > h + 14) { f.y = -14; f.x = Math.random() * w; }
        if (f.x > w + 14) f.x = -14;
        if (f.x < -14) f.x = w + 14;

        const s = f.size * f.z;
        ctx.drawImage(sprite, f.x - s * 0.5, f.y - s * 0.5, s, s);
      }
    }

    for (let i = sparkles.length - 1; i >= 0; i--) {
      const sp = sparkles[i];
      sp.x += sp.vx; sp.y += sp.vy; sp.vy += 0.22; sp.life -= 0.035;
      if (sp.life <= 0) { sparkles.splice(i, 1); continue; }
      ctx.fillStyle = `rgba(250, 204, 21, ${sp.life})`;
      ctx.fillRect(sp.x, sp.y, sp.size, sp.size);
    }
  }
  requestAnimationFrame(loop);
})();

// ================= DEVICE ID & ANTI-INSPECT / RIGHT-CLICK PROTECTION =================
function getDeviceId() {
  let id = localStorage.getItem('cosia_device_id');
  if (!id) {
    id = 'dev_' + Math.random().toString(36).slice(2, 10) + '_' + Date.now().toString(36);
    localStorage.setItem('cosia_device_id', id);
  }
  return id;
}

function isAdminBrowser() {
  return Boolean(sessionStorage.getItem('edupro_admin_token'));
}

async function handleF12Violation(reason) {
  if (isAdminBrowser() || isBanning || !currentUser) return;
  const now = Date.now();
  if (now - lastStrikeTime < 1800) return;
  lastStrikeTime = now;
  f12StrikeCount += 1;

  // Ngắt ngay luồng video/iframe ngay từ lần vi phạm đầu tiên để chống lấy link
  if (typeof resetPlayers === 'function') resetPlayers();

  if (f12StrikeCount >= 3) {
    isBanning = true;
    toast('⛔ Bạn đã mở công cụ kiểm tra mã nguồn 3 lần. Tài khoản đã bị khóa!');
    if (cloudMode && authToken) {
      try {
        await fetch('/api/auth?action=ban-self', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + authToken },
          body: JSON.stringify({ reason })
        });
      } catch (_) {}
    } else {
      const st = getLocalStore();
      const u = st.users.find(x => x.username === currentUser.username);
      if (u) { u.status = 'locked'; saveLocalStore(st); }
    }
    setTimeout(() => { handleLogout(); isBanning = false; f12StrikeCount = 0; }, 1200);
  } else {
    toast(`⚠️ Cảnh báo (${f12StrikeCount}/3): Nghiêm cấm chuột phải Inspect / DevTools! Đủ 3 lần tài khoản sẽ tự khóa.`);
  }
}

// 1. Chặn menu chuột phải trên toàn bộ trang (trừ Admin)
document.addEventListener('contextmenu', (e) => {
  if (isAdminBrowser()) return;
  e.preventDefault();
});

// 2. Chặn toàn bộ phím tắt DevTools & Xem nguồn trang
document.addEventListener('keydown', (e) => {
  if (isAdminBrowser()) return;
  if (
    e.key === 'F12' ||
    (e.ctrlKey && e.shiftKey && ['I', 'J', 'C', 'K'].includes(e.key.toUpperCase())) ||
    (e.ctrlKey && ['U', 'S'].includes(e.key.toUpperCase()))
  ) {
    e.preventDefault();
    handleF12Violation('Bấm phím tắt F12 / DevTools');
  }
});

// 3. Tự động phát hiện khi học viên mở Inspect qua menu trình duyệt hoặc chuột phải
setInterval(() => {
  if (isAdminBrowser() || !currentUser || isBanning) return;

  const isDesktop = window.innerWidth >= 960;
  const widthDiff = window.outerWidth - window.innerWidth > 170;
  const heightDiff = window.outerHeight - window.innerHeight > 170;

  let consoleOpened = false;
  const bait = new Image();
  Object.defineProperty(bait, 'id', {
    get() {
      consoleOpened = true;
    }
  });
  console.debug(bait);

  if ((isDesktop && (widthDiff || heightDiff)) || consoleOpened) {
    handleF12Violation('Mở DevTools Inspect qua trình duyệt');
  }
}, 2000);

// ================= IN-APP BROWSER DETECTION (ZALO / FB / MESSENGER) =================
(function detectInAppBrowser() {
  const ua = navigator.userAgent || '';
  if (/Zalo|FBAN|FBAV|Messenger|Instagram|TikTok|Line/i.test(ua)) {
    const b = document.getElementById('inAppBanner');
    if (b) b.classList.remove('hidden');
  }
})();

// ================= LESSON COMPLETION PROGRESS & CLOUD SYNC =================
let _noteSyncTimer = null;
function syncProgressToCloud(payload) {
  if (!cloudMode || !authToken || !currentUser) return;
  fetch('/api/auth?action=save-progress', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + authToken },
    body: JSON.stringify(payload)
  }).catch(() => {});
}
function getCompletedLessons() {
  try {
    const key = 'cosia_done_' + (currentUser?.username || 'guest');
    const local = JSON.parse(localStorage.getItem(key) || '[]');
    const cloud = Array.isArray(currentUser?.completedLessons) ? currentUser.completedLessons : [];
    return Array.from(new Set([...cloud, ...local]));
  } catch { return []; }
}
function saveCompletedLessons(arr) {
  try {
    const key = 'cosia_done_' + (currentUser?.username || 'guest');
    localStorage.setItem(key, JSON.stringify(arr));
    if (currentUser) currentUser.completedLessons = arr;
    syncProgressToCloud({ completedLessons: arr });
  } catch {}
}
function toggleLessonDone() {
  if (!curLessonId) return;
  const list = getCompletedLessons();
  const idx = list.indexOf(curLessonId);
  if (idx >= 0) {
    list.splice(idx, 1);
    toast('Đã bỏ đánh dấu hoàn thành bài này.');
  } else {
    list.push(curLessonId);
    toast('✅ Đã đánh dấu hoàn thành bài học!');
  }
  saveCompletedLessons(list);
  renderLesson();
}
function updateProgressBar() {
  const all = flatLessons();
  const doneSet = new Set(getCompletedLessons());
  const doneCount = all.filter(x => doneSet.has(x.lId)).length;
  const pct = all.length ? Math.round((doneCount / all.length) * 100) : 0;
  document.getElementById('progressText').textContent = `${doneCount}/${all.length} bài (${pct}%)`;
  document.getElementById('progressFill').style.width = `${pct}%`;

  const isDone = doneSet.has(curLessonId);
  const btn = document.getElementById('markDoneBtn');
  if (btn) {
    btn.textContent = isDone ? '✓ Đã hoàn thành' : '○ Đánh dấu xong';
    btn.className = 'btn btn-sm ' + (isDone ? 'btn-soft' : '');
  }
}

// ================= WELCOME MODAL =================
function openWelcomeModal(force = false) {
  if (!force && sessionStorage.getItem('cosia_welcome_shown') === '1') return;
  const c = appData.config || {};
  const name = currentUser?.fullName || currentUser?.username || 'bạn';
  const isPro = currentUser?.tier === 'pro';

  document.getElementById('welcomeTitleText').textContent =
    c.welcomeTitle || `Chào mừng ${name} đến với COSIA PRO!`;
  document.getElementById('welcomeBodyText').textContent =
    c.welcomeBody || 'Tài khoản hạng Thường được xem miễn phí các bài học thử. Bạn có thể mua lẻ từng chuyên đề hoặc nâng cấp Full PRO để mở khóa toàn bộ video bấm máy CASIO, đề luyện tập và đáp án chi tiết.';

  const pinnedVouchers = (appData.vouchers || []).filter(v => v.showInWelcome);
  const fallbackCode = String(c.welcomeCode || '').trim().toUpperCase();
  const displayList = pinnedVouchers.length
    ? pinnedVouchers
    : (fallbackCode ? [((appData.vouchers || []).find(v => v.code === fallbackCode) || { code: fallbackCode })] : []);

  const codeWrap = document.getElementById('welcomeCodeWrap');
  if (displayList.length) {
    codeWrap.innerHTML = displayList.map(v => {
      const valTxt = v.value
        ? (v.type === 'percent' ? `Giảm ${v.value}%` : `Giảm ${fmtVND(v.value)}`)
        : 'Mã ưu đãi đặc biệt';
      const scopeTxt = !v.scope || v.scope === 'ANY'
        ? 'Mọi gói'
        : (v.scope === 'ALL' ? 'Full PRO' : ((appData.topics || []).find(t => t.id === v.scope)?.title || 'Chuyên đề lẻ'));
      const targetPkg = (!v.scope || v.scope === 'ANY') ? 'ALL' : v.scope;
      return `<div class="welcome-promo-box" style="margin-bottom:0;">
        <div>
          <div style="font-size:11.5px;color:var(--muted);font-weight:600;">🎁 ${valTxt} • ${scopeTxt}</div>
          <strong style="font-size:16px;color:var(--primary);font-family:var(--mono);letter-spacing:.04em;">${v.code}</strong>
        </div>
        <button class="btn btn-sm btn-primary" onclick="copyWelcomeCode('${v.code}','${targetPkg}')">📋 Dùng ngay</button>
      </div>`;
    }).join('');
    codeWrap.classList.remove('hidden');
  } else {
    codeWrap.innerHTML = '';
    codeWrap.classList.add('hidden');
  }

  document.getElementById('welcomeUpgradeBtn').classList.toggle('hidden', isPro);
  sessionStorage.setItem('cosia_welcome_shown', '1');
  openModal('welcomeModal');
}

function closeWelcomeModal() {
  if (document.getElementById('muteWelcomeSession').checked) {
    sessionStorage.setItem('cosia_welcome_shown', '1');
  }
  closeModal('welcomeModal');
}

function copyWelcomeCode(codeArg, targetPkg = 'ALL') {
  const code = String(codeArg || '').trim();
  if (!code) return;
  navigator.clipboard?.writeText(code);
  closeWelcomeModal();
  openUpgradeModal(targetPkg || 'ALL');
  document.getElementById('voucherInput').value = code;
  previewVoucher();
  toast(`✅ Đã áp dụng mã ${code}!`);
}

// ================= SOURCE PARSER (YOUTUBE / GOOGLE DRIVE / PDF / MP4) =================
function parseVideoSource(rawUrl) {
  const url = String(rawUrl || '').trim();
  if (!url) return { type: 'none', embedUrl: '' };

  const ytMatch = url.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
  if (ytMatch) {
    return {
      type: 'youtube',
      embedUrl: `https://www.youtube.com/embed/${ytMatch[1]}?rel=0&modestbranding=1&iv_load_policy=3&playsinline=1`
    };
  }

  if (/drive\.google\.com/i.test(url)) {
    const gdMatch = url.match(/(?:\/d\/|[?&]id=)([a-zA-Z0-9_-]{20,})/);
    if (gdMatch) {
      return {
        type: 'drive',
        embedUrl: `https://drive.google.com/file/d/${gdMatch[1]}/preview`
      };
    }
    return { type: 'none', embedUrl: '' };
  }

  if (!/^https?:\/\//i.test(url)) {
    return { type: 'none', embedUrl: '' };
  }

  if (/\.pdf(\?.*)?$/i.test(url)) {
    return { type: 'pdf', embedUrl: url };
  }

  return { type: 'direct', embedUrl: url };
}

function setDocMode(enabled) {
  const stage = document.getElementById('videoStage');
  const btn = document.getElementById('toggleDocHeightBtn');
  stage.classList.toggle('doc-mode', Boolean(enabled));
  if (btn) {
    btn.textContent = enabled ? '↔️ Thu gọn khung 16:9' : '↕️ Mở rộng khung đề';
  }
}

function toggleDocMode() {
  const stage = document.getElementById('videoStage');
  setDocMode(!stage.classList.contains('doc-mode'));
}

function toggleStageFullscreen() {
  const stage = document.getElementById('videoStage');
  const exitBtn = document.getElementById('exitPseudoFsBtn');
  const isPseudo = stage.classList.contains('pseudo-fullscreen');

  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
    return;
  }

  if (window.innerWidth <= 960 || !stage.requestFullscreen) {
    const next = !isPseudo;
    stage.classList.toggle('pseudo-fullscreen', next);
    exitBtn.classList.toggle('hidden', !next);
    document.body.style.overflow = next ? 'hidden' : '';
    return;
  }

  stage.requestFullscreen().catch(() => {
    stage.classList.add('pseudo-fullscreen');
    exitBtn.classList.remove('hidden');
  });
}

function toggleTheme() {
  const dark = document.documentElement.getAttribute('data-theme') === 'dark';
  document.documentElement.setAttribute('data-theme', dark ? '' : 'dark');
  document.getElementById('themeBtn').textContent = dark ? '🌙' : '☀️';
  localStorage.setItem('edupro_theme', dark ? 'light' : 'dark');
}

function switchAuthTab(tab) {
  const isLogin = tab === 'login';
  document.getElementById('loginForm').classList.toggle('hidden', !isLogin);
  document.getElementById('registerForm').classList.toggle('hidden', isLogin);
  document.getElementById('tabLoginBtn').classList.toggle('active', isLogin);
  document.getElementById('tabRegBtn').classList.toggle('active', !isLogin);
  document.getElementById('authErr').classList.add('hidden');
}

function showAuthErr(msg) {
  const el = document.getElementById('authErr');
  el.textContent = msg; el.classList.remove('hidden');
}

function getLocalStore() {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return {
    config: { siteName: 'COSIA PRO', holidayMode: false, proPrice: 75000, originalProPrice: 150000, promoMinutes: 30, proDays: 180, bankId: 'MB', bankAcc: '0987654321', bankName: 'DAO ANH QUAN', zalo: 'https://zalo.me/', fb: 'https://m.me/', welcomeCode: 'NEWUSER' },
    vouchers: [{ code: 'NEWUSER', type: 'fixed', value: 25000 }],
    users: [{ username: 'demo', fullName: 'Học viên Demo', password: '1234', tier: 'free', unlockedTopics: [], topicCredit: 0, status: 'active' }],
    keys: [{ code: 'PRO-DEMO-2026', days: 180, status: 'active', usedBy: '' }],
    orders: [],
    topics: [{
      id: 't1', title: 'Chủ đề 1: Khởi động (Chế độ Demo)', price: 25000,
      lessons: [
        { id: 'l1', title: 'Bài 1: Bài học thử (Hạng Thường xem được)', tier: 'free', videos: [{ title: 'Phần 1', url: '', duration: '05:00', files: [{ name: 'Tai_Lieu_Hoc_Thu.pdf', size: '500 KB', type: 'PDF', url: '' }] }], files: [], note: 'Hãy cấu hình Firebase trên Vercel để bật đồng bộ dữ liệu thật qua mọi thiết bị.', timestamps: [] },
        { id: 'l2', title: 'Bài 2: Bài học chuyên sâu (Yêu cầu PRO hoặc mua lẻ Chủ đề 1)', tier: 'pro', videos: [{ title: 'Phần 1', url: '', duration: '12:00', files: [] }], files: [], note: '', timestamps: [] }
      ]
    }]
  };
}
function saveLocalStore(s) { try { localStorage.setItem(LOCAL_KEY, JSON.stringify(s)); } catch {} }

async function checkServerStatus() {
  try {
    const r = await fetch('/api/admin?action=status&t=' + Date.now(), { cache: 'no-store' });
    const j = await r.json();
    cloudMode = Boolean(j.cloudMode);
    if (typeof j.holidayMode === 'boolean') {
      appData.config.holidayMode = j.holidayMode;
      syncHolidayFromConfig();
    }
    if (typeof j.uiTheme === 'string') {
      appData.config.uiTheme = j.uiTheme;
      applyUiTheme(j.uiTheme);
    }
    if (j.zalo) appData.config.zalo = j.zalo;
    if (j.fb) appData.config.fb = j.fb;
  } catch { cloudMode = false; }

  const notice = document.getElementById('cloudNotice');
  if (cloudMode) {
    notice.innerHTML = '🟢 <strong>Cloud Sync đang bật</strong> – Tài khoản & bài học đồng bộ trên mọi thiết bị.';
  } else {
    notice.innerHTML = '🟡 Chế độ Local Demo (tài khoản mẫu: <code>demo</code> / <code>1234</code>). Điền biến Firebase trên Vercel để đồng bộ thật.';
    const st = getLocalStore();
    appData.config = st.config || {};
    syncHolidayFromConfig();
  }
}

let isAuthBusy = false;

function openAuthModal(tab = 'login') {
  switchAuthTab(tab);
  document.getElementById('authErr')?.classList.add('hidden');
  document.getElementById('authScreen')?.classList.remove('hidden');
}

function closeAuthModal() {
  document.getElementById('authScreen')?.classList.add('hidden');
}

async function handleLogin(e) {
  e.preventDefault();
  if (isAuthBusy) return;
  document.getElementById('authErr').classList.add('hidden');
  const username = document.getElementById('loginUser').value.trim().toLowerCase();
  const password = document.getElementById('loginPass').value;
  if (document.getElementById('rememberUserChk')?.checked) {
    localStorage.setItem('cosia_saved_user', username);
  } else {
    localStorage.removeItem('cosia_saved_user');
  }

  const btn = document.getElementById('loginSubmitBtn');
  isAuthBusy = true;
  if (btn) { btn.disabled = true; btn.textContent = '⏳ Đang đăng nhập...'; }

  try {
    if (cloudMode) {
      const r = await fetch('/api/auth?action=login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password, deviceId: getDeviceId() })
      });
      const j = await r.json();
      if (!j.ok) return showAuthErr(j.error || 'Đăng nhập thất bại.');
      authToken = j.token; currentUser = j.user;
      localStorage.setItem('edupro_user_token', authToken);
      sessionStorage.removeItem('cosia_welcome_shown');
      closeAuthModal();
      toast('✅ Đăng nhập thành công! Chào mừng trở lại');
      await enterApp(true);
    } else {
      const st = getLocalStore();
      const u = st.users.find(x => x.username === username && x.password === password);
      if (!u) return showAuthErr('Sai tài khoản hoặc mật khẩu.');
      if (u.status === 'locked') return showAuthErr('Tài khoản này đã bị khóa.');
      currentUser = u;
      localStorage.setItem('edupro_local_user', username);
      sessionStorage.removeItem('cosia_welcome_shown');
      closeAuthModal();
      toast('✅ Đăng nhập thành công! Chào mừng trở lại');
      await enterApp(true);
    }
  } catch {
    showAuthErr('Không kết nối được máy chủ.');
  } finally {
    isAuthBusy = false;
    if (btn) { btn.disabled = false; btn.textContent = 'Đăng nhập →'; }
  }
}

async function handleRegister(e) {
  e.preventDefault();
  if (isAuthBusy) return;
  document.getElementById('authErr').classList.add('hidden');
  const fullName = document.getElementById('regFullName').value.trim();
  const username = document.getElementById('regUser').value.trim()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .toLowerCase().replace(/[^a-z0-9_.-]/g, '');
  const contact = document.getElementById('regContact').value.trim();
  const password = document.getElementById('regPass').value;
  localStorage.setItem('cosia_saved_user', username);

  const btn = document.getElementById('regSubmitBtn');
  isAuthBusy = true;
  if (btn) { btn.disabled = true; btn.textContent = '⏳ Đang tạo tài khoản...'; }

  try {
    if (cloudMode) {
      const r = await fetch('/api/auth?action=register', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName, username, contact, password, deviceId: getDeviceId() })
      });
      const j = await r.json();
      if (!j.ok) return showAuthErr(j.error || 'Đăng ký thất bại.');
      authToken = j.token; currentUser = j.user;
      localStorage.setItem('edupro_user_token', authToken);
      sessionStorage.removeItem('cosia_welcome_shown');
      closeAuthModal();
      toast('🎉 Tạo tài khoản thành công! Vào học thôi');
      await enterApp(true);
    } else {
      const st = getLocalStore();
      if (st.users.some(x => x.username === username)) return showAuthErr('Tên đăng nhập đã tồn tại.');
      const u = { username, fullName, contact, password, tier: 'free', unlockedTopics: [], topicCredit: 0, status: 'active' };
      st.users.push(u); saveLocalStore(st);
      currentUser = u; localStorage.setItem('edupro_local_user', username);
      sessionStorage.removeItem('cosia_welcome_shown');
      closeAuthModal();
      toast('🎉 Tạo tài khoản thành công!');
      await enterApp(true);
    }
  } catch {
    showAuthErr('Không kết nối được máy chủ.');
  } finally {
    isAuthBusy = false;
    if (btn) { btn.disabled = false; btn.textContent = 'Tạo tài khoản ngay →'; }
  }
}

function handleLogout() {
  authToken = ''; currentUser = null;
  localStorage.removeItem('edupro_user_token');
  localStorage.removeItem('edupro_local_user');
  sessionStorage.removeItem('cosia_welcome_shown');
  clearInterval(orderPollTimer);

  holidayEnabled = localStorage.getItem('cosia_holiday_cached') === '1';
  applyHolidayTheme();
  enterApp(false);
  toast('👋 Đã đăng xuất — bạn vẫn có thể xem thử 6 bài FREE!');
}

async function enterApp(showAnnouncement = false) {
  if (cloudMode) {
    const hdrs = authToken ? { Authorization: 'Bearer ' + authToken } : {};
    const r = await fetch('/api/courses?t=' + Date.now(), { headers: hdrs, cache: 'no-store' });
    const j = await r.json();
    if (!j.ok) {
      if (r.status === 503) {
        cloudMode = false;
        const st = getLocalStore();
        appData = { config: st.config, vouchers: st.vouchers, topics: st.topics };
      } else if (authToken) {
        authToken = ''; currentUser = null;
        localStorage.removeItem('edupro_user_token');
        localStorage.removeItem('cosia_fast_cache');
        toast('⚠️ ' + (j.error || 'Phiên đăng nhập hết hạn.'));
        return enterApp(false);
      } else {
        return toast('❌ ' + (j.error || 'Không tải được dữ liệu khóa học.'));
      }
    } else {
      appData = { config: j.config || {}, vouchers: j.vouchers || [], topics: j.topics || [] };
      try {
        localStorage.setItem('cosia_fast_cache', JSON.stringify({
          appData,
          user: currentUser,
          ts: Date.now()
        }));
      } catch {}
    }
  } else {
    const st = getLocalStore();
    appData = { config: st.config, vouchers: st.vouchers, topics: st.topics };
  }

  syncHolidayFromConfig();
  applyUiTheme(appData.config.uiTheme || 'classic');

  document.getElementById('authScreen').classList.add('hidden');
  document.getElementById('mainApp').classList.remove('hidden');
  updateUserHeader();

  if (!curTopicId && appData.topics.length) {
    try {
      const saved = JSON.parse(localStorage.getItem('cosia_last_' + (currentUser?.username || 'guest')) || 'null');
      const foundT = saved && appData.topics.find(t => t.id === saved.tId);
      const foundL = foundT && (foundT.lessons || []).find(l => l.id === saved.lId);
      if (foundT && foundL) {
        curTopicId = foundT.id;
        curLessonId = foundL.id;
        curPartIdx = 0;
      }
    } catch {}
    if (!curTopicId && appData.topics[0].lessons?.length) {
      curTopicId = appData.topics[0].id;
      curLessonId = appData.topics[0].lessons[0].id;
      curPartIdx = 0;
    }
  }
  if (uiTheme === 'glass3d') {
    showNetflixHub();
  } else {
    showPlayerWorkspace();
    renderLesson();
  }

  if (showAnnouncement) {
    openWelcomeModal(false);
  }
}

function updateUserHeader() {
  const site = appData.config.siteName || 'COSIA PRO';
  document.getElementById('navSiteName').textContent = site;
  const heroSite = document.getElementById('heroSiteName');
  if (heroSite) heroSite.textContent = site;

  const isLoggedIn = Boolean(currentUser);
  document.getElementById('userPillBtn')?.classList.toggle('hidden', !isLoggedIn);
  document.getElementById('logoutBtn')?.classList.toggle('hidden', !isLoggedIn);
  document.getElementById('guestLoginBtn')?.classList.toggle('hidden', isLoggedIn);

  if (!isLoggedIn) {
    document.getElementById('upgradeBtn').textContent = '⭐ Mở PRO';
    return;
  }

  const isPro = currentUser?.tier === 'pro';
  const unlockedCount = Array.isArray(currentUser?.unlockedTopics) ? currentUser.unlockedTopics.length : 0;
  const name = currentUser?.fullName || currentUser?.username || 'Học viên';
  document.getElementById('userDisplayName').textContent = name;
  document.getElementById('userAvatar').textContent = name.charAt(0).toUpperCase();

  const tb = document.getElementById('userTierBadge');
  if (isPro) {
    tb.textContent = '⭐ Full PRO';
    tb.className = 'badge badge-pro';
  } else if (unlockedCount > 0) {
    tb.textContent = `Đã mở ${unlockedCount} chuyên đề`;
    tb.className = 'badge badge-free';
  } else {
    tb.textContent = 'Hạng Thường';
    tb.className = 'badge badge-std';
  }
  document.getElementById('upgradeBtn').textContent = isPro ? '⭐ Gia hạn' : '⭐ Mở PRO';
}

function switchTab(tab) {
  ['topics', 'docs', 'notes', 'qa'].forEach(t => document.getElementById('pane-' + t)?.classList.toggle('hidden', t !== tab));
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  document.querySelectorAll('.mobile-nav button').forEach(b => b.classList.toggle('active', b.dataset.mtab === tab));
  if (tab === 'qa') loadTopicQa();
}

function getCurrentObjects() {
  const topic = appData.topics.find(t => t.id === curTopicId) || appData.topics[0];
  const lesson = topic?.lessons?.find(l => l.id === curLessonId) || topic?.lessons?.[0];
  return { topic, lesson };
}

function isLessonPro(lesson) {
  if (!lesson) return true;
  return lesson.tier !== 'free';
}

function isLessonHasFree(lesson) {
  if (!lesson) return false;
  if (!isLessonPro(lesson)) return true;
  return Array.isArray(lesson.videos) && lesson.videos.some(v => v.tier === 'free');
}

function hasTopicAccess(topicId) {
  if (currentUser?.tier === 'pro') return true;
  const unlocked = Array.isArray(currentUser?.unlockedTopics) ? currentUser.unlockedTopics : [];
  return unlocked.includes(topicId);
}

function canAccess(lesson, topicId) {
  if (!lesson) return false;
  if (!isLessonPro(lesson)) return true;
  return hasTopicAccess(topicId || curTopicId);
}

function resetPlayers() {
  const stage = document.getElementById('videoStage');
  const exitBtn = document.getElementById('exitPseudoFsBtn');
  const videoEl = document.getElementById('videoPlayer');
  const embedEl = document.getElementById('embedPlayer');
  const shieldEl = document.getElementById('videoShield');
  const driveShieldEl = document.getElementById('drivePopoutShield');

  stage.classList.remove('pseudo-fullscreen');
  if (exitBtn) exitBtn.classList.add('hidden');
  document.body.style.overflow = '';

  if (hlsInstance) { hlsInstance.destroy(); hlsInstance = null; }
  videoEl.pause();
  videoEl.removeAttribute('src');
  videoEl.classList.add('hidden');

  embedEl.onload = null;
  embedEl.removeAttribute('src');
  embedEl.classList.add('hidden');

  shieldEl.classList.add('hidden');
  driveShieldEl.classList.add('hidden');
  setDocMode(false);
}

function renderLesson() {
  const { topic, lesson } = getCurrentObjects();
  renderTopics();
  updateProgressBar();
  if (!topic || !lesson) {
    document.getElementById('crumbLesson').textContent = 'Chưa có bài học nào';
    return;
  }
  curTopicId = topic.id; curLessonId = lesson.id;
  try {
    localStorage.setItem('cosia_last_' + (currentUser?.username || 'guest'), JSON.stringify({ tId: topic.id, lId: lesson.id }));
  } catch {}
  document.getElementById('crumbTopic').textContent = topic.title;
  document.getElementById('crumbLesson').textContent = lesson.title;

  const proLesson = isLessonPro(lesson);
  const lessonAllowed = canAccess(lesson, topic.id);
  const videos = lesson.videos || [];
  if (curPartIdx >= videos.length) curPartIdx = 0;
  const curPartObj = videos[curPartIdx] || {};
  const allowed = lessonAllowed || curPartObj.tier === 'free';

  const cb = document.getElementById('crumbTier');
  if (!lessonAllowed && curPartObj.tier === 'free') {
    cb.textContent = '✅ HỌC THỬ FREE';
    cb.className = 'badge badge-free';
  } else {
    cb.textContent = proLesson ? '⭐ HẠNG PRO' : 'MIỄN PHÍ';
    cb.className = 'badge ' + (proLesson ? 'badge-pro' : 'badge-free');
  }

  document.getElementById('partsStrip').innerHTML = videos.map((v, i) => {
    const partFree = !lessonAllowed && v.tier === 'free';
    const partLocked = !lessonAllowed && v.tier !== 'free';
    const tag = partFree ? ' · FREE' : (partLocked ? ' 🔒' : '');
    return `<button class="part-chip ${i === curPartIdx ? 'active' : ''}" onclick="selectPart(${i})">${i + 1}. ${v.title}${v.duration ? ' (' + v.duration + ')' : ''}${tag}</button>`;
  }).join('') || '<span style="font-size:12.5px;color:var(--muted);">Chưa có nội dung</span>';

  document.getElementById('lessonNoteView').textContent = lesson.note || 'Chưa có ghi chú cho bài học này.';
  const cloudNote = (currentUser?.lessonNotes && currentUser.lessonNotes[lesson.id]) || '';
  document.getElementById('personalNote').value = localStorage.getItem('edupro_note_' + lesson.id) || cloudNote;

  const topicPrice = Number(topic.price || 0);
  const filesList = document.getElementById('filesList');
  if (!allowed) {
    filesList.innerHTML = `<div style="text-align:center;padding:28px 14px;border:1px dashed var(--border);border-radius:14px;">
      <div style="font-size:28px;margin-bottom:8px;">🔒</div>
      <div style="font-size:14px;font-weight:700;margin-bottom:6px;">Tài liệu thuộc chuyên đề trả phí</div>
      <p style="font-size:12.5px;color:var(--muted);margin-bottom:12px;">Mua lẻ chuyên đề này${topicPrice ? ' (' + fmtVND(topicPrice) + ')' : ''} hoặc nâng cấp Full PRO để tải toàn bộ tài liệu.</p>
      <button class="btn btn-sm btn-pro" onclick="openUpgradeModal('${topic.id}')">⭐ Mở khóa ngay</button>
    </div>`;
    document.getElementById('btnDownloadAll').classList.add('hidden');
  } else {
    const curVid = videos[curPartIdx] || {};
    const vidFiles = Array.isArray(curVid.files) ? curVid.files : [];
    const commonFiles = Array.isArray(lesson.files) ? lesson.files : [];
    const allFiles = [...vidFiles, ...commonFiles];
    window._curFiles = allFiles;
    document.getElementById('btnDownloadAll').classList.toggle('hidden', allFiles.length === 0);

    const row = (f, idx) => `<div class="file-row">
      <div style="display:flex;align-items:center;gap:10px;min-width:0;">
        <div class="file-ext ${f.type || 'PDF'}">${f.type || 'FILE'}</div>
        <div style="min-width:0;">
          <div style="font-size:13px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${f.name}</div>
          <div style="font-size:11.5px;color:var(--muted);">${f.size || 'Tài liệu đính kèm'}</div>
        </div>
      </div>
      <button class="btn btn-sm btn-soft" onclick="downloadFile(${idx})">⬇️ Tải</button>
    </div>`;

    let html = '';
    if (vidFiles.length) {
      html += `<div style="font-size:12px;font-weight:700;color:var(--primary);margin-bottom:8px;">📎 Tài liệu của phần đang xem (${curVid.title})</div>`;
      html += vidFiles.map((f, i) => row(f, i)).join('');
    }
    if (commonFiles.length) {
      html += `<div style="font-size:12px;font-weight:700;color:var(--muted);margin:12px 0 8px;">📁 Tài liệu chung của bài học</div>`;
      html += commonFiles.map((f, i) => row(f, vidFiles.length + i)).join('');
    }
    filesList.innerHTML = html || '<div style="font-size:13px;color:var(--muted);text-align:center;padding:24px;">Phần này chưa có tệp tài liệu tải về.</div>';
  }

  resetPlayers();
  const videoEl = document.getElementById('videoPlayer');
  const embedEl = document.getElementById('embedPlayer');
  const overlay = document.getElementById('videoOverlay');
  const directControls = document.getElementById('directControls');
  const embedHint = document.getElementById('embedHint');
  const insertTsBtn = document.getElementById('insertTsBtn');

  if (!allowed) {
    currentSourceType = 'none';
    overlay.classList.remove('hidden');
    document.getElementById('overlayTag').textContent = '🔒 NỘI DUNG CHUYÊN ĐỀ PRO';
    document.getElementById('overlayTitle').textContent = lesson.title;
    const rawPro = Number(appData.config.proPrice || 75000);
    const credit = Math.min(Number(currentUser?.topicCredit || 0), Math.floor(rawPro * 0.5));
    const fullProNet = Math.max(0, rawPro - credit);
    document.getElementById('overlayDesc').textContent = topicPrice > 0
      ? `Mua lẻ riêng "${topic.title}" chỉ ${fmtVND(topicPrice)} hoặc nâng cấp Full PRO (${fmtVND(fullProNet)}) để mở toàn bộ khóa học.`
      : 'Bài giảng này nằm trong gói Full PRO. Hãy nâng cấp để mở khóa toàn bộ video, đề luyện tập và tài liệu.';

    let btnsHtml = '';
    if (topicPrice > 0) {
      btnsHtml += `<button class="btn btn-primary" onclick="openUpgradeModal('${topic.id}')">🔓 Mua lẻ chuyên đề (${fmtVND(topicPrice)})</button>`;
    }
    btnsHtml += `<button class="btn btn-pro" onclick="openUpgradeModal('ALL')">⭐ Full PRO (${fmtVND(fullProNet)})</button>`;
    document.getElementById('overlayActions').innerHTML = btnsHtml;
    document.getElementById('tsBox').classList.add('hidden');
    return;
  }

  const curItem = videos[curPartIdx] || {};
  const parsed = parseVideoSource(curItem.url || '');
  currentSourceType = parsed.type;
  const isEmbed = parsed.type === 'youtube' || parsed.type === 'drive' || parsed.type === 'pdf';

  directControls.classList.toggle('hidden', isEmbed);
  embedHint.classList.toggle('hidden', !isEmbed);
  insertTsBtn.classList.toggle('hidden', isEmbed);

  const tss = lesson.timestamps || [];
  document.getElementById('tsBox').classList.toggle('hidden', isEmbed || tss.length === 0);
  document.getElementById('tsStrip').innerHTML = tss.map(t => `<button class="ts-chip" onclick="jumpToTime(${t.time})">${t.label}</button>`).join('');

  if (parsed.type === 'none') {
    overlay.classList.remove('hidden');
    document.getElementById('overlayTag').textContent = proLesson ? '⭐ ĐÃ MỞ KHÓA' : '✅ BÀI HỌC MIỄN PHÍ';
    document.getElementById('overlayTitle').textContent = curItem.title || lesson.title;
    document.getElementById('overlayDesc').textContent = 'Phần này chưa được gắn đường dẫn phát hợp lệ. Giảng viên sẽ cập nhật sớm.';
    document.getElementById('overlayActions').innerHTML = '';
  } else if (isEmbed) {
    overlay.classList.add('hidden');
    videoEl.classList.add('hidden');
    document.getElementById('videoShield').classList.add('hidden');
    const stageEl = document.getElementById('videoStage');
    if (stageEl) stageEl.classList.add('is-loading');
    embedEl.onload = () => { if (stageEl) stageEl.classList.remove('is-loading'); };
    embedEl.src = parsed.embedUrl;
    embedEl.classList.remove('hidden');
    if (parsed.type === 'drive') {
      document.getElementById('drivePopoutShield').classList.remove('hidden');
    }
    const looksLikeDoc = parsed.type === 'pdf' || /\b(đề|de\s*bai|phiếu|tài\s*liệu|pdf)\b/i.test(`${curItem.title || ''} ${lesson.title || ''}`);
    if (looksLikeDoc) setDocMode(true);
  } else {
    overlay.classList.add('hidden');
    embedEl.classList.add('hidden');
    videoEl.classList.remove('hidden');
    document.getElementById('videoShield').classList.add('hidden');
    if (parsed.embedUrl.endsWith('.m3u8') && window.Hls && Hls.isSupported()) {
      hlsInstance = new Hls(); hlsInstance.loadSource(parsed.embedUrl); hlsInstance.attachMedia(videoEl);
    } else {
      videoEl.src = parsed.embedUrl;
      videoEl.load();
    }
    videoEl.onended = () => {
      if (document.getElementById('autoNextPart').checked && curPartIdx + 1 < videos.length) {
        curPartIdx++; renderLesson();
      }
    };
  }
}

function renderTopics() {
  const q = (document.getElementById('topicSearch').value || '').toLowerCase().trim();
  const doneSet = new Set(getCompletedLessons());
  document.getElementById('topicsAccordion').innerHTML = (appData.topics || []).map(t => {
    const lessons = (t.lessons || []).filter(l => !q || t.title.toLowerCase().includes(q) || l.title.toLowerCase().includes(q));
    if (q && !lessons.length) return '';
    const topicOpen = hasTopicAccess(t.id);
    const tPrice = Number(t.price || 0);
    return `<div class="topic-box">
      <button class="topic-head" onclick="this.nextElementSibling.classList.toggle('hidden')">
        <span>${t.title}</span>
        <div style="display:flex;align-items:center;gap:5px;flex-shrink:0;">
          ${!topicOpen && tPrice > 0 ? `<span class="badge badge-pro">${fmtVND(tPrice)}</span>` : ''}
          ${topicOpen && currentUser?.tier !== 'pro' ? `<span class="badge badge-free">Đã mở</span>` : ''}
          <span class="badge badge-std">${lessons.length} bài</span>
        </div>
      </button>
      <div class="${(!q && t.id !== curTopicId) ? 'hidden' : ''}">${lessons.map(l => {
        const pro = isLessonPro(l);
        const hasFreeVideo = Array.isArray(l.videos) && l.videos.some(v => v.tier === 'free');
        const locked = pro && !topicOpen && !hasFreeVideo;
        const done = doneSet.has(l.id);
        const badgeCls = (!pro || (hasFreeVideo && !topicOpen)) ? 'badge-free' : 'badge-pro';
        const badgeTxt = !pro ? 'FREE' : (hasFreeVideo && !topicOpen ? 'HỌC THỬ' : 'PRO');
        return `<button class="lesson-item ${l.id === curLessonId ? 'active' : ''}" onclick="selectLesson('${t.id}','${l.id}')">
          <span>${done ? '✓ ' : (locked ? '🔒 ' : '')}${l.title}</span>
          <span class="badge ${badgeCls}">${badgeTxt}</span>
        </button>`;
      }).join('')}</div>
    </div>`;
  }).join('') || '<div style="text-align:center;color:var(--muted);padding:20px;">Chưa có chủ đề nào.</div>';
}

function selectLesson(tId, lId) {
  curTopicId = tId;
  curLessonId = lId;
  curPartIdx = 0;
  const topic = (appData.topics || []).find(t => t.id === tId);
  const lesson = topic && (topic.lessons || []).find(l => l.id === lId);
  if (lesson && !canAccess(lesson, tId) && Array.isArray(lesson.videos)) {
    const freeIdx = lesson.videos.findIndex(v => v.tier === 'free');
    if (freeIdx >= 0) curPartIdx = freeIdx;
  }
  renderLesson();
}
function selectPart(i) { curPartIdx = i; renderLesson(); }
function togglePlay() { if (currentSourceType !== 'direct') return; const v = document.getElementById('videoPlayer'); if (!v.src && !hlsInstance) return; v.paused ? v.play() : v.pause(); }
function seekBy(s) { if (currentSourceType !== 'direct') return; const v = document.getElementById('videoPlayer'); v.currentTime = Math.max(0, (v.currentTime || 0) + s); }
function jumpToTime(sec) { if (currentSourceType !== 'direct') return; const v = document.getElementById('videoPlayer'); v.currentTime = sec; v.play().catch(() => {}); }
function setSpeed(rate, btn) { document.getElementById('videoPlayer').playbackRate = rate; document.querySelectorAll('.speed-btn').forEach(b => b.classList.remove('active')); btn.classList.add('active'); }
function flatLessons() { const a = []; (appData.topics || []).forEach(t => (t.lessons || []).forEach(l => a.push({ tId: t.id, lId: l.id }))); return a; }
function prevLesson() { const a = flatLessons(), i = a.findIndex(x => x.lId === curLessonId); if (i > 0) selectLesson(a[i-1].tId, a[i-1].lId); }
function nextLesson() { const a = flatLessons(), i = a.findIndex(x => x.lId === curLessonId); if (i >= 0 && i < a.length - 1) selectLesson(a[i+1].tId, a[i+1].lId); }

function downloadFile(idx) {
  const f = (window._curFiles || [])[idx]; if (!f) return;
  if (f.url) { const a = document.createElement('a'); a.href = f.url; a.download = f.name; a.target = '_blank'; a.click(); toast('Đang tải: ' + f.name); }
  else toast('Tài liệu này chưa gắn link tải thật.');
}
function downloadAllFiles() { (window._curFiles || []).forEach((_, i) => setTimeout(() => downloadFile(i), i * 300)); }

document.getElementById('personalNote').addEventListener('input', (e) => {
  const val = e.target.value;
  localStorage.setItem('edupro_note_' + curLessonId, val);
  if (currentUser) {
    currentUser.lessonNotes = currentUser.lessonNotes || {};
    currentUser.lessonNotes[curLessonId] = val;
  }
  clearTimeout(_noteSyncTimer);
  _noteSyncTimer = setTimeout(() => syncProgressToCloud({ lessonId: curLessonId, note: val }), 900);
});
function insertTimestampNote() {
  const v = document.getElementById('videoPlayer'), ta = document.getElementById('personalNote');
  const s = Math.floor(v.currentTime || 0);
  const ts = String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
  ta.value += (ta.value ? '\n' : '') + `[${ts}] `; ta.focus();
  localStorage.setItem('edupro_note_' + curLessonId, ta.value);
}
function exportPersonalNote() {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([document.getElementById('personalNote').value || ''], { type: 'text/plain;charset=utf-8' }));
  a.download = `GhiChu_${curLessonId}.txt`; a.click();
}

// COUNTDOWN TIMER FOR PROMO
function startPromoCountdown() {
  const mins = Number(appData.config.promoMinutes || 0);
  const box = document.getElementById('promoCountdownBox');
  const timerEl = document.getElementById('promoCountdownTimer');
  clearInterval(countdownTimerId);
  if (!mins || mins <= 0) {
    box.classList.add('hidden');
    return;
  }
  box.classList.remove('hidden');
  let deadline = Number(sessionStorage.getItem('cosia_promo_deadline') || 0);
  if (!deadline || deadline < Date.now()) {
    deadline = Date.now() + mins * 60000;
    sessionStorage.setItem('cosia_promo_deadline', String(deadline));
  }
  const tick = () => {
    const left = Math.max(0, Math.floor((deadline - Date.now()) / 1000));
    const m = String(Math.floor(left / 60)).padStart(2, '0');
    const s = String(left % 60).padStart(2, '0');
    timerEl.textContent = `${m}:${s}`;
    if (left <= 0) {
      deadline = Date.now() + mins * 60000;
      sessionStorage.setItem('cosia_promo_deadline', String(deadline));
    }
  };
  tick();
  countdownTimerId = setInterval(tick, 1000);
}

// UPGRADE / SINGLE TOPIC MODAL (WITH 50% MAX CREDIT DEDUCTION & STRIKE PRICE)
function openUpgradeModal(preferredTarget = 'ALL') {
  if (!currentUser) {
    toast('🔑 Đăng nhập hoặc tạo tài khoản (10 giây) để mở khóa gói học!');
    return openAuthModal('login');
  }
  openModal('upgradeModal');
  document.getElementById('qrResultBox').classList.add('hidden');
  document.getElementById('voucherMsg').textContent = '';
  startPromoCountdown();

  const box = document.getElementById('proAlreadyBox');
  if (currentUser?.tier === 'pro') {
    const exp = currentUser.proExpiresAt ? new Date(currentUser.proExpiresAt).toLocaleDateString('vi-VN') : 'Vĩnh viễn';
    box.textContent = `✅ Tài khoản của bạn đang ở hạng Full PRO (Hạn đến: ${exp}). Bạn có thể gia hạn thêm ngày nếu muốn.`;
    box.classList.remove('hidden');
  } else {
    box.classList.add('hidden');
  }

  const rawProPrice = Number(appData.config.proPrice || 75000);
  const origProPrice = Number(appData.config.originalProPrice || 0);
  const credit = Math.min(Number(currentUser?.topicCredit || 0), Math.floor(rawProPrice * 0.5));
  const netProPrice = Math.max(0, rawProPrice - credit);
  const proDays = Number(appData.config.proDays || 180);
  const unlocked = Array.isArray(currentUser?.unlockedTopics) ? currentUser.unlockedTopics : [];
  const sellableTopics = (appData.topics || []).filter(t => Number(t.price) > 0 && !unlocked.includes(t.id));

  let cards = [{
    id: 'ALL',
    isPro: true,
    title: '⭐ Gói Full PRO Toàn Khóa',
    sub: `Mở 100% chuyên đề & đề (${proDays} ngày)`,
    price: netProPrice,
    strikePrice: origProPrice > netProPrice ? origProPrice : 0,
    creditDeducted: credit
  }];

  sellableTopics.forEach(t => {
    cards.push({
      id: t.id,
      isPro: false,
      title: `🔓 ${t.title}`,
      sub: 'Mua lẻ trọn bộ bài giảng & đề chuyên đề này',
      price: Number(t.price),
      strikePrice: 0,
      creditDeducted: 0
    });
  });

  if (preferredTarget !== 'ALL' && cards.some(c => c.id === preferredTarget)) {
    selectedTargetTopicId = preferredTarget;
  } else {
    selectedTargetTopicId = 'ALL';
  }

  window._pkgCards = cards;
  renderPackageCards();
}

function renderPackageCards() {
  const cards = window._pkgCards || [];
  document.getElementById('pkgSelectorGrid').innerHTML = cards.map(c => `
    <div class="pkg-card ${c.isPro ? 'pro-card' : ''} ${c.id === selectedTargetTopicId ? 'active' : ''}" onclick="selectPackage('${c.id}')">
      <div class="pkg-title">${c.title}</div>
      <div class="pkg-sub">${c.sub}</div>
      <div class="pkg-price">
        ${c.strikePrice ? `<span class="strike-price">${fmtVND(c.strikePrice)}</span>` : ''}
        ${fmtVND(c.price)}
      </div>
    </div>
  `).join('');

  const activePkg = cards.find(c => c.id === selectedTargetTopicId) || cards[0];
  if (activePkg) {
    document.getElementById('selectedPkgName').textContent = activePkg.title;
    document.getElementById('selectedPkgDesc').textContent = activePkg.sub;
    const creditEl = document.getElementById('creditDeductedNote');
    if (activePkg.creditDeducted > 0) {
      creditEl.textContent = `🎁 Đã bù trừ -${fmtVND(activePkg.creditDeducted)} từ chuyên đề lẻ (tối đa 50% giá PRO)`;
      creditEl.classList.remove('hidden');
    } else {
      creditEl.classList.add('hidden');
    }
    previewVoucher();
  }
}

function selectPackage(id) {
  selectedTargetTopicId = id;
  document.getElementById('qrResultBox').classList.add('hidden');
  renderPackageCards();
}

function getActivePkg() {
  const cards = window._pkgCards || [];
  return cards.find(c => c.id === selectedTargetTopicId) || { price: Number(appData.config.proPrice || 75000), strikePrice: 0 };
}

function switchUpgradeTab(t) {
  document.getElementById('upPaneQr').classList.toggle('hidden', t !== 'qr');
  document.getElementById('upPaneKey').classList.toggle('hidden', t !== 'key');
  document.getElementById('upTabQr').className = 'btn btn-sm ' + (t === 'qr' ? 'btn-primary' : '');
  document.getElementById('upTabKey').className = 'btn btn-sm ' + (t === 'key' ? 'btn-primary' : '');
}

function previewVoucher() {
  const code = document.getElementById('voucherInput').value.trim().toUpperCase();
  const pkg = getActivePkg();
  const base = Number(pkg.price);
  const strikeEl = document.getElementById('strikePriceDisplay');
  const msg = document.getElementById('voucherMsg');

  if (!code) {
    msg.textContent = '';
    if (pkg.strikePrice > base) {
      strikeEl.textContent = fmtVND(pkg.strikePrice);
      strikeEl.classList.remove('hidden');
    } else {
      strikeEl.classList.add('hidden');
    }
    document.getElementById('proPriceDisplay').textContent = fmtVND(base);
    return;
  }

  const v = (appData.vouchers || []).find(x => x.code === code);
  if (!v) {
    msg.style.color = 'var(--danger)';
    msg.textContent = 'Mã giảm giá không hợp lệ.';
    document.getElementById('proPriceDisplay').textContent = fmtVND(base);
    return;
  }

  const scope = v.scope || 'ANY';
  if (scope !== 'ANY' && scope !== selectedTargetTopicId) {
    const targetName = scope === 'ALL'
      ? 'Gói Full PRO toàn khóa'
      : ((appData.topics || []).find(t => t.id === scope)?.title || 'chuyên đề chỉ định');
    msg.style.color = 'var(--danger)';
    msg.textContent = `Mã ${v.code} chỉ áp dụng cho: ${targetName}.`;
    document.getElementById('proPriceDisplay').textContent = fmtVND(base);
    return;
  }

  const final = v.type === 'percent' ? Math.max(0, Math.round(base * (100 - v.value) / 100)) : Math.max(0, base - Number(v.value));
  const topStrike = Math.max(base, Number(pkg.strikePrice || 0));
  if (topStrike > final) {
    strikeEl.textContent = fmtVND(topStrike);
    strikeEl.classList.remove('hidden');
  } else {
    strikeEl.classList.add('hidden');
  }
  document.getElementById('proPriceDisplay').textContent = fmtVND(final);
  msg.style.color = 'var(--success)';
  msg.textContent = `Đã áp dụng mã ${v.code}!`;
}

let qrExpireTimerId = null;

function copyPayField(elId, label) {
  const val = document.getElementById(elId)?.textContent?.trim();
  if (!val || val === '—') return;
  navigator.clipboard?.writeText(val);
  toast(`📋 Đã copy ${label}: ${val}`);
}

async function downloadQrImage() {
  const imgUrl = document.getElementById('qrImg')?.src;
  if (!imgUrl) return;
  try {
    toast('⏳ Đang tải ảnh QR về máy...');
    const res = await fetch(imgUrl);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `VietQR_${currentOrderCode || 'COSIA'}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast('✅ Đã lưu ảnh QR! Mở app Ngân hàng → Quét QR từ thư viện ảnh.');
  } catch {
    window.open(imgUrl, '_blank');
  }
}

function startQrExpireCountdown() {
  clearInterval(qrExpireTimerId);
  let left = 15 * 60;
  const el = document.getElementById('qrExpireTimer');
  const tick = () => {
    const m = String(Math.floor(left / 60)).padStart(2, '0');
    const s = String(left % 60).padStart(2, '0');
    if (el) el.textContent = `${m}:${s}`;
    if (left <= 0) {
      clearInterval(qrExpireTimerId);
      if (el) el.textContent = 'Hết hạn';
    }
    left--;
  };
  tick();
  qrExpireTimerId = setInterval(tick, 1000);
}

async function createProOrder() {
  const voucherCode = document.getElementById('voucherInput').value.trim().toUpperCase();
  if (!cloudMode) {
    return toast('Chế độ Demo: hãy nhập mã PRO-DEMO-2026 ở tab "Nhập mã kích hoạt PRO" để thử.');
  }

  const btn = document.getElementById('btnCreateOrder');
  btn.disabled = true;
  btn.textContent = '⏳ Đang tạo mã VietQR...';

  try {
    const r = await fetch('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + authToken },
      body: JSON.stringify({ voucherCode, targetTopicId: selectedTargetTopicId })
    });
    const j = await r.json();
    if (!j.ok) return toast('❌ ' + (j.error || 'Không tạo được đơn.'));

    currentOrderCode = j.order.orderCode;
    const bank = j.bankInfo || appData.config || {};

    document.getElementById('qrImg').src = j.qrUrl;
    document.getElementById('qrBankId').textContent = bank.bankId || '—';
    document.getElementById('qrBankAcc').textContent = bank.bankAcc || '—';
    document.getElementById('qrBankName').textContent = bank.bankName || '—';
    document.getElementById('qrAmountText').textContent = fmtVND(j.order.finalAmount);
    document.getElementById('qrAmountRaw').textContent = String(j.order.finalAmount);
    document.getElementById('qrMemo').textContent = currentOrderCode;

    document.getElementById('qrPendingView').classList.remove('hidden');
    document.getElementById('qrSuccessView').classList.add('hidden');
    document.getElementById('qrResultBox').classList.remove('hidden');

    startQrExpireCountdown();
    document.getElementById('qrResultBox')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    clearInterval(orderPollTimer);
    orderPollTimer = setInterval(() => checkOrderNow(false), 4500);
  } catch {
    toast('❌ Lỗi kết nối máy chủ khi tạo mã QR.');
  } finally {
    btn.disabled = false;
    btn.textContent = '💳 Tạo mã VietQR thanh toán';
  }
}

async function checkOrderNow(manual = false) {
  if (!cloudMode || !currentOrderCode) return;
  if (manual) toast('🔄 Đang kiểm tra giao dịch...');
  try {
    const r = await fetch('/api/orders?code=' + encodeURIComponent(currentOrderCode), {
      headers: { Authorization: 'Bearer ' + authToken }
    });
    const j = await r.json();
    if (j.ok && j.order && j.order.status === 'paid') {
      clearInterval(orderPollTimer);
      clearInterval(qrExpireTimerId);

      document.getElementById('qrPendingView').classList.add('hidden');
      document.getElementById('qrSuccessView').classList.remove('hidden');

      closeModal('upgradeModal');
      showRiceSuccessPopup(j.order.packageLabel || 'Gói Full PRO', j.order.orderCode, j.order.paidAmount || j.order.finalAmount);
      triggerGoldenBurst();
      toast('🍚 Góp gạo thành công! Đã mở khóa gói học!');
      await refreshSessionAndCourses(false);
    } else if (manual) {
      toast('⏳ Chưa thấy giao dịch vào, hệ thống vẫn đang tự động theo dõi...');
    }
  } catch {}
}

async function redeemProKey() {
  const key = document.getElementById('redeemKeyInput').value.trim().toUpperCase();
  if (!key) return toast('Vui lòng nhập mã kích hoạt PRO.');
  if (cloudMode) {
    const r = await fetch('/api/auth?action=redeem', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + authToken },
      body: JSON.stringify({ key })
    });
    const j = await r.json();
    if (!j.ok) return toast('❌ ' + (j.error || 'Mã không hợp lệ.'));
    currentUser = j.user;
    closeModal('upgradeModal');
    showRiceSuccessPopup('Gói Full PRO toàn khóa', key, 0);
    triggerGoldenBurst();
    toast('🍚 Góp gạo thành công! ' + (j.message || 'Đã lên hạng PRO!'));
    await enterApp(false);
  } else {
    const st = getLocalStore();
    const k = st.keys.find(x => x.code === key && x.status === 'active');
    if (!k) return toast('❌ Mã Demo hợp lệ là: PRO-DEMO-2026');
    const u = st.users.find(x => x.username === currentUser.username);
    if (u) { u.tier = 'pro'; u.proExpiresAt = Date.now() + 180 * 86400000; currentUser = u; saveLocalStore(st); }
    triggerGoldenBurst();
    closeModal('upgradeModal');
    await enterApp(false);
    toast('🍚 Góp gạo thành công! Đã nâng cấp lên hạng PRO!');
  }
}
  
function showRiceSuccessPopup(pkgName, orderCode, amount) {
  const pkgEl = document.getElementById('ricePkgLabel');
  const metaEl = document.getElementById('riceOrderMeta');
  if (pkgEl) pkgEl.textContent = pkgName || 'Gói Full PRO toàn khóa';
  if (metaEl) {
    const parts = [];
    if (orderCode) parts.push('Mã: ' + orderCode);
    if (amount) parts.push('Số tiền: ' + fmtVND(amount));
    metaEl.textContent = parts.join(' • ') || 'Đã kích hoạt tự động';
  }
  openModal('riceSuccessModal');
}

function contactAdmin(type) {
  if (currentOrderCode) navigator.clipboard?.writeText(currentOrderCode);
  window.open(type === 'zalo' ? (appData.config.zalo || 'https://zalo.me/') : (appData.config.fb || 'https://m.me/'), '_blank');
}

async function refreshSessionAndCourses(showAnnouncement = true) {
  if (!cloudMode || !authToken) return;
  const r = await fetch('/api/auth?action=me', { headers: { Authorization: 'Bearer ' + authToken } });
  const j = await r.json();
  if (!j.ok) {
    if (j.kicked) { toast('⚠️ ' + j.error); handleLogout(); }
    return;
  }
  currentUser = j.user;
  await enterApp(showAnnouncement);
}

// Dynamic Watermark
setInterval(() => {
  const wm = document.getElementById('watermark');
  if (!currentUser) return;
  wm.textContent = `${currentUser.username} • ${currentUser.tier.toUpperCase()} • ${new Date().toLocaleTimeString('vi-VN')}`;
  wm.style.top = (10 + Math.random() * 68) + '%';
  wm.style.left = (6 + Math.random() * 54) + '%';
}, 4500);

function renderAppFromState(showAnnouncement = false) {
  syncHolidayFromConfig();
  applyUiTheme(appData.config.uiTheme || 'classic');
  document.getElementById('authScreen').classList.add('hidden');
  document.getElementById('mainApp').classList.remove('hidden');
  updateUserHeader();

  if (!curTopicId && appData.topics.length) {
    try {
      const saved = JSON.parse(localStorage.getItem('cosia_last_' + (currentUser?.username || 'guest')) || 'null');
      const foundT = saved && appData.topics.find(t => t.id === saved.tId);
      const foundL = foundT && (foundT.lessons || []).find(l => l.id === saved.lId);
      if (foundT && foundL) {
        curTopicId = foundT.id;
        curLessonId = foundL.id;
        curPartIdx = 0;
      }
    } catch {}
    if (!curTopicId && appData.topics[0].lessons?.length) {
      curTopicId = appData.topics[0].id;
      curLessonId = appData.topics[0].lessons[0].id;
      curPartIdx = 0;
    }
  }
  const inPlayer = !document.getElementById('playerWorkspace')?.classList.contains('hidden');
  if (uiTheme === 'glass3d' && !inPlayer) {
    showNetflixHub();
  } else {
    showPlayerWorkspace();
    renderLesson();
  }
  if (showAnnouncement) openWelcomeModal(false);
}

// INIT — INSTANT CACHE RENDER + SINGLE PARALLEL REFRESH
(async () => {
  const savedUser = localStorage.getItem('cosia_saved_user');
  if (savedUser && document.getElementById('loginUser')) {
    document.getElementById('loginUser').value = savedUser;
  }
  applyHolidayTheme();
  if (localStorage.getItem('edupro_theme') === 'dark' && !holidayEnabled) {
    document.getElementById('themeBtn').textContent = '☀️';
  }

  // 1. Instant 0ms paint from local cache if available
  let paintedFromCache = false;
  try {
    const cached = JSON.parse(localStorage.getItem('cosia_fast_cache') || 'null');
    if (cached && cached.appData && Array.isArray(cached.appData.topics) && cached.appData.topics.length) {
      appData = cached.appData;
      if (authToken && cached.user) currentUser = cached.user;
      renderAppFromState(false);
      paintedFromCache = true;
    }
  } catch {}

  // 2. Single parallel background sync (me + courses simultaneously!)
  cloudMode = true;
  try {
    const hdrs = authToken ? { Authorization: 'Bearer ' + authToken } : {};
    const reqs = [fetch('/api/courses?t=' + Date.now(), { headers: hdrs, cache: 'no-store' }).then(r => r.json().then(j => ({ status: r.status, j })))];
    if (authToken) {
      reqs.push(fetch('/api/auth?action=me&t=' + Date.now(), { headers: hdrs, cache: 'no-store' }).then(r => r.json().then(j => ({ status: r.status, j }))));
    }
    const [coursesRes, meRes] = await Promise.all(reqs);

    if (coursesRes.status === 503) {
      cloudMode = false;
      const st = getLocalStore();
      appData = { config: st.config, vouchers: st.vouchers, topics: st.topics };
      const saved = localStorage.getItem('edupro_local_user');
      if (saved) currentUser = st.users.find(x => x.username === saved) || null;
      renderAppFromState(false);
      return;
    }

    if (meRes) {
      if (meRes.j && meRes.j.ok) {
        currentUser = meRes.j.user;
      } else if (meRes.j && meRes.j.kicked) {
        toast('⚠️ ' + meRes.j.error);
        authToken = ''; currentUser = null;
        localStorage.removeItem('edupro_user_token');
        localStorage.removeItem('cosia_fast_cache');
        return enterApp(false);
      } else {
        authToken = ''; currentUser = null;
        localStorage.removeItem('edupro_user_token');
        return enterApp(false);
      }
    }

    if (coursesRes.j && coursesRes.j.ok) {
      appData = { config: coursesRes.j.config || {}, vouchers: coursesRes.j.vouchers || [], topics: coursesRes.j.topics || [] };
      try {
        localStorage.setItem('cosia_fast_cache', JSON.stringify({ appData, user: currentUser, ts: Date.now() }));
      } catch {}
      renderAppFromState(Boolean(currentUser) && !paintedFromCache);
      if (currentUser && paintedFromCache) openWelcomeModal(false);
    } else if (!paintedFromCache) {
      await enterApp(false);
    }
  } catch {
    if (!paintedFromCache) {
      await checkServerStatus();
      await enterApp(false);
    }
  }
})();


// ================= GLASSMORPHISM 3D · NETFLIX 13-TOPIC HUB =================
const NF_ICONS = ['⚡', '📈', 'log', '∫', 'sin', '🧊', '∑', 'lim', "f'", '{ }', 'Cⁿ', 'ℤ', '🏆'];
const NF_GRADS = [
  'linear-gradient(135deg,#06b6d4,#2563eb)',
  'linear-gradient(135deg,#6366f1,#9333ea)',
  'linear-gradient(135deg,#d946ef,#ec4899)',
  'linear-gradient(135deg,#f59e0b,#ea580c)',
  'linear-gradient(135deg,#10b981,#0d9488)',
  'linear-gradient(135deg,#0ea5e9,#4f46e5)',
  'linear-gradient(135deg,#8b5cf6,#d946ef)',
  'linear-gradient(135deg,#f43f5e,#f97316)',
  'linear-gradient(135deg,#22c55e,#059669)',
  'linear-gradient(135deg,#3b82f6,#06b6d4)',
  'linear-gradient(135deg,#a855f7,#6366f1)',
  'linear-gradient(135deg,#14b8a6,#0284c7)',
  'linear-gradient(135deg,#facc15,#f97316,#e11d48)'
];

function applyUiTheme(theme) {
  uiTheme = theme === 'glass3d' ? 'glass3d' : 'classic';
  localStorage.setItem('cosia_ui_theme', uiTheme);
  if (uiTheme === 'glass3d') {
    document.documentElement.setAttribute('data-ui', 'glass3d');
  } else {
    document.documentElement.removeAttribute('data-ui');
    const hub = document.getElementById('netflixHub');
    const back = document.getElementById('backToHubBar');
    const ws = document.getElementById('playerWorkspace');
    if (hub) hub.classList.add('hidden');
    if (back) back.classList.add('hidden');
    if (ws) ws.classList.remove('hidden');
  }
}

function setHubFilter(mode) {
  hubFilterMode = mode === 'free' ? 'free' : 'all';
  const a = document.getElementById('nfChipAll');
  const f = document.getElementById('nfChipFree');
  if (a) a.classList.toggle('active', hubFilterMode === 'all');
  if (f) f.classList.toggle('active', hubFilterMode === 'free');
  renderNetflixHub();
}

function renderNetflixHub() {
  const topics = appData.topics || [];
  const all = flatLessons();
  const doneSet = new Set(getCompletedLessons());
  const doneCount = all.filter(x => doneSet.has(x.lId)).length;
  const pct = all.length ? Math.round((doneCount / all.length) * 100) : 0;
  const freeTotal = topics.reduce((acc, t) => acc + (t.lessons || []).filter(l => isLessonHasFree(l)).length, 0);

  const elPct = document.getElementById('nfProgressPct');
  const elBar = document.getElementById('nfProgressBar');
  if (elPct) elPct.textContent = pct + '%';
  if (elBar) elBar.style.width = pct + '%';
  const elT = document.getElementById('nfStatTopics');
  const elL = document.getElementById('nfStatLessons');
  const elF = document.getElementById('nfStatFree');
  if (elT) elT.textContent = topics.length;
  if (elL) elL.textContent = all.length;
  if (elF) elF.textContent = freeTotal;

  const cur = getCurrentObjects();
  if (cur.topic && cur.lesson) {
    const tEl = document.getElementById('nfContinueTag');
    const hEl = document.getElementById('nfContinueTitle');
    if (tEl) tEl.textContent = '● TIẾP TỤC HỌC · ' + cur.topic.title.toUpperCase();
    if (hEl) hEl.textContent = cur.lesson.title;
  }

  const grid = document.getElementById('netflixTopicsGrid');
  if (!grid) return;

  const filtered = topics.filter(t => {
    if (hubFilterMode !== 'free') return true;
    return (t.lessons || []).some(l => isLessonHasFree(l));
  });

  grid.innerHTML = filtered.map((t, idx) => {
    const origIdx = topics.indexOf(t);
    const lessons = t.lessons || [];
    const freeCount = lessons.filter(l => isLessonHasFree(l)).length;
    const topicDone = lessons.filter(l => doneSet.has(l.id)).length;
    const topicOpen = hasTopicAccess(t.id);
    const price = Number(t.price || 0);
    const priceLabel = topicOpen
      ? '✅ ĐÃ MỞ'
      : (price > 0 ? Math.round(price / 1000) + 'K' : (freeCount === lessons.length && lessons.length > 0 ? 'FREE' : 'FULL PRO'));
    const cleanName = t.title.replace(/^Chuyên đề \d+:\s*/i, '');
    const icon = NF_ICONS[origIdx % NF_ICONS.length];
    const grad = NF_GRADS[origIdx % NF_GRADS.length];

    return `<div class="nf-card" onclick="openTopicFromHub('${t.id}')">
      <div class="nf-card-top">
        <div class="nf-icon" style="background:${grad}">${icon}</div>
        <div class="nf-badges">
          ${freeCount > 0 ? `<span class="nf-tag-free">✨ ${freeCount} FREE</span>` : ''}
          <span class="nf-tag-price">${priceLabel}</span>
        </div>
      </div>
      <div>
        <div class="nf-card-no">CHUYÊN ĐỀ ${String(origIdx + 1).padStart(2, '0')}</div>
        <div class="nf-card-title">${cleanName}</div>
      </div>
      <div class="nf-card-foot">
        <span>${lessons.length} bài${topicDone > 0 ? ` · ${topicDone} xong` : ''}</span>
        <span>Vào học →</span>
      </div>
    </div>`;
  }).join('') || '<div style="grid-column:1/-1;text-align:center;color:#94a3b8;padding:30px;">Chưa có chuyên đề phù hợp.</div>';
}

function showNetflixHub() {
  if (uiTheme !== 'glass3d') return;
  if (typeof resetPlayers === 'function') resetPlayers();
  renderNetflixHub();
  const hub = document.getElementById('netflixHub');
  if (hub) {
    hub.classList.remove('hidden', 'nf-view-anim');
    void hub.offsetWidth;
    hub.classList.add('nf-view-anim');
  }
  document.getElementById('playerWorkspace')?.classList.add('hidden');
  document.getElementById('backToHubBar')?.classList.add('hidden');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function showPlayerWorkspace() {
  document.getElementById('netflixHub')?.classList.add('hidden');
  const ws = document.getElementById('playerWorkspace');
  if (ws) {
    ws.classList.remove('hidden', 'nf-view-anim');
    void ws.offsetWidth;
    ws.classList.add('nf-view-anim');
  }
  const backBar = document.getElementById('backToHubBar');
  if (backBar) backBar.classList.toggle('hidden', uiTheme !== 'glass3d');
  const cur = getCurrentObjects();
  const lbl = document.getElementById('nfRoomTopicLabel');
  if (lbl && cur.topic) lbl.textContent = cur.topic.title;
}

// #3: Cursor-tracking glow on 13 topic cards
document.addEventListener('pointermove', (e) => {
  const card = e.target && e.target.closest ? e.target.closest('.nf-card') : null;
  if (!card) return;
  const r = card.getBoundingClientRect();
  card.style.setProperty('--mx', (e.clientX - r.left) + 'px');
  card.style.setProperty('--my', (e.clientY - r.top) + 'px');
});

function openTopicFromHub(topicId) {
  const t = (appData.topics || []).find(x => x.id === topicId);
  if (!t || !t.lessons || !t.lessons.length) return;
  // Auto-pick first accessible (FREE or unlocked) lesson if user is not PRO
  const firstOpen = t.lessons.find(l => canAccess(l, t.id) || isLessonHasFree(l)) || t.lessons[0];
  curTopicId = t.id;
  curLessonId = firstOpen.id;
  curPartIdx = 0;
  if (!canAccess(firstOpen, t.id) && Array.isArray(firstOpen.videos)) {
    const fi = firstOpen.videos.findIndex(v => v.tier === 'free');
    if (fi >= 0) curPartIdx = fi;
  }
  showPlayerWorkspace();
  renderLesson();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function continueLearningFromHub() {
  showPlayerWorkspace();
  renderLesson();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}


// ================= STUDENT PROFILE & SELF-SERVICE PASSWORD CHANGE =================
function openProfileModal() {
  if (!currentUser) return;
  const isPro = currentUser.tier === 'pro';
  document.getElementById('profFullName').textContent = currentUser.fullName || currentUser.username;
  document.getElementById('profUsername').textContent = currentUser.username;
  document.getElementById('profTier').textContent = isPro ? '⭐ Full PRO' : 'Hạng Thường';

  const expEl = document.getElementById('profExpiry');
  if (isPro && currentUser.proExpiresAt) {
    const daysLeft = Math.max(0, Math.ceil((currentUser.proExpiresAt - Date.now()) / 86400000));
    expEl.textContent = `${new Date(currentUser.proExpiresAt).toLocaleDateString('vi-VN')} (còn ${daysLeft} ngày)`;
  } else {
    expEl.textContent = isPro ? 'Không giới hạn' : 'Chưa kích hoạt';
  }

  const unlocked = Array.isArray(currentUser.unlockedTopics) ? currentUser.unlockedTopics : [];
  const wrap = document.getElementById('profTopicsWrap');
  const listEl = document.getElementById('profTopicsList');
  if (unlocked.length) {
    listEl.innerHTML = unlocked.map(tid => {
      const t = (appData.topics || []).find(x => x.id === tid);
      return `<span class="badge badge-free">${t ? t.title : tid}</span>`;
    }).join('');
    wrap.classList.remove('hidden');
  } else {
    wrap.classList.add('hidden');
  }

  document.getElementById('oldPassInput').value = '';
  document.getElementById('newPassInput').value = '';
  openModal('profileModal');
}

async function handleChangePassword(e) {
  e.preventDefault();
  const oldPassword = document.getElementById('oldPassInput').value;
  const newPassword = document.getElementById('newPassInput').value;
  if (newPassword.length < 4) return toast('⚠️ Mật khẩu mới phải từ 4 ký tự trở lên.');
  const btn = document.getElementById('btnChangePass');
  btn.disabled = true;
  btn.textContent = '⏳ Đang cập nhật...';
  try {
    const r = await fetch('/api/auth?action=change-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + authToken },
      body: JSON.stringify({ oldPassword, newPassword })
    });
    const j = await r.json();
    if (!j.ok) return toast('❌ ' + (j.error || 'Đổi mật khẩu thất bại.'));
    toast('✅ Đã đổi mật khẩu thành công!');
    closeModal('profileModal');
  } catch {
    toast('❌ Không kết nối được máy chủ.');
  } finally {
    btn.disabled = false;
    btn.textContent = '💾 Lưu mật khẩu mới';
  }
}


// Auto-sync latest FREE/PRO & topics from Cloud when switching back to student tab
let _lastTabSyncAt = 0;
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible' || !cloudMode) return;
  if (Date.now() - _lastTabSyncAt < 3000) return;
  _lastTabSyncAt = Date.now();
  try {
    const hdrs = authToken ? { Authorization: 'Bearer ' + authToken } : {};
    const r = await fetch('/api/courses?t=' + Date.now(), { headers: hdrs, cache: 'no-store' });
    const j = await r.json();
    if (j && j.ok) {
      appData = { config: j.config || {}, vouchers: j.vouchers || [], topics: j.topics || [] };
      try { localStorage.setItem('cosia_fast_cache', JSON.stringify({ appData, user: currentUser, ts: Date.now() })); } catch {}
      renderAppFromState(false);
    }
  } catch {}
});


// ================= STUDENT Q&A (PRO ASK + TOPIC-CLASSIFIED VIEW + UNREAD NOTIF) =================
let studentQaImg = '';
let cachedUnreadQa = [];

function compressStudentImage(file, maxW = 900, quality = 0.72) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Không đọc được ảnh.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('File ảnh không hợp lệ.'));
      img.onload = () => {
        let w = img.width, h = img.height;
        if (w > maxW) { h = Math.round(h * (maxW / w)); w = maxW; }
        const cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        cv.getContext('2d').drawImage(img, 0, 0, w, h);
        resolve(cv.toDataURL('image/jpeg', quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function openImgLightbox(src) {
  const el = document.getElementById('imgLightboxSrc');
  if (el) el.src = src;
  openModal('imgLightbox');
}

async function pickStudentQaImg(file) {
  if (!file) return;
  try {
    toast('⏳ Đang nén ảnh...');
    studentQaImg = await compressStudentImage(file, 900, 0.72);
    document.getElementById('qaImgPreview').src = studentQaImg;
    document.getElementById('qaImgPreviewWrap').classList.remove('hidden');
    toast('✅ Đã đính kèm ảnh!');
  } catch (e) {
    toast('❌ ' + (e.message || 'Lỗi chọn ảnh.'));
  }
}

function clearStudentQaImg() {
  studentQaImg = '';
  document.getElementById('qaImgPreviewWrap')?.classList.add('hidden');
}

function updateQaNotifBadge(unreadItems) {
  cachedUnreadQa = Array.isArray(unreadItems) ? unreadItems : [];
  const btn = document.getElementById('qaNotifBtn');
  const badge = document.getElementById('qaNotifBadge');
  if (!btn || !badge) return;
  if (cachedUnreadQa.length > 0 && currentUser) {
    badge.textContent = String(cachedUnreadQa.length);
    btn.classList.remove('hidden');
  } else {
    btn.classList.add('hidden');
  }
}

async function checkQaUnread() {
  if (!cloudMode || !authToken || !currentUser) return updateQaNotifBadge([]);
  try {
    const r = await fetch('/api/qa?t=' + Date.now(), {
      headers: { Authorization: 'Bearer ' + authToken },
      cache: 'no-store'
    });
    const j = await r.json();
    if (j.ok) updateQaNotifBadge(j.unreadItems || []);
  } catch {}
}

async function loadTopicQa() {
  const listEl = document.getElementById('qaList');
  const askBox = document.getElementById('qaAskBox');
  const proNotice = document.getElementById('qaProNotice');
  if (!listEl) return;

  if (!cloudMode) {
    askBox?.classList.add('hidden');
    proNotice?.classList.add('hidden');
    listEl.innerHTML = '<div style="text-align:center;color:var(--muted);padding:20px;font-size:13px;">Chế độ Cloud Firebase mới hỗ trợ Hỏi đáp.</div>';
    return;
  }

  listEl.innerHTML = '<div style="text-align:center;color:var(--muted);padding:18px;font-size:12.5px;">⏳ Đang tải hỏi đáp chuyên đề...</div>';
  try {
    const hdrs = authToken ? { Authorization: 'Bearer ' + authToken } : {};
    const url = '/api/qa?topicId=' + encodeURIComponent(curTopicId || '') + '&t=' + Date.now();
    const r = await fetch(url, { headers: hdrs, cache: 'no-store' });
    const j = await r.json();
    if (!j.ok) {
      listEl.innerHTML = `<div style="text-align:center;color:var(--muted);padding:18px;font-size:12.5px;">${j.error || 'Không tải được hỏi đáp.'}</div>`;
      return;
    }

    updateQaNotifBadge(j.unreadItems || []);
    const canAsk = Boolean(j.canAsk);
    const canView = Boolean(j.canViewTopic);
    askBox?.classList.toggle('hidden', !canAsk);
    proNotice?.classList.toggle('hidden', canAsk || !canView);

    if (!canView && (!j.items || !j.items.length)) {
      const cur = getCurrentObjects();
      const tPrice = Number(cur.topic?.price || 0);
      listEl.innerHTML = `<div style="text-align:center;padding:26px 14px;border:1px dashed var(--border);border-radius:14px;">
        <div style="font-size:28px;margin-bottom:8px;">🔒</div>
        <div style="font-size:14px;font-weight:800;margin-bottom:6px;">Kho Hỏi đáp &amp; Giải đáp Chuyên đề</div>
        <p style="font-size:12.5px;color:var(--muted);line-height:1.5;margin-bottom:14px;">
          Mua lẻ chuyên đề này${tPrice ? ' (' + fmtVND(tPrice) + ')' : ''} để <b>xem toàn bộ giải đáp</b>, hoặc nâng cấp <b>Full PRO</b> để được <b>đặt câu hỏi trực tiếp cho Admin</b>!
        </p>
        <button class="btn btn-sm btn-pro" onclick="openUpgradeModal('${curTopicId || 'ALL'}')">⭐ Mở khóa ngay</button>
      </div>`;
      return;
    }

    const items = Array.isArray(j.items) ? j.items : [];
    if (!items.length) {
      listEl.innerHTML = '<div style="text-align:center;color:var(--muted);padding:24px;font-size:13px;">Chưa có câu hỏi nào được giải đáp trong chuyên đề này.</div>';
      return;
    }

    const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    listEl.innerHTML = items.map(q => {
      const isAns = q.status === 'answered';
      return `<div class="qa-card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
          <div>
            ${q.pinned ? '<span class="badge badge-pro" style="margin-right:4px;">📌 Ghim</span>' : ''}
            <strong style="font-size:12.5px;">${esc(q.fullName)}</strong>
            <span style="font-size:11px;color:var(--muted);margin-left:4px;">• ${q.createdAt ? new Date(q.createdAt).toLocaleDateString('vi-VN') : ''}</span>
          </div>
          <span class="badge ${isAns ? 'badge-free' : 'badge-std'}">${isAns ? 'Đã giải đáp' : '⏳ Chờ Admin'}</span>
        </div>
        ${q.lessonTitle ? `<div style="font-size:11px;color:var(--muted);">Bài: ${esc(q.lessonTitle)}</div>` : ''}
        <div style="white-space:pre-wrap;line-height:1.5;">${esc(q.questionText)}</div>
        ${q.questionImage ? `<div><img class="qa-img-thumb" src="${q.questionImage}" onclick="openImgLightbox(this.src)" alt="Ảnh câu hỏi"></div>` : ''}
        ${isAns ? `<div class="qa-reply-box">
          <div style="font-weight:800;color:#10b981;margin-bottom:4px;">👑 Admin giải đáp:</div>
          <div style="white-space:pre-wrap;">${esc(q.replyText)}</div>
          ${q.replyImage ? `<div style="margin-top:8px;"><img class="qa-img-thumb" src="${q.replyImage}" onclick="openImgLightbox(this.src)" alt="Ảnh lời giải"></div>` : ''}
        </div>` : ''}
      </div>`;
    }).join('');
  } catch {
    listEl.innerHTML = '<div style="text-align:center;color:var(--muted);padding:18px;font-size:12.5px;">Lỗi kết nối máy chủ.</div>';
  }
}

async function submitStudentQa() {
  const txtEl = document.getElementById('qaInputText');
  const questionText = (txtEl?.value || '').trim();
  if (!questionText) return toast('⚠️ Vui lòng nhập nội dung câu hỏi.');
  const btn = document.getElementById('btnSendQa');
  btn.disabled = true;
  btn.textContent = '⏳ Đang gửi...';
  try {
    const cur = getCurrentObjects();
    const r = await fetch('/api/qa?action=ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + authToken },
      body: JSON.stringify({
        topicId: cur.topic?.id || curTopicId || '',
        topicTitle: cur.topic?.title || '',
        lessonId: cur.lesson?.id || curLessonId || '',
        lessonTitle: cur.lesson?.title || '',
        questionText,
        questionImage: studentQaImg || ''
      })
    });
    const j = await r.json();
    if (!j.ok) return toast('❌ ' + (j.error || 'Không gửi được câu hỏi.'));
    txtEl.value = '';
    clearStudentQaImg();
    toast('✅ Đã gửi câu hỏi cho Admin! Khi có giải đáp sẽ hiện thông báo.');
    await loadTopicQa();
  } catch {
    toast('❌ Lỗi kết nối máy chủ.');
  } finally {
    btn.disabled = false;
    btn.textContent = '📤 Gửi câu hỏi';
  }
}

function openQaNotifModal() {
  const box = document.getElementById('qaNotifList');
  if (!box) return;
  const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  if (!cachedUnreadQa.length) {
    box.innerHTML = '<div style="text-align:center;color:var(--muted);padding:20px;font-size:13px;">Bạn đã xem hết các giải đáp mới.</div>';
  } else {
    box.innerHTML = cachedUnreadQa.map(q => `
      <div class="qa-card" style="cursor:pointer;" onclick="jumpToQaReply('${q.assignedTopicId}','${q.lessonId}')">
        <div style="font-size:11.5px;color:#38bdf8;font-weight:700;">👑 Admin đã trả lời • ${esc(q.lessonTitle || 'Chuyên đề')}</div>
        <div style="font-size:12.5px;font-weight:700;">"${esc(q.questionText.slice(0, 90))}"</div>
        <div style="font-size:12px;color:var(--muted);">${esc((q.replyText || 'Có ảnh lời giải đính kèm').slice(0, 120))}</div>
      </div>
    `).join('');
  }
  openModal('qaNotifModal');
  if (cachedUnreadQa.length && authToken) {
    const ids = cachedUnreadQa.map(x => x.id);
    fetch('/api/qa?action=mark-read', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + authToken },
      body: JSON.stringify({ ids })
    }).catch(() => {});
    updateQaNotifBadge([]);
  }
}

function jumpToQaReply(topicId, lessonId) {
  closeModal('qaNotifModal');
  if (topicId) curTopicId = topicId;
  if (lessonId) curLessonId = lessonId;
  showPlayerWorkspace();
  renderLesson();
  switchTab('qa');
}

// Check unread Q&A replies shortly after app loads
setTimeout(() => { checkQaUnread(); }, 1800);
