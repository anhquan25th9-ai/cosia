const { getDb } = require('./_firebase');

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method not allowed' });

  try {
    const { key, sessionId, topicId, lessonId } = req.body || {};
    if (!topicId || !lessonId) {
      return res.status(400).json({ ok: false, error: 'Thiếu topicId hoặc lessonId.' });
    }

    const db = getDb();
    const lessonSnap = await db.collection('courses').doc(String(lessonId)).get();
    if (!lessonSnap.exists) {
      return res.status(404).json({ ok: false, error: 'Không tìm thấy bài giảng trên server.' });
    }
    const lesson = lessonSnap.data();

    // Bai mien phi -> tra luon khong can Key
    if (lesson.isFree) {
      return res.status(200).json({
        ok: true,
        videos: lesson.videos || [],
        files: lesson.files || []
      });
    }

    // Bai VIP -> xac thuc Key & phien
    if (!key) return res.status(401).json({ ok: false, error: 'Bài giảng VIP yêu cầu Access Key.' });
    const keySnap = await db.collection('keys').doc(String(key).trim().toUpperCase()).get();
    if (!keySnap.exists) return res.status(403).json({ ok: false, error: 'Key không hợp lệ.' });

    const k = keySnap.data();
    if (k.status === 'locked') return res.status(403).json({ ok: false, error: 'Key đã bị khóa.' });
    if (k.expiresAt && Date.now() > k.expiresAt) return res.status(403).json({ ok: false, error: 'Key đã hết hạn.' });
    if (k.activeSessionId && sessionId && k.activeSessionId !== sessionId) {
      return res.status(409).json({ ok: false, kicked: true, error: 'Phiên đăng nhập đã hết hiệu lực.' });
    }
    if (k.scope === 'topics' && Array.isArray(k.topicIds) && !k.topicIds.includes(topicId)) {
      return res.status(403).json({ ok: false, error: 'Key của bạn chưa mở khóa chủ đề này.' });
    }

    return res.status(200).json({
      ok: true,
      videos: lesson.videos || [],
      files: lesson.files || []
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message || 'Lỗi máy chủ' });
  }
};
