const {
  isFirebaseConfigured, getFirebase, hashPassword, verifyPassword,
  signToken, requireUser, setCors, getAppDoc
} = require('./_lib');

function sanitizeUser(u) {
  const now = Date.now();
  const isPro = u.tier === 'pro' && (!u.proExpiresAt || u.proExpiresAt > now);
  return {
    username: u.username,
    fullName: u.fullName || u.username,
    contact: u.contact || '',
    tier: isPro ? 'pro' : 'free',
    proExpiresAt: isPro ? (u.proExpiresAt || null) : null,
    unlockedTopics: Array.isArray(u.unlockedTopics) ? u.unlockedTopics : [],
    status: u.status || 'active',
    createdAt: u.createdAt || null
  };
}

module.exports = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') return res.status(200).end();

  if (!isFirebaseConfigured()) {
    return res.status(503).json({
      ok: false,
      cloudMode: false,
      error: 'Chưa cấu hình biến môi trường Firebase trên Vercel.'
    });
  }

  const { db } = getFirebase();
  const action = (req.query.action || (req.body && req.body.action) || '').toLowerCase();

  try {
    // REGISTER
    if (req.method === 'POST' && action === 'register') {
      const { username, password, fullName, contact } = req.body || {};
      const cleanUser = String(username || '').trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '');
      if (cleanUser.length < 3) {
        return res.status(400).json({ ok: false, error: 'Tên đăng nhập tối thiểu 3 ký tự (chữ thường, số, dấu chấm/gạch dưới).' });
      }
      if (!password || String(password).length < 4) {
        return res.status(400).json({ ok: false, error: 'Mật khẩu tối thiểu 4 ký tự.' });
      }

      const ref = db.collection('users').doc(cleanUser);
      const snap = await ref.get();
      if (snap.exists) {
        return res.status(409).json({ ok: false, error: 'Tên đăng nhập đã tồn tại. Vui lòng chọn tên khác.' });
      }

      const now = Date.now();
      const sessionId = `sess_${now}_${Math.random().toString(36).slice(2, 8)}`;
      const userDoc = {
        username: cleanUser,
        fullName: String(fullName || cleanUser).trim(),
        contact: String(contact || '').trim(),
        passwordHash: hashPassword(password),
        tier: 'free',
        proExpiresAt: null,
        unlockedTopics: [],
        status: 'active',
        activeSessionId: sessionId,
        createdAt: now,
        lastLoginAt: now
      };
      await ref.set(userDoc);

      const token = signToken({ role: 'user', username: cleanUser, sessionId });
      return res.status(200).json({ ok: true, token, user: sanitizeUser(userDoc) });
    }

    // LOGIN
    if (req.method === 'POST' && action === 'login') {
      const { username, password } = req.body || {};
      const cleanUser = String(username || '').trim().toLowerCase();
      if (!cleanUser || !password) {
        return res.status(400).json({ ok: false, error: 'Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.' });
      }

      const ref = db.collection('users').doc(cleanUser);
      const snap = await ref.get();
      if (!snap.exists) {
        return res.status(401).json({ ok: false, error: 'Tài khoản không tồn tại.' });
      }
      const userDoc = snap.data();
      if (userDoc.status === 'locked') {
        return res.status(403).json({ ok: false, error: 'Tài khoản này đã bị quản trị viên khóa.' });
      }
      if (!verifyPassword(password, userDoc.passwordHash)) {
        return res.status(401).json({ ok: false, error: 'Sai mật khẩu.' });
      }

      const now = Date.now();
      const sessionId = `sess_${now}_${Math.random().toString(36).slice(2, 8)}`;
      await ref.update({ activeSessionId: sessionId, lastLoginAt: now });

      const token = signToken({ role: 'user', username: cleanUser, sessionId });
      return res.status(200).json({ ok: true, token, user: sanitizeUser(userDoc) });
    }

    // ME
    if (req.method === 'GET' && action === 'me') {
      const auth = requireUser(req);
      if (!auth) return res.status(401).json({ ok: false, error: 'Chưa đăng nhập.' });
      const snap = await db.collection('users').doc(auth.username).get();
      if (!snap.exists) return res.status(401).json({ ok: false, error: 'Tài khoản không tồn tại.' });
      const userDoc = snap.data();
      if (userDoc.status === 'locked') {
        return res.status(403).json({ ok: false, kicked: true, error: 'Tài khoản đã bị khóa.' });
      }
      if (userDoc.activeSessionId && userDoc.activeSessionId !== auth.sessionId) {
        return res.status(409).json({ ok: false, kicked: true, error: 'Tài khoản vừa đăng nhập ở thiết bị khác.' });
      }
      return res.status(200).json({ ok: true, user: sanitizeUser(userDoc) });
    }

    // REDEEM PRO KEY
    if (req.method === 'POST' && action === 'redeem') {
      const auth = requireUser(req);
      if (!auth) return res.status(401).json({ ok: false, error: 'Vui lòng đăng nhập trước.' });
      const keyCode = String((req.body && req.body.key) || '').trim().toUpperCase();
      if (!keyCode) return res.status(400).json({ ok: false, error: 'Vui lòng nhập mã kích hoạt Pro.' });

      const keyRef = db.collection('keys').doc(keyCode);
      const keySnap = await keyRef.get();
      if (!keySnap.exists) return res.status(404).json({ ok: false, error: 'Mã kích hoạt không tồn tại.' });
      const keyData = keySnap.data();
      if (keyData.status === 'locked') return res.status(403).json({ ok: false, error: 'Mã này đã bị khóa.' });
      if (keyData.usedBy && keyData.usedBy !== auth.username) {
        return res.status(403).json({ ok: false, error: 'Mã kích hoạt này đã được tài khoản khác sử dụng.' });
      }

      const appData = await getAppDoc(db);
      const days = Number(keyData.days || appData.config.proDays || 180);
      const userRef = db.collection('users').doc(auth.username);
      const userSnap = await userRef.get();
      const userDoc = userSnap.data();
      const baseTime = (userDoc.proExpiresAt && userDoc.proExpiresAt > Date.now()) ? userDoc.proExpiresAt : Date.now();
      const newExpiry = baseTime + days * 86400000;

      await userRef.update({ tier: 'pro', proExpiresAt: newExpiry });
      await keyRef.update({ status: 'used', usedBy: auth.username, usedAt: Date.now() });

      const updated = { ...userDoc, tier: 'pro', proExpiresAt: newExpiry };
      return res.status(200).json({ ok: true, user: sanitizeUser(updated), message: `Đã nâng cấp hạng PRO (+${days} ngày)!` });
    }

    return res.status(400).json({ ok: false, error: 'Action không hợp lệ.' });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message || 'Lỗi máy chủ' });
  }
};
