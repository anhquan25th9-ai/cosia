const {
  isFirebaseConfigured, getFirebase, requireUser, requireAdmin, setCors, getAppDoc
} = require('./_lib');

module.exports = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') return res.status(200).end();

  if (!isFirebaseConfigured()) {
    return res.status(503).json({ ok: false, cloudMode: false, error: 'Chưa cấu hình Firebase.' });
  }

  const { db } = getFirebase();

  try {
    if (req.method === 'GET') {
      const appData = await getAppDoc(db);
      const adminAuth = requireAdmin(req);
      if (adminAuth) {
        return res.status(200).json({ ok: true, cloudMode: true, ...appData });
      }

      const userAuth = requireUser(req);
      if (!userAuth) {
        return res.status(401).json({ ok: false, error: 'Vui lòng đăng nhập để xem khóa học.' });
      }

      const userSnap = await db.collection('users').doc(userAuth.username).get();
      if (!userSnap.exists) return res.status(401).json({ ok: false, error: 'Tài khoản không tồn tại.' });
      const u = userSnap.data();
      const isFullPro = u.tier === 'pro' && (!u.proExpiresAt || u.proExpiresAt > Date.now());
      const unlockedTopics = Array.isArray(u.unlockedTopics) ? u.unlockedTopics : [];

      const safeTopics = (appData.topics || []).map(t => {
        const hasTopicAccess = isFullPro || unlockedTopics.includes(t.id);
        return {
          ...t,
          lessons: (t.lessons || []).map(l => {
            const isProLesson = (l.tier === 'pro' || l.isFree === false);
            if (!isProLesson || hasTopicAccess) return l;
            return {
              ...l,
              locked: true,
              videos: (l.videos || []).map(v => ({
                title: v.title,
                duration: v.duration || '',
                url: '',
                files: (v.files || []).map(f => ({ name: f.name, size: f.size, type: f.type, url: '' }))
              })),
              files: (l.files || []).map(f => ({ name: f.name, size: f.size, type: f.type, url: '' }))
            };
          })
        };
      });

      return res.status(200).json({
        ok: true,
        cloudMode: true,
        config: appData.config,
        vouchers: appData.vouchers,
        topics: safeTopics
      });
    }

    if (req.method === 'POST') {
      const adminAuth = requireAdmin(req);
      if (!adminAuth) return res.status(401).json({ ok: false, error: 'Yêu cầu quyền Admin.' });

      const { topics, config, vouchers } = req.body || {};
      const ref = db.collection('app_state').doc('main');
      const current = await getAppDoc(db);
      const updated = {
        config: config ? { ...current.config, ...config } : current.config,
        vouchers: Array.isArray(vouchers) ? vouchers : current.vouchers,
        topics: Array.isArray(topics) ? topics : current.topics,
        updatedAt: Date.now()
      };
      await ref.set(updated, { merge: true });
      return res.status(200).json({ ok: true, updatedAt: updated.updatedAt });
    }

    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message || 'Lỗi máy chủ' });
  }
};
