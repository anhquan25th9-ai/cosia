const {
  isFirebaseConfigured, getFirebase, hashPassword, verifyPassword,
  signToken, requireUser, verifyActiveUser, setCors, getAppDoc, sendTelegram
} = require('./_lib');

function getClientIp(req) {
  const fwd = req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || '';
  return String(fwd).split(',')[0].trim() || 'Unknown IP';
}

function getTodayStr() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
}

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
    topicCredit: Number(u.topicCredit || 0),
    completedLessons: Array.isArray(u.completedLessons) ? u.completedLessons : [],
    lessonNotes: (u.lessonNotes && typeof u.lessonNotes === 'object') ? u.lessonNotes : {},
    status: u.status || 'active',
    createdAt: u.createdAt || null
  };
}

module.exports = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') return res.status(200).end();

  if (!isFirebaseConfigured()) {
    return res.status(503).json({ ok: false, cloudMode: false, error: 'Chưa cấu hình biến môi trường Firebase trên Vercel.' });
  }

  const { db } = getFirebase();
  const action = (req.query.action || (req.body && req.body.action) || '').toLowerCase();

  try {
    // REGISTER
    if (req.method === 'POST' && action === 'register') {
      const { username, password, fullName, contact, deviceId } = req.body || {};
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
      const ip = getClientIp(req);
      const sessionId = `sess_${now}_${Math.random().toString(36).slice(2, 8)}`;
      const userDoc = {
        username: cleanUser,
        fullName: String(fullName || cleanUser).trim(),
        contact: String(contact || '').trim(),
        passwordHash: hashPassword(password),
        tier: 'free',
        proExpiresAt: null,
        unlockedTopics: [],
        topicCredit: 0,
        status: 'active',
        activeSessionId: sessionId,
        lastDeviceId: String(deviceId || ''),
        switchDate: getTodayStr(),
        dailyDeviceSwitches: 0,
        loginHistory: [{ ip, time: now, ua: String(req.headers['user-agent'] || '').slice(0, 80) }],
        createdAt: now,
        lastLoginAt: now
      };
      await ref.set(userDoc);

      const token = signToken({ role: 'user', username: cleanUser, sessionId });
      return res.status(200).json({ ok: true, token, user: sanitizeUser(userDoc) });
    }

    // LOGIN
    if (req.method === 'POST' && action === 'login') {
      const { username, password, deviceId } = req.body || {};
      const cleanUser = String(username || '').trim().toLowerCase();
      if (!cleanUser || !password) {
        return res.status(400).json({ ok: false, error: 'Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.' });
      }

      const ref = db.collection('users').doc(cleanUser);
      const snap = await ref.get();
      if (!snap.exists) return res.status(401).json({ ok: false, error: 'Tài khoản không tồn tại.' });

      const userDoc = snap.data();
      if (userDoc.status === 'locked') {
        return res.status(403).json({ ok: false, error: 'Tài khoản này đã bị khóa do vi phạm quy định hoặc thao tác bất thường.' });
      }
      if (!verifyPassword(password, userDoc.passwordHash)) {
        return res.status(401).json({ ok: false, error: 'Sai mật khẩu.' });
      }

      const now = Date.now();
      const today = getTodayStr();
      const curDevice = String(deviceId || '');
      let switches = userDoc.switchDate === today ? Number(userDoc.dailyDeviceSwitches || 0) : 0;

      if (curDevice && userDoc.lastDeviceId && userDoc.lastDeviceId !== curDevice) {
        switches += 1;
        if (switches > 3) {
          await sendTelegram(`🚨 <b>CẢNH BÁO CHIA SẺ TÀI KHOẢN</b>\nTài khoản <code>${cleanUser}</code> vượt quá 3 thiết bị trong ngày ${today}.`);
          return res.status(429).json({
            ok: false,
            error: 'Tài khoản đã vượt quá giới hạn 3 lần đổi thiết bị trong ngày hôm nay. Vui lòng quay lại vào ngày mai.'
          });
        }
      }

      const ip = getClientIp(req);
      const history = Array.isArray(userDoc.loginHistory) ? userDoc.loginHistory : [];
      const nextHistory = [{ ip, time: now, ua: String(req.headers['user-agent'] || '').slice(0, 80) }, ...history].slice(0, 12);

      const sessionId = `sess_${now}_${Math.random().toString(36).slice(2, 8)}`;
      await ref.update({
        activeSessionId: sessionId,
        lastLoginAt: now,
        lastDeviceId: curDevice || userDoc.lastDeviceId || '',
        switchDate: today,
        dailyDeviceSwitches: switches,
        loginHistory: nextHistory
      });

      const token = signToken({ role: 'user', username: cleanUser, sessionId });
      return res.status(200).json({ ok: true, token, user: sanitizeUser(userDoc) });
    }

    // ME (Giới hạn bù trừ tối đa 50% giá gói Full PRO)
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

      let rawPaidTopics = 0;
      let maxCap = 0;
      try {
        const [appData, ordersSnap] = await Promise.all([
          getAppDoc(db),
          db.collection('orders').where('username', '==', auth.username).get()
        ]);
        const proPrice = Number(appData.config.proPrice || 75000);
        maxCap = Math.floor(proPrice * 0.5);
        ordersSnap.forEach(d => {
          const o = d.data();
          if (o.status === 'paid' && o.targetTopicId && o.targetTopicId !== 'ALL') {
            rawPaidTopics += Number(o.paidAmount || o.finalAmount || 0);
          }
        });
      } catch (_) {}

      const effectiveCredit = Math.min(rawPaidTopics, maxCap);
      const clean = sanitizeUser({ ...userDoc, topicCredit: effectiveCredit });
      return res.status(200).json({ ok: true, user: clean });
    }

    // SAVE LEARNING PROGRESS & PERSONAL NOTES TO CLOUD
    if (req.method === 'POST' && action === 'save-progress') {
      const check = await verifyActiveUser(req, db);
      if (check.error) {
        return res.status(check.status).json({ ok: false, kicked: Boolean(check.kicked), error: check.error });
      }
      const { completedLessons, lessonId, note } = req.body || {};
      const updates = { progressUpdatedAt: Date.now() };
      if (Array.isArray(completedLessons)) {
        updates.completedLessons = completedLessons.map(x => String(x)).slice(0, 500);
      }
      if (lessonId !== undefined && typeof note === 'string') {
        const curNotes = (check.user.lessonNotes && typeof check.user.lessonNotes === 'object') ? { ...check.user.lessonNotes } : {};
        const cleanId = String(lessonId).slice(0, 80);
        if (note.trim()) curNotes[cleanId] = note.slice(0, 4000);
        else delete curNotes[cleanId];
        updates.lessonNotes = curNotes;
      }
      await check.ref.update(updates);
      return res.status(200).json({ ok: true });
    }

    // CHANGE PASSWORD (SELF-SERVICE)
    if (req.method === 'POST' && action === 'change-password') {
      const check = await verifyActiveUser(req, db);
      if (check.error) {
        return res.status(check.status).json({ ok: false, kicked: Boolean(check.kicked), error: check.error });
      }
      const { oldPassword, newPassword } = req.body || {};
      if (!oldPassword || !newPassword || String(newPassword).length < 4) {
        return res.status(400).json({ ok: false, error: 'Mật khẩu mới phải từ 4 ký tự trở lên.' });
      }
      if (!verifyPassword(oldPassword, check.user.passwordHash)) {
        return res.status(400).json({ ok: false, error: 'Mật khẩu hiện tại không đúng.' });
      }
      await check.ref.update({ passwordHash: hashPassword(newPassword) });
      return res.status(200).json({ ok: true, message: 'Đã đổi mật khẩu thành công!' });
    }

    // BAN USER ON REPEATED DEVTOOLS / F12
    if (req.method === 'POST' && action === 'ban-self') {
      const auth = requireUser(req);
      if (!auth) return res.status(401).json({ ok: false });
      const reason = String((req.body && req.body.reason) || 'Mở công cụ kiểm tra mã nguồn (F12) quá 3 lần');
      const ip = getClientIp(req);
      await db.collection('users').doc(auth.username).update({
        status: 'locked',
        banReason: reason,
        bannedAt: Date.now()
      });
      await sendTelegram(`⛔ <b>ĐÃ TỰ ĐỘNG KHÓA TÀI KHOẢN</b>\n• User: <code>${auth.username}</code>\n• Lý do: ${reason}\n• IP: <code>${ip}</code>`);
      return res.status(200).json({ ok: true });
    }

    // REDEEM PRO KEY (TRANSACTION-SAFE)
    if (req.method === 'POST' && action === 'redeem') {
      const check = await verifyActiveUser(req, db);
      if (check.error) return res.status(check.status).json({ ok: false, kicked: Boolean(check.kicked), error: check.error });
      const keyCode = String((req.body && req.body.key) || '').trim().toUpperCase();
      if (!keyCode) return res.status(400).json({ ok: false, error: 'Vui lòng nhập mã kích hoạt Pro.' });

      const appData = await getAppDoc(db);
      const keyRef = db.collection('keys').doc(keyCode);
      const userRef = check.ref;
      const now = Date.now();

      const txRes = await db.runTransaction(async (tx) => {
        const keySnap = await tx.get(keyRef);
        if (!keySnap.exists) return { err: 'Mã kích hoạt không tồn tại.', code: 404 };
        const keyData = keySnap.data();
        if (keyData.status === 'locked') return { err: 'Mã này đã bị khóa.', code: 403 };
        if (keyData.status === 'used' || keyData.usedBy) {
          return { err: 'Mã kích hoạt này đã được sử dụng.', code: 403 };
        }
        const userSnap = await tx.get(userRef);
        const userDoc = userSnap.data();
        const days = Number(keyData.days || appData.config.proDays || 180);
        const baseTime = (userDoc.proExpiresAt && userDoc.proExpiresAt > now) ? userDoc.proExpiresAt : now;
        const newExpiry = baseTime + days * 86400000;

        tx.update(userRef, { tier: 'pro', proExpiresAt: newExpiry });
        tx.update(keyRef, { status: 'used', usedBy: check.auth.username, usedAt: now });
        return { ok: true, days, updated: { ...userDoc, tier: 'pro', proExpiresAt: newExpiry } };
      });

      if (txRes.err) return res.status(txRes.code).json({ ok: false, error: txRes.err });
      return res.status(200).json({ ok: true, user: sanitizeUser(txRes.updated), message: `Đã nâng cấp hạng PRO (+${txRes.days} ngày)!` });
    }

    return res.status(400).json({ ok: false, error: 'Action không hợp lệ.' });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message || 'Lỗi máy chủ' });
  }
};
