const LOCAL_KEY = 'edupro_lms_local_v2';
let adminToken = sessionStorage.getItem('edupro_admin_token') || '';
let cloudMode = false, hasStorage = false;
let appData = { config: {}, vouchers: [], topics: [] };
let usersList = [], ordersList = [], keysList = [];
let bulkTargetTopicIdx = 0;
let pdfBulkTopicIdx = 0;
let scannedPdfItems = [];

function toast(msg) {
  const el = document.createElement('div'); el.className = 'toast'; el.textContent = msg;
  document.getElementById('toastWrap').appendChild(el); setTimeout(() => el.remove(), 3400);
}
function fmtVND(n) { return Number(n || 0).toLocaleString('vi-VN') + 'đ'; }

function detectVideoBadge(url) {
  const u = String(url || '').trim();
  if (!u) return { cls: 'badge-danger', text: 'Chưa gắn link' };
  if (/youtube\.com|youtu\.be/.test(u)) return { cls: 'badge-yt', text: '▶ YouTube' };
  if (/drive\.google\.com/.test(u)) return { cls: 'badge-gd', text: '📁 Drive (Video / PDF)' };
  if (/\.pdf(\?.*)?$/i.test(u)) return { cls: 'badge-blue', text: '📄 Đề PDF' };
  return { cls: 'badge-free', text: '🎬 Video trực tiếp' };
}

async function loginAdmin() {
  const password = document.getElementById('adminPassInput').value;
  try {
    const r = await fetch('/api/admin?action=login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password })
    });
    const j = await r.json();
    if (!j.ok) return toast('❌ ' + (j.error || 'Sai mật khẩu Admin'));
    adminToken = j.token; cloudMode = Boolean(j.cloudMode); hasStorage = Boolean(j.hasStorage);
    sessionStorage.setItem('edupro_admin_token', adminToken);
    enterDashboard();
  } catch {
    if (password === 'admin123') { cloudMode = false; enterDashboard(); }
    else toast('❌ Sai mật khẩu Admin');
  }
}

function logoutAdmin() { sessionStorage.removeItem('edupro_admin_token'); location.reload(); }

async function enterDashboard() {
  document.getElementById('loginGate').classList.add('hidden');
  document.getElementById('adminShell').classList.remove('hidden');
  await reloadAll();
  switchTab('courses');
}

async function reloadAll() {
  if (cloudMode && adminToken) {
    const r = await fetch('/api/admin?action=dashboard&t=' + Date.now(), {
      headers: { Authorization: 'Bearer ' + adminToken },
      cache: 'no-store'
    });
    const j = await r.json();
    if (j.ok) {
      cloudMode = true; hasStorage = Boolean(j.hasStorage);
      appData = j.appData; usersList = j.users || []; ordersList = j.orders || []; keysList = j.keys || [];
    }
  } else {
    try {
      const raw = JSON.parse(localStorage.getItem(LOCAL_KEY) || '{}');
      appData = { config: raw.config || { siteName: 'COSIA PRO', proPrice: 75000, proDays: 180 }, vouchers: raw.vouchers || [], topics: raw.topics || [] };
      usersList = raw.users || []; ordersList = raw.orders || []; keysList = raw.keys || [];
    } catch {}
  }

  const sb = document.getElementById('syncBanner');
  if (cloudMode) {
    sb.className = 'sync-banner live';
    sb.innerHTML = `<span>🟢 <strong>Đã kết nối Cloud Firebase</strong> — Hỗ trợ bán lẻ từng Chủ đề, bù trừ 50% lên Full PRO, giám sát IP & giao diện Lễ hội.</span>`;
  } else {
    sb.className = 'sync-banner local';
    sb.innerHTML = `<span>🟡 <strong>Đang ở chế độ Local (chưa đồng bộ sang máy khác)</strong> — Điền 3 biến Firebase trên Vercel rồi Redeploy để bật Cloud Sync thật.</span>`;
  }

  const totalLessons = (appData.topics || []).reduce((s, t) => s + (t.lessons || []).length, 0);
  document.getElementById('stCourses').textContent = `${(appData.topics || []).length} / ${totalLessons}`;
  document.getElementById('stUsers').textContent = usersList.length;
  document.getElementById('stProUsers').textContent = usersList.filter(u => u.tier === 'pro').length;
  document.getElementById('stPendingOrders').textContent = ordersList.filter(o => o.status !== 'paid').length;

  const nowDate = new Date();
  const todayStr = nowDate.toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
  const monthPrefix = todayStr.slice(0, 7);
  let revToday = 0, revMonth = 0;
  ordersList.forEach(o => {
    if (o.status !== 'paid') return;
    const amt = Number(o.paidAmount || o.finalAmount || 0);
    const ts = o.paidAt || o.createdAt;
    if (!ts) return;
    const dStr = new Date(ts).toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
    if (dStr === todayStr) revToday += amt;
    if (dStr.startsWith(monthPrefix)) revMonth += amt;
  });
  const elToday = document.getElementById('stRevToday');
  const elMonth = document.getElementById('stRevMonth');
  if (elToday) elToday.textContent = fmtVND(revToday);
  if (elMonth) elMonth.textContent = fmtVND(revMonth);

  renderCms(); renderUsers(); renderOrders(); renderKeys(); renderPromo(); loadConfigForm();
  loadAdminQa();
}

const TITLES = {
  courses: 'Quản lý Khóa học & Giá bán lẻ',
  users: 'Học viên, Giới hạn thiết bị & Nhật ký IP',
  orders: 'Đơn hàng nâng cấp PRO & Chuyên đề lẻ',
  keys: 'Mã kích hoạt hạng PRO',
  promo: 'Voucher & Thông báo đăng nhập',
  qa: 'Hỏi đáp học viên PRO & Phân loại Chuyên đề',
  config: 'Cấu hình hệ thống & Giao diện Lễ hội'
};
function switchTab(tab) {
  ['courses', 'users', 'orders', 'keys', 'promo', 'qa', 'config'].forEach(t => document.getElementById('pane-' + t).classList.toggle('hidden', t !== tab));
  document.querySelectorAll('.nav-item[data-tab]').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  document.getElementById('pageTitle').textContent = TITLES[tab];
  if (tab === 'qa') loadAdminQa();
}

async function saveCoursesToCloud(scope = 'all') {
  const holEl = document.getElementById('cfgHolidayMode');
  if (holEl && appData.config && (scope === 'all' || scope === 'config')) {
    appData.config.holidayMode = Boolean(holEl.checked);
  }

  if (cloudMode) {
    const payload = {};
    if (scope === 'all' || scope === 'topics') payload.topics = appData.topics;
    if (scope === 'all' || scope === 'config') payload.config = appData.config;
    if (scope === 'all' || scope === 'vouchers') payload.vouchers = appData.vouchers;
    const r = await fetch('/api/courses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + adminToken },
      body: JSON.stringify(payload)
    });
    const j = await r.json();
    if (!j.ok) return toast('❌ Lỗi lưu Cloud: ' + j.error);
    toast('☁️ Đã đồng bộ lên Cloud! Học viên trên mọi thiết bị đã thấy bản mới.');
  } else {
    const raw = JSON.parse(localStorage.getItem(LOCAL_KEY) || '{}');
    localStorage.setItem(LOCAL_KEY, JSON.stringify({ ...raw, ...appData }));
    toast('💾 Đã lưu tạm trên máy này (chưa cấu hình Firebase).');
  }
}

async function uploadFileToCloud(file, folder) {
  if (!cloudMode || !hasStorage) {
    toast('⚠️ Chưa bật Firebase Storage (FIREBASE_STORAGE_BUCKET). Hãy dùng nút "🔗 Link Tài liệu" để gắn link Google Drive.');
    return null;
  }
  toast(`⏳ Đang tải lên Cloud: ${file.name}...`);
  const r = await fetch('/api/admin?action=upload-url', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + adminToken },
    body: JSON.stringify({ fileName: file.name, contentType: file.type || 'application/octet-stream', folder })
  });
  const j = await r.json();
  if (!j.ok) { toast('❌ ' + j.error); return null; }
  const putRes = await fetch(j.uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': file.type || 'application/octet-stream' },
    body: file
  });
  if (!putRes.ok) { toast('❌ Upload thất bại.'); return null; }
  toast(`✅ Upload xong: ${file.name}`);
  return j.publicUrl;
}

// CMS OPERATIONS
function addTopic() {
  const title = document.getElementById('newTopicTitle').value.trim();
  const price = Math.max(0, Number(document.getElementById('newTopicPrice').value || 0));
  if (!title) return;
  appData.topics.push({
    id: 't_' + Date.now(), title, price,
    lessons: [{ id: 'l_' + Date.now(), title: 'Bài 1: Mở đầu', tier: 'free', videos: [{ title: 'Phần 1', url: '', duration: '', files: [] }], files: [], note: '', timestamps: [] }]
  });
  document.getElementById('newTopicTitle').value = '';
  document.getElementById('newTopicPrice').value = '';
  renderCms(); saveCoursesToCloud();
}
function editTopicPrice(ti) {
  const cur = Number(appData.topics[ti].price || 0);
  const val = prompt('Nhập giá bán lẻ chuyên đề này (VNĐ). Nhập 0 nếu chỉ bán trọn gói Full PRO:', cur);
  if (val === null) return;
  appData.topics[ti].price = Math.max(0, Number(val || 0));
  renderCms(); saveCoursesToCloud();
}
function addLesson(ti) {
  const title = prompt('Tên bài học mới:');
  if (!title || !title.trim()) return;
  appData.topics[ti].lessons.push({ id: 'l_' + Date.now(), title: title.trim(), tier: 'pro', videos: [{ title: 'Phần 1', url: '', duration: '', files: [] }], files: [], note: '', timestamps: [] });
  renderCms(); saveCoursesToCloud();
}
function openBulkModal(ti) {
  bulkTargetTopicIdx = ti;
  document.getElementById('driveFolderInput').value = '';
  document.getElementById('bulkText').value = '';
  document.getElementById('bulkModal').classList.remove('hidden');
}

async function scanDriveFolder() {
  const folderUrl = document.getElementById('driveFolderInput').value.trim();
  if (!folderUrl) return toast('Vui lòng dán link thư mục Google Drive.');
  if (!cloudMode || !adminToken) return toast('⚠️ Cần kết nối Cloud Firebase để dùng tính năng quét Drive.');

  const btn = document.getElementById('btnScanDrive');
  btn.disabled = true;
  btn.textContent = '⏳ Đang quét...';
  try {
    const r = await fetch('/api/admin?action=scan-drive-folder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + adminToken },
      body: JSON.stringify({ folderUrl })
    });
    const j = await r.json();
    if (!j.ok) return toast('❌ ' + (j.error || 'Lỗi quét thư mục.'));
    if (!j.files || !j.files.length) return toast('⚠️ Thư mục trống hoặc chưa được chia sẻ quyền xem.');

    const lines = j.files.map(f => `${f.title} | ${f.url}`).join('\n');
    const ta = document.getElementById('bulkText');
    ta.value = ta.value.trim() ? `${ta.value.trim()}\n${lines}` : lines;
    toast(`✅ Đã lấy ${j.files.length} file từ Google Drive!`);
  } catch {
    toast('❌ Lỗi kết nối máy chủ khi quét Drive.');
  } finally {
    btn.disabled = false;
    btn.textContent = '🔍 Quét thư mục';
  }
}

function openBulkPdfModal(ti) {
  pdfBulkTopicIdx = ti;
  scannedPdfItems = [];
  document.getElementById('pdfFolderInput').value = '';
  document.getElementById('pdfSelectedCount').textContent = 'Đã chọn bài cho 0 file';
  document.getElementById('pdfMapTableWrap').innerHTML =
    '<div style="padding:24px;text-align:center;color:var(--muted);font-size:13px;">Dán link thư mục Drive và bấm <strong>Quét PDF</strong> để hiện danh sách chọn bài học.</div>';
  document.getElementById('bulkPdfModal').classList.remove('hidden');
}

async function scanPdfDriveFolder() {
  const folderUrl = document.getElementById('pdfFolderInput').value.trim();
  if (!folderUrl) return toast('Vui lòng dán link thư mục Google Drive.');
  if (!cloudMode || !adminToken) return toast('⚠️ Cần kết nối Cloud Firebase.');

  const btn = document.getElementById('btnScanPdfDrive');
  btn.disabled = true;
  btn.textContent = '⏳ Đang quét...';
  try {
    const r = await fetch('/api/admin?action=scan-drive-folder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + adminToken },
      body: JSON.stringify({ folderUrl })
    });
    const j = await r.json();
    if (!j.ok) return toast('❌ ' + (j.error || 'Lỗi quét thư mục.'));

    const pdfs = (j.files || []).filter(f =>
      f.mimeType === 'application/pdf' || /\.pdf$/i.test(f.title) || f.mimeType?.includes('document')
    );
    const list = pdfs.length ? pdfs : (j.files || []);
    if (!list.length) return toast('⚠️ Không tìm thấy file nào trong thư mục này.');

    scannedPdfItems = list.map(f => ({
      name: f.title.endsWith('.pdf') ? f.title : `${f.title}.pdf`,
      title: f.title,
      url: f.url,
      lessonIdx: ''
    }));
    renderPdfMapTable();
    toast(`✅ Đã lấy ${scannedPdfItems.length} file! Hãy chọn bài học tương ứng bên dưới.`);
  } catch {
    toast('❌ Lỗi kết nối máy chủ.');
  } finally {
    btn.disabled = false;
    btn.textContent = '🔍 Quét PDF';
  }
}

function renderPdfMapTable() {
  const lessons = appData.topics[pdfBulkTopicIdx]?.lessons || [];
  const optionsHtml = lessons.map((l, idx) => `<option value="${idx}">${idx + 1}. ${l.title}</option>`).join('');

  document.getElementById('pdfMapTableWrap').innerHTML = `
    <table class="data-table">
      <thead>
        <tr>
          <th style="width:48%;">File PDF trên Drive</th>
          <th style="width:52%;">Gắn vào bài học</th>
        </tr>
      </thead>
      <tbody>
        ${scannedPdfItems.map((item, idx) => `
          <tr>
            <td style="font-weight:600;font-size:12.5px;word-break:break-word;">📄 ${item.name}</td>
            <td>
              <select class="form-control" style="padding:6px 10px;font-size:12.5px;" onchange="setPdfLessonChoice(${idx}, this.value)">
                <option value="">-- Không gắn (bỏ qua) --</option>
                ${optionsHtml}
              </select>
            </td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
  updatePdfSelectedCount();
}

function setPdfLessonChoice(idx, val) {
  scannedPdfItems[idx].lessonIdx = val;
  updatePdfSelectedCount();
}

function updatePdfSelectedCount() {
  const count = scannedPdfItems.filter(x => x.lessonIdx !== '').length;
  document.getElementById('pdfSelectedCount').textContent = `Đã chọn bài cho ${count}/${scannedPdfItems.length} file`;
}

async function applyBulkPdfAttach() {
  const chosen = scannedPdfItems.filter(x => x.lessonIdx !== '');
  if (!chosen.length) return toast('Bạn chưa chọn bài học cho file nào.');

  const mode = document.getElementById('bulkPdfTargetMode').value;
  const lessons = appData.topics[pdfBulkTopicIdx]?.lessons || [];

  chosen.forEach(item => {
    const lesson = lessons[Number(item.lessonIdx)];
    if (!lesson) return;
    if (mode === 'part') {
      lesson.videos = lesson.videos || [];
      lesson.videos.push({ title: `Đề/Tài liệu: ${item.title}`, url: item.url, duration: '', files: [] });
    } else {
      lesson.files = lesson.files || [];
      lesson.files.push({ name: item.name, size: 'PDF Drive', type: 'PDF', url: item.url });
    }
  });

  document.getElementById('bulkPdfModal').classList.add('hidden');
  renderCms();
  await saveCoursesToCloud();
  toast(`✅ Đã gắn ${chosen.length} file PDF vào các bài học đã chọn!`);
}

function runBulkImport() {
  const raw = document.getElementById('bulkText').value.trim();
  if (!raw) return toast('Vui lòng dán ít nhất 1 dòng bài học.');
  const tier = document.getElementById('bulkTier').value;
  const lines = raw.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  const target = appData.topics[bulkTargetTopicIdx];
  const baseCount = (target.lessons || []).length;

  lines.forEach((line, idx) => {
    let title = '', url = '';
    if (line.includes('|')) {
      const parts = line.split('|');
      title = parts[0].trim();
      url = parts.slice(1).join('|').trim();
    } else if (/^https?:\/\//i.test(line)) {
      title = `Bài ${baseCount + idx + 1}`;
      url = line;
    } else {
      title = line;
    }
    target.lessons.push({
      id: `l_${Date.now()}_${idx}`,
      title,
      tier,
      videos: [{ title: 'Nội dung bài học', url, duration: '', files: [] }],
      files: [],
      note: '',
      timestamps: []
    });
  });

  document.getElementById('bulkModal').classList.add('hidden');
  renderCms();
  saveCoursesToCloud();
  toast(`⚡ Đã nhập nhanh ${lines.length} bài học!`);
}
function addVideo(ti, li) {
  const title = prompt('Tên phần (VD: Đề luyện tập hoặc Video chữa chi tiết):');
  if (!title || !title.trim()) return;
  const url = prompt('Dán link YouTube Unlisted hoặc Google Drive (Video / Đề PDF):') || '';
  appData.topics[ti].lessons[li].videos.push({ title: title.trim(), url: url.trim(), duration: '', files: [] });
  renderCms(); saveCoursesToCloud();
}
function editVideoUrl(ti, li, vi) {
  const cur = appData.topics[ti].lessons[li].videos[vi].url || '';
  const next = prompt('Dán link YouTube hoặc Google Drive (Video hoặc Đề PDF /view):', cur);
  if (next === null) return;
  appData.topics[ti].lessons[li].videos[vi].url = next.trim();
  renderCms(); saveCoursesToCloud();
}
async function attachCloudFileToVideo(ti, li, vi, fileList) {
  const files = Array.from(fileList || []); if (!files.length) return;
  const vid = appData.topics[ti].lessons[li].videos[vi];
  vid.files = vid.files || [];
  for (const file of files) {
    const publicUrl = await uploadFileToCloud(file, 'docs');
    if (publicUrl) {
      vid.files.push({ name: file.name, size: Math.max(1, Math.round(file.size / 1024)) + ' KB', type: file.name.split('.').pop().toUpperCase(), url: publicUrl });
    }
  }
  renderCms(); await saveCoursesToCloud();
}
function attachLinkFileToVideo(ti, li, vi) {
  const name = prompt('Tên file tài liệu tải về (VD: De_Bai_Phan_1.pdf):');
  if (!name || !name.trim()) return;
  const url = prompt('Dán link tải tài liệu (Google Drive):') || '';
  if (!url.trim()) return;
  const vid = appData.topics[ti].lessons[li].videos[vi];
  vid.files = vid.files || [];
  vid.files.push({ name: name.trim(), size: 'Link tải', type: name.includes('.') ? name.split('.').pop().toUpperCase() : 'PDF', url: url.trim() });
  renderCms(); saveCoursesToCloud();
}

function renderCms() {
  document.getElementById('cmsList').innerHTML = (appData.topics || []).map((t, ti) => {
    const price = Number(t.price || 0);
    return `<div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;gap:8px;flex-wrap:wrap;">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <strong style="font-size:15.5px;">${t.title}</strong>
          <span class="badge ${price > 0 ? 'badge-pro' : 'badge-blue'}">${price > 0 ? 'Bán lẻ: ' + fmtVND(price) : 'Chỉ bán Full PRO'}</span>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button class="btn btn-sm" onclick="editTopicPrice(${ti})">💰 Giá lẻ</button>
          <button class="btn btn-sm btn-primary" onclick="openBulkModal(${ti})">⚡ Nhập hàng loạt</button>
          <button class="btn btn-sm btn-soft" onclick="openBulkPdfModal(${ti})">📄 Gắn hàng loạt PDF</button>
          <button class="btn btn-sm btn-soft" onclick="addLesson(${ti})">+ Thêm bài học</button>
          <button class="btn btn-sm btn-danger" onclick="if(confirm('Xóa chủ đề này?')){appData.topics.splice(${ti},1);renderCms();saveCoursesToCloud();}">Xóa chủ đề</button>
        </div>
      </div>
      ${(Array.isArray(t.lessons) ? t.lessons : (t.lessons ? [t.lessons] : [])).map((l, li) => {
        const isPro = (l.tier !== 'free');
        const vids = Array.isArray(l.videos) ? l.videos : (l.videos ? [l.videos] : []);
        return `<div style="padding:12px;border:1px solid var(--border);border-radius:12px;margin-bottom:10px;background:var(--surface-2);">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
            <strong style="font-size:13.5px;">${l.title}</strong>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <button class="btn btn-sm" onclick="addVideo(${ti},${li})">+ Thêm phần Video/Đề</button>
              <button class="btn btn-sm ${isPro ? 'btn-pro' : 'btn-soft'}" onclick="toggleLessonTier(${ti},${li})">${isPro ? '🔒 Đang PRO (Bấm mở FREE)' : '✅ Đang FREE (Bấm khóa PRO)'}</button>
              <button class="btn btn-sm btn-danger" onclick="appData.topics[${ti}].lessons.splice(${li},1);renderCms();saveCoursesToCloud('topics');">Xóa bài</button>
            </div>
          </div>
          ${vids.map((v, vi) => {
            const vb = detectVideoBadge(v.url);
            const isVidFree = v.tier === 'free';
            const vFiles = Array.isArray(v.files) ? v.files : (v.files ? [v.files] : []);
            return `<div style="background:#fff;border:1px solid var(--border);border-radius:10px;padding:10px 12px;margin-top:8px;">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                <div style="font-size:13px;font-weight:700;">
                  🎬 ${vi + 1}. ${v.title}
                  <span class="badge ${vb.cls}" style="margin-left:6px;">${vb.text}</span>
                </div>
                <div style="display:flex;gap:6px;flex-wrap:wrap;">
                  ${vids.length > 1 ? `<button class="btn btn-sm ${isVidFree ? 'btn-soft' : ''}" onclick="toggleVideoTier(${ti},${li},${vi})">${isVidFree ? '✅ Học thử FREE' : '🔒 Theo bài (PRO)'}</button>` : ''}
                  <button class="btn btn-sm btn-primary" onclick="editVideoUrl(${ti},${li},${vi})">🔗 Dán link YT / Drive / PDF</button>
                  <label class="btn btn-sm btn-soft" style="cursor:pointer;">📎 Up Tài liệu<input type="file" multiple hidden onchange="attachCloudFileToVideo(${ti},${li},${vi},this.files);this.value='';"></label>
                  <button class="btn btn-sm" onclick="attachLinkFileToVideo(${ti},${li},${vi})">🔗 Link Tài liệu</button>
                  <button class="btn btn-sm btn-danger" onclick="appData.topics[${ti}].lessons[${li}].videos.splice(${vi},1);renderCms();saveCoursesToCloud('topics');">✕</button>
                </div>
              </div>
              <div style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap;">
                ${vFiles.map((f, fi) => `<span class="badge badge-blue" style="padding:4px 9px;">📄 ${f.name} <button onclick="appData.topics[${ti}].lessons[${li}].videos[${vi}].files.splice(${fi},1);renderCms();saveCoursesToCloud('topics');" style="margin-left:5px;color:var(--danger);font-weight:800;">✕</button></span>`).join('') || '<span style="font-size:11.5px;color:var(--muted);">Chưa gắn tài liệu tải về cho phần này</span>'}
              </div>
            </div>`;
          }).join('')}
        </div>`;
      }).join('')}
    </div>`;
  }).join('') || '<div class="card" style="color:var(--muted);">Chưa có chủ đề nào.</div>';
}

// USERS MANAGEMENT & IP LOGS
function renderUsers() {
  document.getElementById('usersTbody').innerHTML = usersList.map(u => {
    const isPro = u.tier === 'pro' && (!u.proExpiresAt || u.proExpiresAt > Date.now());
    const unlockedCount = Array.isArray(u.unlockedTopics) ? u.unlockedTopics.length : 0;
    const lastIp = (u.loginHistory && u.loginHistory[0]) ? u.loginHistory[0].ip : '—';
    return `<tr>
      <td>
        <code>${u.username}</code>
        ${u.status === 'locked' ? `<span class="badge badge-danger" style="margin-left:4px;">Bị khóa</span>` : ''}
        <div style="font-size:11px;color:var(--muted);">IP gần nhất: <code>${lastIp}</code></div>
      </td>
      <td>${u.fullName || '-'}<div style="font-size:11px;color:var(--muted);">${u.contact || ''}</div></td>
      <td>
        <span class="badge ${isPro ? 'badge-pro' : 'badge-blue'}">${isPro ? '⭐ Full PRO' : 'Hạng Thường'}</span>
        ${unlockedCount ? `<span class="badge badge-free" style="margin-left:4px;">+${unlockedCount} chuyên đề</span>` : ''}
        <div style="font-size:11px;color:var(--muted);margin-top:3px;">Đổi máy hôm nay: <strong>${u.dailyDeviceSwitches || 0}/3</strong></div>
      </td>
      <td>${isPro && u.proExpiresAt ? new Date(u.proExpiresAt).toLocaleDateString('vi-VN') : '—'}</td>
      <td style="display:flex;gap:5px;flex-wrap:wrap;">
        <button class="btn btn-sm btn-pro" onclick="updateUser('${u.username}','pro',180)">+180d PRO</button>
        <button class="btn btn-sm btn-soft" onclick="openUserTopicsModal('${u.username}')">🔓 Chuyên đề</button>
        <button class="btn btn-sm" onclick="resetUserPassword('${u.username}')">🔑 Đổi MK</button>
        <button class="btn btn-sm" onclick="openIpHistoryModal('${u.username}')">🌐 Nhật ký IP</button>
        <button class="btn btn-sm btn-danger" onclick="updateUser('${u.username}',null,0,'${u.status === 'locked' ? 'active' : 'locked'}')">${u.status === 'locked' ? 'Mở khóa' : 'Khóa'}</button>
      </td>
    </tr>`;
  }).join('') || '<tr><td colspan="5" style="text-align:center;color:var(--muted);">Chưa có học viên nào đăng ký.</td></tr>';
}

function openIpHistoryModal(username) {
  const u = usersList.find(x => x.username === username);
  if (!u) return;
  document.getElementById('ipUsername').textContent = username;
  document.getElementById('ipMetaBox').innerHTML = `
    Số lần đổi thiết bị hôm nay: <strong>${u.dailyDeviceSwitches || 0}/3</strong>
    ${u.banReason ? `<div style="color:var(--danger);margin-top:4px;">Lý do khóa: ${u.banReason}</div>` : ''}
    <div style="margin-top:8px;"><button class="btn btn-sm btn-soft" onclick="resetUserDevices('${username}')">🔄 Reset đếm thiết bị về 0</button></div>
  `;
  const logs = Array.isArray(u.loginHistory) ? u.loginHistory : [];
  document.getElementById('ipHistoryList').innerHTML = logs.map(l => `
    <div style="padding:8px 10px;border:1px solid var(--border);border-radius:9px;margin-bottom:6px;font-size:12px;">
      <div style="display:flex;justify-content:space-between;">
        <code>${l.ip || 'Unknown'}</code>
        <span style="color:var(--muted);">${l.time ? new Date(l.time).toLocaleString('vi-VN') : ''}</span>
      </div>
      <div style="color:var(--muted);font-size:11px;margin-top:3px;word-break:break-all;">${l.ua || ''}</div>
    </div>
  `).join('') || '<div style="color:var(--muted);font-size:13px;">Chưa có lịch sử đăng nhập.</div>';
  document.getElementById('ipHistoryModal').classList.remove('hidden');
}

async function resetUserDevices(username) {
  if (!cloudMode) return;
  const r = await fetch('/api/admin?action=update-user', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + adminToken },
    body: JSON.stringify({ username, resetDevices: true })
  });
  const j = await r.json();
  if (!j.ok) return toast('❌ ' + j.error);
  await reloadAll();
  openIpHistoryModal(username);
  toast('✅ Đã reset số lần đổi thiết bị của ' + username);
}

async function resetUserPassword(username) {
  const newPass = prompt(`Nhập mật khẩu mới cho học viên "${username}" (tối thiểu 4 ký tự):`);
  if (!newPass) return;
  if (newPass.trim().length < 4) return toast('⚠️ Mật khẩu tối thiểu 4 ký tự.');
  if (!cloudMode) return toast('⚠️ Chỉ hỗ trợ ở chế độ Cloud Firebase.');
  const r = await fetch('/api/admin?action=update-user', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + adminToken },
    body: JSON.stringify({ username, newPassword: newPass.trim() })
  });
  const j = await r.json();
  if (!j.ok) return toast('❌ ' + (j.error || 'Đổi mật khẩu thất bại.'));
  toast(`🔑 Đã đặt lại mật khẩu mới cho ${username}!`);
}

function openUserTopicsModal(username) {
  const u = usersList.find(x => x.username === username);
  if (!u) return;
  const unlocked = Array.isArray(u.unlockedTopics) ? u.unlockedTopics : [];
  document.getElementById('utUsername').textContent = username;
  document.getElementById('utTopicsList').innerHTML = (appData.topics || []).map(t => {
    const has = unlocked.includes(t.id);
    return `<div style="display:flex;justify-content:space-between;align-items:center;padding:9px 10px;border:1px solid var(--border);border-radius:10px;margin-bottom:8px;">
      <span style="font-size:13px;font-weight:600;">${t.title}</span>
      <button class="btn btn-sm ${has ? 'btn-danger' : 'btn-primary'}" onclick="toggleUserTopic('${username}','${t.id}')">${has ? 'Gỡ quyền' : '+ Cấp quyền'}</button>
    </div>`;
  }).join('') || '<div style="color:var(--muted);font-size:13px;">Chưa có chủ đề nào.</div>';
  document.getElementById('userTopicsModal').classList.remove('hidden');
}

async function toggleUserTopic(username, topicId) {
  if (!cloudMode) return toast('Cần bật Cloud Firebase.');
  const r = await fetch('/api/admin?action=update-user', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + adminToken },
    body: JSON.stringify({ username, toggleTopicId: topicId })
  });
  const j = await r.json();
  if (!j.ok) return toast('❌ ' + j.error);
  await reloadAll();
  openUserTopicsModal(username);
  toast('✅ Đã cập nhật quyền chuyên đề.');
}

async function updateUser(username, tier, addDays, status) {
  if (!cloudMode) return toast('Chế độ Local không đồng bộ tài khoản sang máy khác.');
  const r = await fetch('/api/admin?action=update-user', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + adminToken },
    body: JSON.stringify({ username, tier, addDays, status })
  });
  const j = await r.json();
  if (!j.ok) return toast('❌ ' + j.error);
  toast('✅ Đã cập nhật tài khoản ' + username);
  reloadAll();
}

// ORDERS
function renderOrders() {
  document.getElementById('ordersTbody').innerHTML = ordersList.map(o => `<tr>
    <td><code>${o.orderCode}</code></td>
    <td><strong>${o.username}</strong> (${o.fullName || ''})</td>
    <td>
      <span class="badge ${o.targetTopicId && o.targetTopicId !== 'ALL' ? 'badge-blue' : 'badge-pro'}">${o.packageLabel || 'Full PRO'}</span>
      ${o.creditDeducted ? `<div style="font-size:11px;color:#059669;">Bù trừ: -${fmtVND(o.creditDeducted)}</div>` : ''}
    </td>
    <td>${fmtVND(o.finalAmount)}</td>
    <td><span class="badge ${o.status === 'paid' ? 'badge-free' : 'badge-pro'}">${o.status === 'paid' ? 'Đã thanh toán' : 'Chờ tiền'}</span></td>
    <td>${o.status !== 'paid' ? `<button class="btn btn-sm btn-primary" onclick="approveOrder('${o.orderCode}')">✅ Duyệt & Mở khóa</button>` : 'Đã kích hoạt'}</td>
  </tr>`).join('') || '<tr><td colspan="6" style="text-align:center;color:var(--muted);">Chưa có đơn hàng nào.</td></tr>';
}
async function approveOrder(orderCode) {
  if (!cloudMode) return;
  const r = await fetch('/api/admin?action=approve-order', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + adminToken },
    body: JSON.stringify({ orderCode })
  });
  const j = await r.json();
  if (!j.ok) return toast('❌ ' + j.error);
  toast('✅ Đã duyệt đơn & mở khóa gói học cho học viên!');
  reloadAll();
}

// KEYS
function renderKeys() {
  document.getElementById('keysTbody').innerHTML = keysList.map(k => `<tr>
    <td><code style="font-weight:700;">${k.code}</code></td>
    <td>${k.days || 180} ngày</td>
    <td>${k.usedBy || '—'}</td>
    <td><span class="badge ${k.status === 'active' ? 'badge-free' : 'badge-danger'}">${k.status}</span></td>
    <td><button class="btn btn-sm" onclick="navigator.clipboard?.writeText('${k.code}');toast('Đã copy mã ${k.code}');">📋 Copy</button></td>
  </tr>`).join('') || '<tr><td colspan="5" style="text-align:center;color:var(--muted);">Chưa có mã PRO nào.</td></tr>';
}
async function createKeys(count) {
  if (!cloudMode) return toast('Hãy kết nối Firebase trên Vercel để tạo mã PRO đồng bộ.');
  const days = Number(document.getElementById('keyDays').value || 180);
  const note = document.getElementById('keyNote').value.trim();
  const r = await fetch('/api/admin?action=create-keys', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + adminToken },
    body: JSON.stringify({ count, days, note })
  });
  const j = await r.json();
  if (!j.ok) return toast('❌ ' + j.error);
  toast(`✅ Đã tạo ${count} mã kích hoạt PRO!`);
  reloadAll();
}

// VOUCHERS, WELCOME ANNOUNCEMENT & CONFIG
function getVoucherScopeLabel(scope) {
  if (!scope || scope === 'ANY') return 'Mọi gói';
  if (scope === 'ALL') return 'Chỉ Full PRO';
  const t = (appData.topics || []).find(x => x.id === scope);
  return t ? `Chỉ: ${t.title}` : 'Chuyên đề lẻ';
}

function renderPromo() {
  const c = appData.config || {};
  document.getElementById('cfgWelcomeTitle').value = c.welcomeTitle || 'Chào mừng bạn đến với COSIA PRO!';
  document.getElementById('cfgWelcomeBody').value = c.welcomeBody || 'Tài khoản hạng Thường được xem miễn phí các bài học thử. Bạn có thể mua lẻ từng chuyên đề hoặc nâng cấp Full PRO để mở khóa toàn bộ video bấm máy CASIO, đề luyện tập và đáp án chi tiết.';
  document.getElementById('cfgWelcomeCode').value = c.welcomeCode || '';

  const scopeSel = document.getElementById('vScope');
  if (scopeSel) {
    const prevVal = scopeSel.value || 'ANY';
    const topicOpts = (appData.topics || []).map(t => `<option value="${t.id}">🔓 Chỉ chuyên đề: ${t.title}</option>`).join('');
    scopeSel.innerHTML = `
      <option value="ANY">🌐 Áp dụng cho tất cả gói</option>
      <option value="ALL">⭐ Chỉ gói Full PRO toàn khóa</option>
      ${topicOpts}
    `;
    scopeSel.value = prevVal;
  }

  document.getElementById('voucherList').innerHTML = (appData.vouchers || []).map((v, i) => `
    <span class="badge ${v.showInWelcome ? 'badge-green' : 'badge-blue'}" style="margin:0 6px 6px 0;padding:6px 10px;display:inline-flex;align-items:center;gap:6px;">
      <span><strong>${v.code}</strong> (${v.type === 'percent' ? '-' + v.value + '%' : '-' + fmtVND(v.value)}) • ${getVoucherScopeLabel(v.scope)}</span>
      <button onclick="appData.vouchers[${i}].showInWelcome=!appData.vouchers[${i}].showInWelcome;renderPromo();saveCoursesToCloud();" style="padding:2px 7px;border-radius:6px;font-size:11px;font-weight:700;background:${v.showInWelcome ? '#10b981' : 'rgba(15,23,42,.08)'};color:${v.showInWelcome ? '#fff' : 'inherit'};">${v.showInWelcome ? '📢 Đang hiện TB' : '🔇 Ẩn ở TB'}</button>
      <button onclick="appData.vouchers.splice(${i},1);renderPromo();saveCoursesToCloud();" style="color:var(--danger);font-weight:800;">✕</button>
    </span>`).join('');
}

function saveWelcomeAnnouncement() {
  appData.config = {
    ...appData.config,
    welcomeTitle: document.getElementById('cfgWelcomeTitle').value.trim(),
    welcomeBody: document.getElementById('cfgWelcomeBody').value.trim(),
    welcomeCode: document.getElementById('cfgWelcomeCode').value.trim().toUpperCase()
  };
  saveCoursesToCloud('config');
}

function addVoucher() {
  const code = document.getElementById('vCode').value.trim().toUpperCase();
  const scope = document.getElementById('vScope')?.value || 'ANY';
  const type = document.getElementById('vType').value;
  const value = Number(document.getElementById('vVal').value);
  if (!code || !value) return;
  appData.vouchers.push({ code, scope, type, value });
  document.getElementById('vCode').value = '';
  document.getElementById('vVal').value = '';
  renderPromo();
  saveCoursesToCloud('vouchers');
}

function loadConfigForm() {
  const c = appData.config || {};
  const holEl = document.getElementById('cfgHolidayMode');
  if (holEl) holEl.checked = Boolean(c.holidayMode);
  const uiEl = document.getElementById('cfgUiTheme');
  if (uiEl) uiEl.value = c.uiTheme || 'classic';

  document.getElementById('cfgSiteName').value = c.siteName || 'COSIA PRO';
  document.getElementById('cfgProPrice').value = c.proPrice || 75000;
  document.getElementById('cfgOriginalProPrice').value = c.originalProPrice || 0;
  document.getElementById('cfgPromoMinutes').value = c.promoMinutes || 0;
  document.getElementById('cfgProDays').value = c.proDays || 180;
  document.getElementById('cfgBankId').value = c.bankId || 'MB';
  document.getElementById('cfgBankAcc').value = c.bankAcc || '';
  document.getElementById('cfgBankName').value = c.bankName || '';
  document.getElementById('cfgZalo').value = c.zalo || '';
  document.getElementById('cfgFb').value = c.fb || '';
}

function saveConfig() {
  appData.config = {
    ...appData.config,
    holidayMode: Boolean(document.getElementById('cfgHolidayMode')?.checked),
    uiTheme: document.getElementById('cfgUiTheme')?.value || 'classic',
    siteName: document.getElementById('cfgSiteName').value.trim() || 'COSIA PRO',
    proPrice: Number(document.getElementById('cfgProPrice').value || 75000),
    originalProPrice: Number(document.getElementById('cfgOriginalProPrice').value || 0),
    promoMinutes: Number(document.getElementById('cfgPromoMinutes').value || 0),
    proDays: Number(document.getElementById('cfgProDays').value || 180),
    bankId: document.getElementById('cfgBankId').value.trim(),
    bankAcc: document.getElementById('cfgBankAcc').value.trim(),
    bankName: document.getElementById('cfgBankName').value.trim(),
    zalo: document.getElementById('cfgZalo').value.trim(),
    fb: document.getElementById('cfgFb').value.trim()
  };
  saveCoursesToCloud('config');
}

function removeCustomTheme() {
  if (!confirm('Gỡ giao diện Glassmorphism 3D và đưa toàn bộ web học viên về giao diện Classic gốc?')) return;
  const uiEl = document.getElementById('cfgUiTheme');
  if (uiEl) uiEl.value = 'classic';
  appData.config = { ...appData.config, uiTheme: 'classic' };
  saveCoursesToCloud('config');
  toast('🗑️ Đã gỡ giao diện mới — web đã quay về bản Classic gốc!');
}

// Auto-restore admin session
if (adminToken) {
  fetch('/api/admin?action=status').then(r => r.json()).then(j => {
    cloudMode = Boolean(j.cloudMode); hasStorage = Boolean(j.hasStorage);
    enterDashboard();
  }).catch(() => {});
}


function toggleLessonTier(ti, li) {
  const l = appData.topics[ti]?.lessons?.[li];
  if (!l) return;
  const next = l.tier === 'free' ? 'pro' : 'free';
  l.tier = next;
  delete l.isFree;
  const vids = Array.isArray(l.videos) ? l.videos : (l.videos ? [l.videos] : []);
  vids.forEach(v => { v.tier = next; });
  l.videos = vids;
  renderCms();
  saveCoursesToCloud('topics');
}

function toggleVideoTier(ti, li, vi) {
  const l = appData.topics[ti]?.lessons?.[li];
  const v = l?.videos?.[vi];
  if (!v) return;
  const next = v.tier === 'free' ? 'pro' : 'free';
  v.tier = next;
  if (l.videos.length === 1) {
    l.tier = next;
    delete l.isFree;
  }
  renderCms();
  saveCoursesToCloud('topics');
}


// ================= ADMIN Q&A MANAGEMENT =================
let adminQaItems = [];
const adminReplyImages = {};

function compressImageFile(file, maxW = 900, quality = 0.72) {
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
        const dataUrl = cv.toDataURL('image/jpeg', quality);
        resolve(dataUrl);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

async function loadAdminQa() {
  if (!cloudMode || !adminToken) return;
  try {
    const r = await fetch('/api/qa?t=' + Date.now(), {
      headers: { Authorization: 'Bearer ' + adminToken },
      cache: 'no-store'
    });
    const j = await r.json();
    if (j.ok) {
      adminQaItems = Array.isArray(j.items) ? j.items : [];
      const pending = adminQaItems.filter(q => q.status !== 'answered').length;
      const badge = document.getElementById('qaPendingBadge');
      if (badge) {
        badge.textContent = String(pending);
        badge.classList.toggle('hidden', pending === 0);
      }
      renderAdminQa();
    }
  } catch {}
}

function renderAdminQa() {
  const topicSel = document.getElementById('qaFilterTopic');
  if (topicSel) {
    const prev = topicSel.value || 'all';
    topicSel.innerHTML = `<option value="all">Tất cả chuyên đề</option>` +
      (appData.topics || []).map(t => `<option value="${t.id}">${t.title}</option>`).join('');
    topicSel.value = prev;
  }

  const stFilter = document.getElementById('qaFilterStatus')?.value || 'all';
  const tpFilter = document.getElementById('qaFilterTopic')?.value || 'all';

  const list = adminQaItems
    .filter(q => stFilter === 'all' || (stFilter === 'pending' ? q.status !== 'answered' : q.status === 'answered'))
    .filter(q => tpFilter === 'all' || (q.assignedTopicId || q.topicId) === tpFilter)
    .sort((a, b) => (a.status === 'pending' ? -1 : 1) - (b.status === 'pending' ? -1 : 1) || (b.createdAt || 0) - (a.createdAt || 0));

  const container = document.getElementById('adminQaList');
  if (!container) return;

  if (!list.length) {
    container.innerHTML = '<div style="text-align:center;color:var(--muted);padding:26px;font-size:13px;">Chưa có câu hỏi nào phù hợp bộ lọc.</div>';
    return;
  }

  const topicOpts = (selectedId) => (appData.topics || []).map(t =>
    `<option value="${t.id}" ${t.id === selectedId ? 'selected' : ''}>${t.title}</option>`
  ).join('');

  container.innerHTML = list.map(q => {
    const isAns = q.status === 'answered';
    const curAssigned = q.assignedTopicId || q.topicId || ((appData.topics && appData.topics[0]) ? appData.topics[0].id : '');
    const previewImg = adminReplyImages[q.id] || q.replyImage || '';
    const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return `<div style="border:1px solid ${isAns ? 'var(--border)' : '#f59e0b'};background:var(--surface-2);border-radius:14px;padding:14px;">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;margin-bottom:8px;">
        <div>
          <span class="badge ${isAns ? 'badge-free' : 'badge-pro'}">${isAns ? '✅ Đã trả lời' : '🔴 Chưa trả lời'}</span>
          ${q.pinned ? '<span class="badge badge-blue" style="margin-left:4px;">📌 Đã ghim</span>' : ''}
          <strong style="margin-left:6px;font-size:13.5px;">${esc(q.fullName)}</strong>
          <code style="font-size:11.5px;color:var(--muted);">@${esc(q.username)}</code>
          <div style="font-size:11.5px;color:var(--muted);margin-top:3px;">Hỏi ở bài: <strong>${esc(q.lessonTitle || q.topicTitle || '—')}</strong> • ${q.createdAt ? new Date(q.createdAt).toLocaleString('vi-VN') : ''}</div>
        </div>
        <div style="display:flex;gap:6px;">
          <button class="btn btn-sm" onclick="togglePinQa('${q.id}')">${q.pinned ? 'Bỏ ghim' : '📌 Ghim'}</button>
          <button class="btn btn-sm btn-danger" onclick="deleteQa('${q.id}')">🗑️ Xóa</button>
        </div>
      </div>

      <div style="background:#fff;border:1px solid var(--border);border-radius:10px;padding:10px 12px;font-size:13.5px;white-space:pre-wrap;margin-bottom:10px;">${esc(q.questionText)}</div>
      ${q.questionImage ? `<div style="margin-bottom:10px;"><a href="${q.questionImage}" target="_blank"><img src="${q.questionImage}" style="max-height:180px;border-radius:10px;border:1px solid var(--border);"></a></div>` : ''}

      <div style="display:grid;grid-template-columns:1fr;gap:8px;padding-top:10px;border-top:1px dashed var(--border);">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <label style="font-size:12px;font-weight:700;white-space:nowrap;">📂 Phân loại vào Chuyên đề (chỉ khách mua chuyên đề này & PRO xem):</label>
          <select id="qaTopic_${q.id}" class="form-control" style="flex:1;min-width:220px;">${topicOpts(curAssigned)}</select>
        </div>
        <textarea id="qaReply_${q.id}" class="form-control" rows="3" placeholder="Nhập câu trả lời của Admin...">${esc(q.replyText || '')}</textarea>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <label class="btn btn-sm btn-soft" style="cursor:pointer;">📷 Đính kèm ảnh lời giải<input type="file" accept="image/*" hidden onchange="pickAdminReplyImg('${q.id}', this.files[0]);this.value='';"></label>
            ${previewImg ? `<img src="${previewImg}" style="height:40px;border-radius:6px;border:1px solid var(--border);"> <button class="btn btn-sm btn-danger" onclick="clearAdminReplyImg('${q.id}')">Bỏ ảnh</button>` : ''}
          </div>
          <button class="btn btn-sm btn-primary" onclick="submitAdminReply('${q.id}')">📤 ${isAns ? 'Cập nhật trả lời & phân loại' : 'Gửi trả lời & Phân loại'}</button>
        </div>
      </div>
    </div>`;
  }).join('');
}

async function pickAdminReplyImg(qid, file) {
  if (!file) return;
  try {
    toast('⏳ Đang nén ảnh...');
    adminReplyImages[qid] = await compressImageFile(file, 900, 0.72);
    renderAdminQa();
    toast('✅ Đã đính kèm ảnh lời giải!');
  } catch (e) {
    toast('❌ ' + (e.message || 'Lỗi chọn ảnh'));
  }
}

function clearAdminReplyImg(qid) {
  adminReplyImages[qid] = '';
  const q = adminQaItems.find(x => x.id === qid);
  if (q) q.replyImage = '';
  renderAdminQa();
}

async function submitAdminReply(qid) {
  const replyText = (document.getElementById('qaReply_' + qid)?.value || '').trim();
  const assignedTopicId = document.getElementById('qaTopic_' + qid)?.value || '';
  const q = adminQaItems.find(x => x.id === qid);
  const replyImage = adminReplyImages[qid] !== undefined ? adminReplyImages[qid] : (q?.replyImage || '');
  if (!replyText && !replyImage) return toast('⚠️ Vui lòng nhập nội dung trả lời hoặc đính kèm ảnh.');

  const r = await fetch('/api/qa?action=reply', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + adminToken },
    body: JSON.stringify({ id: qid, replyText, replyImage, assignedTopicId })
  });
  const j = await r.json();
  if (!j.ok) return toast('❌ ' + (j.error || 'Gửi trả lời thất bại.'));
  delete adminReplyImages[qid];
  toast('✅ Đã trả lời & phân loại vào chuyên đề thành công!');
  await loadAdminQa();
}

async function togglePinQa(qid) {
  const r = await fetch('/api/qa?action=toggle-pin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + adminToken },
    body: JSON.stringify({ id: qid })
  });
  const j = await r.json();
  if (j.ok) await loadAdminQa();
}

async function deleteQa(qid) {
  if (!confirm('Xóa vĩnh viễn câu hỏi này?')) return;
  const r = await fetch('/api/qa?action=delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + adminToken },
    body: JSON.stringify({ id: qid })
  });
  const j = await r.json();
  if (j.ok) { toast('🗑️ Đã xóa câu hỏi.'); await loadAdminQa(); }
}
