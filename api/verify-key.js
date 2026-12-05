const { getDb } = require('./_firebase');

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method not allowed' });

  try {
    const { key, deviceId, sessionId, action } = req.body || {};
    if (!key || !deviceId) {
      return res.status(400).json({ ok: false, error: 'Thiếu mã Key hoặc Device ID.' });
    }

    const db = getDb();
    const keyCode = String(key).trim().toUpperCase();
    const ref = db.collection('keys').doc(keyCode);
    const snap = await ref.get();

    if (!snap.exists) {
      return res.status(404).json({ ok: false, error: 'Mã Key không tồn tại.' });
    }

    const data = snap.data();
    if (data.status === 'locked') {
      return res.status(403).json({ ok: false, error: 'Key này đã bị Admin khóa.' });
    }

    const now = Date.now();
    if (data.expiresAt && now > data.expiresAt) {
      return res.status(403).json({ ok: false, error: 'Key đã hết hạn sử dụng. Vui lòng gia hạn.' });
    }

    // Kiem tra gioi han thiet bi
    const devices = Array.isArray(data.devices) ? data.devices : [];
    const maxDevices = Number(data.maxDevices || 1);
    if (!devices.includes(deviceId)) {
      if (devices.length >= maxDevices) {
        return res.status(403).json({
          ok: false,
          error: `Key đã đạt giới hạn ${maxDevices} thiết bị. Liên hệ Admin để reset thiết bị.`
        });
      }
      devices.push(deviceId);
    }

    // Heartbeat / Single Active Session
    if (action === 'heartbeat') {
      if (data.activeSessionId && sessionId && data.activeSessionId !== sessionId) {
        return res.status(409).json({
          ok: false,
          kicked: true,
          error: 'Tài khoản vừa được đăng nhập ở một thiết bị hoặc trình duyệt khác.'
        });
      }
      await ref.update({ lastSeenAt: now });
      return res.status(200).json({ ok: true, valid: true });
    }

    // Dang nhap moi -> cap nhat activeSessionId de da phien cu
    const newSessionId = sessionId || `sess_${now}_${Math.random().toString(36).slice(2, 8)}`;
    await ref.update({
      devices,
      activeSessionId: newSessionId,
      lastDeviceId: deviceId,
      lastSeenAt: now
    });

    return res.status(200).json({
      ok: true,
      sessionId: newSessionId,
      keyInfo: {
        code: keyCode,
        owner: data.owner || 'Học viên VIP',
        scope: data.scope || 'all',
        topicIds: data.topicIds || [],
        expiresAt: data.expiresAt || null
      }
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message || 'Lỗi máy chủ' });
  }
};
