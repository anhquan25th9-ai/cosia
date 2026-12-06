const admin = require('firebase-admin');
const crypto = require('crypto');
const {
  isFirebaseConfigured, getFirebase, hashPassword, signToken, requireAdmin, setCors, getAppDoc
} = require('./_lib');

module.exports = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') return res.status(200).end();

  const action = (req.query.action || (req.body && req.body.action) || '').toLowerCase();

  if (req.method === 'GET' && action === 'status') {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    let uiTheme = 'classic';
    let holidayMode = false;
    let zalo = '';
    let fb = '';
    if (isFirebaseConfigured()) {
      try {
        const { db } = getFirebase();
        const appData = await getAppDoc(db);
        uiTheme = (appData.config && appData.config.uiTheme) || 'classic';
        holidayMode = Boolean(appData.config && appData.config.holidayMode);
        zalo = (appData.config && appData.config.zalo) || '';
        fb = (appData.config && appData.config.fb) || '';
      } catch (_) {}
    }
    return res.status(200).json({
      ok: true,
      cloudMode: isFirebaseConfigured(),
      hasStorage: Boolean(process.env.FIREBASE_STORAGE_BUCKET),
      uiTheme,
      holidayMode,
      zalo,
      fb
    });
  }

  if (req.method === 'POST' && action === 'login') {
    const pass = String((req.body && req.body.password) || '');
    const expected = process.env.ADMIN_PASSWORD || 'admin123';
    if (pass !== expected) return res.status(401).json({ ok: false, error: 'Sai mật khẩu quản trị.' });
    const token = signToken({ role: 'admin' });
    return res.status(200).json({
      ok: true,
      token,
      cloudMode: isFirebaseConfigured(),
      hasStorage: Boolean(process.env.FIREBASE_STORAGE_BUCKET)
    });
  }

  const adminAuth = requireAdmin(req);
  if (!adminAuth) return res.status(401).json({ ok: false, error: 'Yêu cầu đăng nhập Admin.' });
  if (!isFirebaseConfigured()) {
    return res.status(503).json({ ok: false, cloudMode: false, error: 'Chưa cấu hình biến Firebase trên Vercel.' });
  }

  const { db, bucket } = getFirebase();

  try {
    // QUÉT THƯ MỤC GOOGLE DRIVE BẰNG 1 LINK (JWT SCOPE DRIVE.READONLY)
    if (req.method === 'POST' && action === 'scan-drive-folder') {
      const folderUrl = String((req.body && req.body.folderUrl) || '').trim();
      const match = folderUrl.match(/(?:folders\/|[?&]id=)([a-zA-Z0-9_-]{15,})/) || (/^[a-zA-Z0-9_-]{15,}$/.test(folderUrl) ? [null, folderUrl] : null);
      if (!match) {
        return res.status(400).json({ ok: false, error: 'Link hoặc ID thư mục Google Drive không hợp lệ.' });
      }
      const folderId = match[1];

      const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
      const privateKey = (process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n');
      const now = Math.floor(Date.now() / 1000);
      const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
      const claim = Buffer.from(JSON.stringify({
        iss: clientEmail,
        scope: 'https://www.googleapis.com/auth/drive.readonly',
        aud: 'https://oauth2.googleapis.com/token',
        iat: now,
        exp: now + 3600
      })).toString('base64url');
      const signature = crypto.createSign('RSA-SHA256').update(`${header}.${claim}`).sign(privateKey, 'base64url');

      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${header}.${claim}.${signature}`
      });
      const tokenData = await tokenRes.json();
      if (!tokenRes.ok || !tokenData.access_token) {
        return res.status(400).json({ ok: false, error: 'Không lấy được token Google Drive: ' + (tokenData.error_description || tokenData.error || 'Lỗi xác thực') });
      }

      const q = encodeURIComponent(`'${folderId}' in parents and trashed = false and mimeType != 'application/vnd.google-apps.folder'`);
      const apiUrl = `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,mimeType)&pageSize=200&supportsAllDrives=true&includeItemsFromAllDrives=true`;

      const driveRes = await fetch(apiUrl, {
        headers: { Authorization: `Bearer ${tokenData.access_token}` }
      });
      const driveData = await driveRes.json();

      if (!driveRes.ok) {
        const msg = driveData?.error?.message || 'Không truy cập được Drive API.';
        return res.status(400).json({ ok: false, error: `Lỗi Google Drive: ${msg}` });
      }

      const files = (driveData.files || [])
        .sort((a, b) => a.name.localeCompare(b.name, 'vi', { numeric: true, sensitivity: 'base' }))
        .map(f => ({
          id: f.id,
          title: f.name.replace(/\.[^/.]+$/, '').trim(),
          url: `https://drive.google.com/file/d/${f.id}/view`,
          mimeType: f.mimeType
        }));

      return res.status(200).json({ ok: true, files });
    }

    if (req.method === 'GET' && action === 'dashboard') {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      const [appData, usersSnap, ordersSnap, keysSnap] = await Promise.all([
        getAppDoc(db),
        db.collection('users').orderBy('createdAt', 'desc').limit(300).get().catch(() => db.collection('users').get()),
        db.collection('orders').orderBy('createdAt', 'desc').limit(200).get().catch(() => db.collection('orders').get()),
        db.collection('keys').orderBy('createdAt', 'desc').limit(200).get().catch(() => db.collection('keys').get())
      ]);
      const users = usersSnap.docs.map(d => {
        const u = d.data();
        return {
          username: u.username,
          fullName: u.fullName,
          contact: u.contact,
          tier: u.tier,
          proExpiresAt: u.proExpiresAt,
          unlockedTopics: Array.isArray(u.unlockedTopics) ? u.unlockedTopics : [],
          dailyDeviceSwitches: Number(u.dailyDeviceSwitches || 0),
          switchDate: u.switchDate || '',
          loginHistory: Array.isArray(u.loginHistory) ? u.loginHistory : [],
          banReason: u.banReason || '',
          status: u.status,
          createdAt: u.createdAt
        };
      });
      const orders = ordersSnap.docs.map(d => d.data());
      const keys = keysSnap.docs.map(d => d.data());
      return res.status(200).json({ ok: true, cloudMode: true, hasStorage: Boolean(bucket), appData, users, orders, keys });
    }

    if (req.method === 'POST' && action === 'update-user') {
      const { username, tier, addDays, status, toggleTopicId, resetDevices, newPassword } = req.body || {};
      const ref = db.collection('users').doc(String(username));
      const snap = await ref.get();
      if (!snap.exists) return res.status(404).json({ ok: false, error: 'Không tìm thấy học viên.' });
      const u = snap.data();
      const updates = {};

      if (newPassword !== undefined) {
        if (String(newPassword).length < 4) {
          return res.status(400).json({ ok: false, error: 'Mật khẩu mới tối thiểu 4 ký tự.' });
        }
        updates.passwordHash = hashPassword(newPassword);
        updates.activeSessionId = '';
      }

      if (tier === 'pro') {
        const days = Number(addDays || 180);
        const base = (u.proExpiresAt && u.proExpiresAt > Date.now()) ? u.proExpiresAt : Date.now();
        updates.tier = 'pro';
        updates.proExpiresAt = base + days * 86400000;
      } else if (tier === 'free') {
        updates.tier = 'free';
        updates.proExpiresAt = null;
      }

      if (toggleTopicId) {
        const curList = Array.isArray(u.unlockedTopics) ? u.unlockedTopics : [];
        updates.unlockedTopics = curList.includes(toggleTopicId)
          ? curList.filter(id => id !== toggleTopicId)
          : [...curList, toggleTopicId];
      }

      if (resetDevices) {
        updates.dailyDeviceSwitches = 0;
        updates.lastDeviceId = '';
        updates.activeSessionId = '';
      }

      if (status) {
        updates.status = status;
        if (status === 'active') updates.banReason = '';
      }

      await ref.update(updates);
      return res.status(200).json({ ok: true });
    }

    if (req.method === 'POST' && action === 'approve-order') {
      const { orderCode } = req.body || {};
      const oRef = db.collection('orders').doc(String(orderCode).toUpperCase());
      const oSnap = await oRef.get();
      if (!oSnap.exists) return res.status(404).json({ ok: false, error: 'Không tìm thấy đơn hàng.' });
      const order = oSnap.data();

      if (order.status !== 'paid') {
        await oRef.update({ status: 'paid', paidAt: Date.now(), paidAmount: Number(order.finalAmount || 0) });
        const uRef = db.collection('users').doc(order.username);
        const uSnap = await uRef.get();
        if (uSnap.exists) {
          const u = uSnap.data();
          if (order.targetTopicId && order.targetTopicId !== 'ALL') {
            const unlocked = Array.isArray(u.unlockedTopics) ? u.unlockedTopics : [];
            if (!unlocked.includes(order.targetTopicId)) unlocked.push(order.targetTopicId);
            await uRef.update({ unlockedTopics: unlocked });
          } else {
            const base = (u.proExpiresAt && u.proExpiresAt > Date.now()) ? u.proExpiresAt : Date.now();
            await uRef.update({ tier: 'pro', proExpiresAt: base + Number(order.days || 180) * 86400000 });
          }
        }
      }
      return res.status(200).json({ ok: true });
    }

    if (req.method === 'POST' && action === 'create-keys') {
      const count = Math.min(50, Math.max(1, Number((req.body && req.body.count) || 1)));
      const days = Number((req.body && req.body.days) || 180);
      const note = String((req.body && req.body.note) || '').trim();
      const created = [];
      const batch = db.batch();
      for (let i = 0; i < count; i++) {
        const seg = () => Math.random().toString(36).slice(2, 6).toUpperCase();
        const code = `PRO-${seg()}-${seg()}`;
        const doc = { code, days, note, status: 'active', usedBy: null, createdAt: Date.now() };
        batch.set(db.collection('keys').doc(code), doc);
        created.push(doc);
      }
      await batch.commit();
      return res.status(200).json({ ok: true, keys: created });
    }

    if (req.method === 'POST' && action === 'upload-url') {
      if (!bucket) return res.status(400).json({ ok: false, error: 'Chưa cấu hình FIREBASE_STORAGE_BUCKET.' });
      const { fileName, contentType, folder } = req.body || {};
      const safeName = `${folder || 'uploads'}/${Date.now()}_${String(fileName || 'file').replace(/[^a-zA-Z0-9._-]/g, '_')}`;
      const file = bucket.file(safeName);
      const [uploadUrl] = await file.getSignedUrl({
        version: 'v4',
        action: 'write',
        expires: Date.now() + 15 * 60 * 1000,
        contentType: contentType || 'application/octet-stream'
      });
      const publicUrl = `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(safeName)}?alt=media`;
      return res.status(200).json({ ok: true, uploadUrl, publicUrl });
    }

    return res.status(400).json({ ok: false, error: 'Action không hợp lệ.' });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
};
