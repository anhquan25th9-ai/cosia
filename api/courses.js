const {
  isFirebaseConfigured, getFirebase, getBearerToken, verifyActiveUser, requireAdmin, setCors, normalizeTopics, getAppDoc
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
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      const appData = await getAppDoc(db);
      const adminAuth = requireAdmin(req);
      if (adminAuth) {
        return res.status(200).json({ ok: true, cloudMode: true, ...appData });
      }

      let isFullPro = false;
      let unlockedTopics = [];
      const hasToken = Boolean(getBearerToken(req));
      if (hasToken) {
        const check = await verifyActiveUser(req, db);
        if (check.error) {
          return res.status(check.status).json({ ok: false, kicked: Boolean(check.kicked), error: check.error });
        }
        const u = check.user;
        isFullPro = u.tier === 'pro' && (!u.proExpiresAt || u.proExpiresAt > Date.now());
        unlockedTopics = Array.isArray(u.unlockedTopics) ? u.unlockedTopics : [];
      }

      const toArr = (x) => (Array.isArray(x) ? x : (x ? [x] : []));
      const safeTopics = toArr(appData.topics).map(t => {
        const hasTopicAccess = isFullPro || unlockedTopics.includes(t.id);
        return {
          ...t,
          lessons: toArr(t.lessons).map(l => {
            const isProLesson = (l.tier === 'pro' || l.isFree === false);
            const normVideos = toArr(l.videos).map(v => ({ ...v, files: toArr(v.files) }));
            const normFiles = toArr(l.files);
            if (!isProLesson || hasTopicAccess) {
              return { ...l, videos: normVideos, files: normFiles };
            }
            return {
              ...l,
              locked: true,
              videos: normVideos.map(v => {
                if (v.tier === 'free') return { ...v, locked: false };
                return {
                  title: v.title,
                  duration: v.duration || '',
                  tier: v.tier || 'pro',
                  locked: true,
                  url: '',
                  files: v.files.map(f => ({ name: f.name, size: f.size, type: f.type, url: '' }))
                };
              }),
              files: normFiles.map(f => ({ name: f.name, size: f.size, type: f.type, url: '' }))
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
        topics: Array.isArray(topics) ? normalizeTopics(topics) : current.topics,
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
