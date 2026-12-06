const admin = require('firebase-admin');
const {
  isFirebaseConfigured, getFirebase, signToken, requireAdmin, setCors, getAppDoc
} = require('./_lib');

module.exports = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') return res.status(200).end();

  const action = (req.query.action || (req.body && req.body.action) || '').toLowerCase();

  if (req.method === 'GET' && action === 'status') {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    let holidayMode = false;
    try {
      if (isFirebaseConfigured()) {
        const { db } = getFirebase();
        const appData = await getAppDoc(db);
        holidayMode = Boolean(appData?.config?.holidayMode);
      }
    } catch (_) {}

    return res.status(200).json({
      ok: true,
      cloudMode: isFirebaseConfigured(),
      hasStorage: Boolean(process.env.FIREBASE_STORAGE_BUCKET),
      holidayMode
    });
  }

  if (req.method === 'POST' && action === 'login') {
    const pass = String((req.body && req.body.password) || '');
    const expected = process.env.ADMIN_PASSWORD || 'admin123';
    if (pass !== expected) return res.status(401).json({ ok: false, error: 'Sai mật khẩu quản trị.' });
    const token = signToken({ role: 'admin' });
    return res.status(200).json({ ok: true, token, cloudMode: isFirebaseConfigured(), hasStorage: Boolean(process.env.FIREBASE_STORAGE_BUCKET) });
  }

  const adminAuth = requireAdmin(req);
  if (!adminAuth) return res.status(401).json({ ok: false, error: 'Yêu cầu đăng nhập Admin.' });
  if (!isFirebaseConfigured()) {
    return res.status(503).json({ ok: false, cloudMode: false, error: 'Chưa cấu hình biến Firebase trên Vercel.' });
  }

  const { db, bucket } = getFirebase();

  try {
    // QUÉT THƯ MỤC GOOGLE DRIVE BẰNG 1 LINK
    if (req.method === 'POST' && action === 'scan-drive-folder') {
      const folderUrl = String((req.body && req.body.folderUrl) || '').trim();
      const match = folderUrl.match(/(?:folders\/|[?&]id=)([a-zA-Z0-9_-]{15,})/) || (/^[a-zA-Z0-9_-]{15,}$/.test(folderUrl) ? [null, folderUrl] : null);
      if (!match) {
        return res.status(400).json({ ok: false, error: 'Link hoặc ID thư mục Google Drive không hợp lệ.' });
      }
      const folderId = match[1];
      const tokenObj = await admin.app().options.credential.getAccessToken();
      const q = encodeURIComponent(`'${folderId}' in parents and trashed = false and mimeType != 'application/vnd.google-apps.folder'`);
      const apiUrl = `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,mimeType)&pageSize=200&supportsAllDrives=true&includeItemsFromAllDrives=true`;

      const driveRes = await fetch(apiUrl, {
        headers: { Authorization: `Bearer ${tokenObj.access_token}` }
      });
      const driveData = await driveRes.json();

      if (!driveRes.ok) {
        const msg = driveData?.error?.message || 'Không truy cập được Drive API.';
        return res.status(400).json({ ok: false, error: `Lỗi Google Drive: ${msg} (Hãy bật Google Drive API trên Google Cloud & share thư mục).` });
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
      const { username, tier, addDays, status, toggleTopicId, resetDevices } = req.body || {};
      const ref = db.collection('users').doc(String(username));
      const snap = await ref.get();
      if (!snap.exists) return res.status(404).json({ ok: false, error: 'Không tìm thấy học viên.' });
      const u = snap.data();
      const updates = {};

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
      }

      if (status === 'active' || status === 'locked') {
        updates.status = status;
        if (status === 'active') updates.banReason = '';
      }

      await ref.update(updates);
      return res.status(200).json({ ok: true });
    }

    if (req.method === 'POST' && action === 'approve-order') {
      const { orderCode } = req.body || {};
      const orderRef = db.collection('orders').doc(String(orderCode));
      const orderSnap = await orderRef.get();
      if (!orderSnap.exists) return res.status(404).json({ ok: false, error: 'Không thấy đơn.' });
      const order = orderSnap.data();
      if (order.status === 'paid') return res.status(200).json({ ok: true });

      const now = Date.now();
      const days = Number(order.days || 180);
      const targetTopicId = order.targetTopicId || 'ALL';
      const userRef = db.collection('users').doc(order.username);
      const userSnap = await userRef.get();
      if (userSnap.exists) {
        const u = userSnap.data();
        if (targetTopicId === 'ALL') {
          const base = (u.proExpiresAt && u.proExpiresAt > now) ? u.proExpiresAt : now;
          await userRef.update({ tier: 'pro', proExpiresAt: base + days * 86400000 });
        } else {
          await userRef.update({
            unlockedTopics: admin.firestore.FieldValue.arrayUnion(targetTopicId)
          });
        }
      }
      await orderRef.update({ status: 'paid', paidAt: now, paidAmount: order.finalAmount });
      return res.status(200).json({ ok: true });
    }

    if (req.method === 'POST' && action === 'create-keys') {
      const count = Math.min(20, Math.max(1, Number(req.body.count || 1)));
      const days = Number(req.body.days || 180);
      const note = String(req.body.note || '').trim();
      const created = [];
      for (let i = 0; i < count; i++) {
        const code = 'PRO-' + Math.random().toString(36).slice(2, 6).toUpperCase() + '-' + Math.random().toString(36).slice(2, 6).toUpperCase();
        const doc = { code, days, note, status: 'active', usedBy: '', createdAt: Date.now() };
        await db.collection('keys').doc(code).set(doc);
        created.push(doc);
      }
      return res.status(200).json({ ok: true, keys: created });
    }

    if (req.method === 'POST' && action === 'toggle-key') {
      const { code } = req.body || {};
      const ref = db.collection('keys').doc(String(code));
      const snap = await ref.get();
      if (!snap.exists) return res.status(404).json({ ok: false, error: 'Không thấy key.' });
      const next = snap.data().status === 'locked' ? 'active' : 'locked';
      await ref.update({ status: next });
      return res.status(200).json({ ok: true, status: next });
    }

    if (req.method === 'POST' && action === 'upload-url') {
      if (!bucket) {
        return res.status(400).json({ ok: false, error: 'Chưa điền biến FIREBASE_STORAGE_BUCKET trên Vercel.' });
      }
      const { fileName, contentType, folder } = req.body || {};
      const safeName = String(fileName || 'file').replace(/[^a-zA-Z0-9._-]/g, '_');
      const path = `${folder || 'media'}/${Date.now()}_${safeName}`;
      const file = bucket.file(path);
      const [uploadUrl] = await file.getSignedUrl({
        version: 'v4',
        action: 'write',
        expires: Date.now() + 15 * 60 * 1000,
        contentType: contentType || 'application/octet-stream'
      });
      const publicUrl = `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(path)}?alt=media`;
      return res.status(200).json({ ok: true, uploadUrl, publicUrl, path });
    }

    return res.status(400).json({ ok: false, error: 'Action không hợp lệ.' });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
};
