const {
  isFirebaseConfigured, getFirebase, getBearerToken, verifyActiveUser, requireAdmin, setCors, getAppDoc, sendTelegram
} = require('./_lib');

function isValidDataImage(img) {
  if (!img) return true;
  if (typeof img !== 'string') return false;
  if (!img.startsWith('data:image/')) return false;
  // Cap compressed base64 image at ~220KB to protect Firestore 1MB doc limit
  return img.length <= 230000;
}

module.exports = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (!isFirebaseConfigured()) {
    return res.status(503).json({ ok: false, error: 'Chưa cấu hình Firebase.' });
  }

  const { db } = getFirebase();
  const action = String(req.query.action || (req.body && req.body.action) || '').toLowerCase();

  try {
    // ================= GET QUESTIONS =================
    if (req.method === 'GET') {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      const adminAuth = requireAdmin(req);

      const snap = await db.collection('qa_questions')
        .orderBy('createdAt', 'desc')
        .limit(200)
        .get()
        .catch(() => db.collection('qa_questions').get());

      const allItems = snap.docs.map(d => ({ id: d.id, ...d.data() }))
        .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.createdAt || 0) - (a.createdAt || 0));

      if (adminAuth) {
        return res.status(200).json({ ok: true, items: allItems });
      }

      // Guest cannot view paid Q&A
      if (!getBearerToken(req)) {
        return res.status(200).json({ ok: true, items: [], unreadReplies: 0, canAsk: false, canViewTopic: false });
      }

      const check = await verifyActiveUser(req, db);
      if (check.error) {
        return res.status(check.status).json({ ok: false, kicked: Boolean(check.kicked), error: check.error });
      }

      const u = check.user;
      const isFullPro = u.tier === 'pro' && (!u.proExpiresAt || u.proExpiresAt > Date.now());
      const unlockedTopics = Array.isArray(u.unlockedTopics) ? u.unlockedTopics : [];
      const reqTopicId = String(req.query.topicId || '').trim();

      // Unread replies for this user across all topics
      const unreadItems = allItems.filter(q =>
        q.username === u.username && q.status === 'answered' && q.userReadReply === false
      ).map(q => ({
        id: q.id,
        assignedTopicId: q.assignedTopicId || q.topicId || '',
        lessonId: q.lessonId || '',
        lessonTitle: q.lessonTitle || '',
        questionText: q.questionText || '',
        replyText: q.replyText || '',
        repliedAt: q.repliedAt || q.createdAt
      }));

      // Filter strictly by permission:
      // - Full PRO sees all answered Q&A (filtered by topicId if provided) + own pending questions
      // - Single-topic buyer ONLY sees answered Q&A whose assignedTopicId is in their unlockedTopics
      // - Free user sees nothing in paid Q&A (except own legacy questions if any)
      const visible = allItems.filter(q => {
        const assigned = q.assignedTopicId || '';
        const isMine = q.username === u.username;
        if (reqTopicId) {
          if (q.status === 'answered') {
            if (assigned !== reqTopicId) return false;
          } else {
            if (!isMine || (q.topicId !== reqTopicId && assigned !== reqTopicId)) return false;
          }
        }
        if (isFullPro) {
          return q.status === 'answered' || isMine;
        }
        if (q.status === 'answered' && assigned && unlockedTopics.includes(assigned)) {
          return true;
        }
        return isMine;
      });

      const canViewTopic = isFullPro || (Boolean(reqTopicId) && unlockedTopics.includes(reqTopicId));
      return res.status(200).json({
        ok: true,
        items: visible,
        unreadReplies: unreadItems.length,
        unreadItems,
        canAsk: isFullPro,
        canViewTopic
      });
    }

    // ================= STUDENT: ASK QUESTION (FULL PRO ONLY) =================
    if (req.method === 'POST' && action === 'ask') {
      const check = await verifyActiveUser(req, db);
      if (check.error) {
        return res.status(check.status).json({ ok: false, kicked: Boolean(check.kicked), error: check.error });
      }
      const u = check.user;
      const isFullPro = u.tier === 'pro' && (!u.proExpiresAt || u.proExpiresAt > Date.now());
      if (!isFullPro) {
        return res.status(403).json({ ok: false, error: 'Chỉ học viên Full PRO mới có đặc quyền đặt câu hỏi cho Admin.' });
      }

      const now = Date.now();
      if (u.lastQaAt && now - Number(u.lastQaAt) < 25000) {
        return res.status(429).json({ ok: false, error: 'Vui lòng chờ 25 giây trước khi gửi câu hỏi tiếp theo.' });
      }

      const { topicId, topicTitle, lessonId, lessonTitle, questionText, questionImage } = req.body || {};
      const cleanText = String(questionText || '').trim().slice(0, 600);
      if (!cleanText) {
        return res.status(400).json({ ok: false, error: 'Vui lòng nhập nội dung câu hỏi.' });
      }
      if (!isValidDataImage(questionImage)) {
        return res.status(400).json({ ok: false, error: 'Ảnh đính kèm không hợp lệ hoặc vượt quá dung lượng cho phép.' });
      }

      const qId = 'qa_' + now + '_' + Math.random().toString(36).slice(2, 6);
      const doc = {
        id: qId,
        username: u.username,
        fullName: u.fullName || u.username,
        topicId: String(topicId || ''),
        topicTitle: String(topicTitle || ''),
        assignedTopicId: String(topicId || ''),
        lessonId: String(lessonId || ''),
        lessonTitle: String(lessonTitle || ''),
        questionText: cleanText,
        questionImage: questionImage || '',
        status: 'pending',
        replyText: '',
        replyImage: '',
        repliedAt: null,
        pinned: false,
        userReadReply: true,
        createdAt: now
      };

      await Promise.all([
        db.collection('qa_questions').doc(qId).set(doc),
        check.ref.update({ lastQaAt: now })
      ]);

      await sendTelegram(
        `❓ <b>CÂU HỎI MỚI TỪ HỌC VIÊN PRO</b>\n` +
        `• Học viên: <b>${doc.fullName}</b> (<code>${doc.username}</code>)\n` +
        `• Bài: <b>${doc.lessonTitle || doc.topicTitle || 'Chung'}</b>\n` +
        `• Nội dung: ${doc.questionText}` +
        (doc.questionImage ? `\n• 📷 Có đính kèm ảnh chụp` : '')
      );

      return res.status(200).json({ ok: true, item: doc });
    }

    // ================= STUDENT: MARK REPLIES READ =================
    if (req.method === 'POST' && action === 'mark-read') {
      const check = await verifyActiveUser(req, db);
      if (check.error) {
        return res.status(check.status).json({ ok: false, error: check.error });
      }
      const { ids } = req.body || {};
      const snap = await db.collection('qa_questions')
        .where('username', '==', check.auth.username)
        .get();
      const batch = db.batch();
      let changed = 0;
      snap.forEach(d => {
        const q = d.data();
        if (q.userReadReply === false && (!Array.isArray(ids) || ids.includes(d.id))) {
          batch.update(d.ref, { userReadReply: true });
          changed++;
        }
      });
      if (changed > 0) await batch.commit();
      return res.status(200).json({ ok: true, marked: changed });
    }

    // ================= ADMIN ACTIONS =================
    const adminAuth = requireAdmin(req);
    if (!adminAuth) {
      return res.status(401).json({ ok: false, error: 'Yêu cầu quyền Admin.' });
    }

    if (req.method === 'POST' && action === 'reply') {
      const { id, replyText, replyImage, assignedTopicId } = req.body || {};
      if (!id) return res.status(400).json({ ok: false, error: 'Thiếu ID câu hỏi.' });
      const cleanReply = String(replyText || '').trim().slice(0, 2000);
      if (!cleanReply && !replyImage) {
        return res.status(400).json({ ok: false, error: 'Vui lòng nhập nội dung trả lời hoặc chọn ảnh.' });
      }
      if (!isValidDataImage(replyImage)) {
        return res.status(400).json({ ok: false, error: 'Ảnh trả lời không hợp lệ hoặc quá lớn.' });
      }

      const appData = await getAppDoc(db);
      const topicObj = (appData.topics || []).find(t => t.id === assignedTopicId);
      const ref = db.collection('qa_questions').doc(String(id));
      const snap = await ref.get();
      if (!snap.exists) return res.status(404).json({ ok: false, error: 'Không tìm thấy câu hỏi.' });

      await ref.update({
        status: 'answered',
        replyText: cleanReply,
        replyImage: replyImage || '',
        assignedTopicId: String(assignedTopicId || snap.data().topicId || ''),
        assignedTopicTitle: topicObj ? topicObj.title : (snap.data().topicTitle || ''),
        repliedAt: Date.now(),
        userReadReply: false
      });

      return res.status(200).json({ ok: true });
    }

    if (req.method === 'POST' && action === 'toggle-pin') {
      const { id } = req.body || {};
      const ref = db.collection('qa_questions').doc(String(id));
      const snap = await ref.get();
      if (!snap.exists) return res.status(404).json({ ok: false, error: 'Không tìm thấy câu hỏi.' });
      await ref.update({ pinned: !Boolean(snap.data().pinned) });
      return res.status(200).json({ ok: true });
    }

    if (req.method === 'POST' && action === 'delete') {
      const { id } = req.body || {};
      await db.collection('qa_questions').doc(String(id)).delete();
      return res.status(200).json({ ok: true });
    }

    return res.status(400).json({ ok: false, error: 'Action không hợp lệ.' });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message || 'Lỗi máy chủ' });
  }
};
