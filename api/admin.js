const crypto = require('crypto');
const {
  isFirebaseConfigured, getFirebase, signToken, requireAdmin, setCors, getAppDoc
} = require('./_lib');

function isCloudinaryConfigured() {
  return Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
    process.env.CLOUDINARY_API_KEY &&
    process.env.CLOUDINARY_API_SECRET
  );
}

function getStorageInfo(bucket) {
  if (isCloudinaryConfigured()) return { hasStorage: true, storageProvider: 'cloudinary' };
  if (bucket || process.env.FIREBASE_STORAGE_BUCKET) return { hasStorage: true, storageProvider: 'firebase' };
  return { hasStorage: false, storageProvider: 'none' };
}

module.exports = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') return res.status(200).end();

  const action = (req.query.action || (req.body && req.body.action) || '').toLowerCase();

  // Status check (public)
  if (req.method === 'GET' && action === 'status') {
    const st = getStorageInfo(null);
    return res.status(200).json({
      ok: true,
      cloudMode: isFirebaseConfigured(),
      hasStorage: st.hasStorage,
      storageProvider: st.storageProvider
    });
  }

  // Admin Login
  if (req.method === 'POST' && action === 'login') {
    const pass = String((req.body && req.body.password) || '');
    const expected = process.env.ADMIN_PASSWORD || 'admin123';
    if (pass !== expected) return res.status(401).json({ ok: false, error: 'Sai mật khẩu quản trị.' });
    const token = signToken({ role: 'admin' });
    const st = getStorageInfo(null);
    return res.status(200).json({
      ok: true,
      token,
      cloudMode: isFirebaseConfigured(),
      hasStorage: st.hasStorage,
      storageProvider: st.storageProvider
    });
  }

  const adminAuth = requireAdmin(req);
  if (!adminAuth) return res.status(401).json({ ok: false, error: 'Yêu cầu đăng nhập Admin.' });
  if (!isFirebaseConfigured()) {
    return res.status(503).json({ ok: false, cloudMode: false, error: 'Chưa cấu hình biến Firebase trên Vercel.' });
  }

  const { db, bucket } = getFirebase();

  try {
    // Load all admin dashboard data
    if (req.method === 'GET' && action === 'dashboard') {
      const [appData, usersSnap, ordersSnap, keysSnap] = await Promise.all([
        getAppDoc(db),
        db.collection('users').orderBy('createdAt', 'desc').limit(300).get().catch(() => db.collection('users').get()),
        db.collection('orders').orderBy('createdAt', 'desc').limit(200).get().catch(() => db.collection('orders').get()),
        db.collection('keys').orderBy('createdAt', 'desc').limit(200).get().catch(() => db.collection('keys').get())
      ]);
      const users = usersSnap.docs.map(d => {
        const u = d.data();
        return { username: u.username, fullName: u.fullName, contact: u.contact, tier: u.tier, proExpiresAt: u.proExpiresAt, status: u.status, createdAt: u.createdAt };
      });
      const orders = ordersSnap.docs.map(d => d.data());
      const keys = keysSnap.docs.map(d => d.data());
      const st = getStorageInfo(bucket);
      return res.status(200).json({
        ok: true,
        cloudMode: true,
        hasStorage: st.hasStorage,
        storageProvider: st.storageProvider,
        appData, users, orders, keys
      });
    }

    // Update user tier / lock / extend
    if (req.method === 'POST' && action === 'update-user') {
      const { username, tier, addDays, status } = req.body || {};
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
      if (status === 'active' || status === 'locked') updates.status = status;
      await ref.update(updates);
      return res.status(200).json({ ok: true });
    }

    // Approve pending VietQR order -> upgrade user to PRO
    if (req.method === 'POST' && action === 'approve-order') {
      const { orderCode } = req.body || {};
      const orderRef = db.collection('orders').doc(String(orderCode));
      const orderSnap = await orderRef.get();
      if (!orderSnap.exists) return res.status(404).json({ ok: false, error: 'Không thấy đơn.' });
      const order = orderSnap.data();
      if (order.status === 'paid') return res.status(200).json({ ok: true });

      const now = Date.now();
      const days = Number(order.days || 180);
      const userRef = db.collection('users').doc(order.username);
      const userSnap = await userRef.get();
      if (userSnap.exists) {
        const u = userSnap.data();
        const base = (u.proExpiresAt && u.proExpiresAt > now) ? u.proExpiresAt : now;
        await userRef.update({ tier: 'pro', proExpiresAt: base + days * 86400000 });
      }
      await orderRef.update({ status: 'paid', paidAt: now, paidAmount: order.finalAmount });
      return res.status(200).json({ ok: true });
    }

    // Generate Pro Activation Keys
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

    // Direct browser upload: Cloudinary (free, no card) OR Firebase Storage fallback
    if (req.method === 'POST' && action === 'upload-url') {
      const { fileName, contentType, folder } = req.body || {};
      const cleanFolder = `edupro/${String(folder || 'media').replace(/[^a-zA-Z0-9_-]/g, '')}`;

      if (isCloudinaryConfigured()) {
        const cloudName = process.env.CLOUDINARY_CLOUD_NAME.trim();
        const apiKey = process.env.CLOUDINARY_API_KEY.trim();
        const apiSecret = process.env.CLOUDINARY_API_SECRET.trim();
        const timestamp = Math.floor(Date.now() / 1000);
        const toSign = `folder=${cleanFolder}&timestamp=${timestamp}${apiSecret}`;
        const signature = crypto.createHash('sha1').update(toSign).digest('hex');
        return res.status(200).json({
          ok: true,
          provider: 'cloudinary',
          uploadUrl: `https://api.cloudinary.com/v1_1/${cloudName}/auto/upload`,
          apiKey,
          timestamp,
          folder: cleanFolder,
          signature
        });
      }

      if (bucket) {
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
        return res.status(200).json({ ok: true, provider: 'firebase', uploadUrl, publicUrl, path });
      }

      return res.status(400).json({
        ok: false,
        error: 'Chưa cấu hình Cloudinary (CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET) trên Vercel.'
      });
    }

    return res.status(400).json({ ok: false, error: 'Action không hợp lệ.' });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
};
