const admin = require('firebase-admin');
const crypto = require('crypto');
const { isFirebaseConfigured, getFirebase, sendTelegram } = require('./_lib');

function isValidWebhookKey(authHeader, expectedKey) {
  const incoming = String(authHeader || '').trim().replace(/^(Apikey|Bearer)\s+/i, '');
  const a = Buffer.from(incoming);
  const b = Buffer.from(String(expectedKey));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method not allowed' });
  if (!isFirebaseConfigured()) return res.status(503).json({ ok: false, error: 'Chưa cấu hình Firebase.' });

  try {
    const expectedKey = process.env.SEPAY_API_KEY;
    const authHeader = req.headers['authorization'] || '';
    if (expectedKey && !isValidWebhookKey(authHeader, expectedKey)) {
      return res.status(401).json({ ok: false, error: 'Unauthorized webhook' });
    }

    const body = req.body || {};
    const transferAmount = Number(body.transferAmount || body.amount || 0);
    const content = String(body.content || body.description || '').toUpperCase();

    const match = content.match(/PRO[A-Z0-9]{5,10}/);
    if (!match) return res.status(200).json({ ok: true, ignored: true });

    const orderCode = match[0];
    const { db } = getFirebase();
    const orderRef = db.collection('orders').doc(orderCode);
    const now = Date.now();

    const txResult = await db.runTransaction(async (tx) => {
      const orderSnap = await tx.get(orderRef);
      if (!orderSnap.exists) return { state: 'ignored' };

      const order = orderSnap.data();
      if (order.status === 'paid') return { state: 'alreadyPaid' };

      if (transferAmount < Number(order.finalAmount || 0)) {
        return { state: 'underpaid', order };
      }

      const days = Number(order.days || 180);
      const targetTopicId = order.targetTopicId || 'ALL';
      const userRef = db.collection('users').doc(order.username);
      const userSnap = await tx.get(userRef);

      if (userSnap.exists) {
        const u = userSnap.data();
        if (targetTopicId === 'ALL') {
          const base = (u.proExpiresAt && u.proExpiresAt > now) ? u.proExpiresAt : now;
          tx.update(userRef, { tier: 'pro', proExpiresAt: base + days * 86400000 });
        } else {
          tx.update(userRef, {
            unlockedTopics: admin.firestore.FieldValue.arrayUnion(targetTopicId)
          });
        }
      }

      tx.update(orderRef, { status: 'paid', paidAt: now, paidAmount: transferAmount });
      return { state: 'paid', order, targetTopicId };
    });

    if (txResult.state === 'ignored') return res.status(200).json({ ok: true, ignored: true });
    if (txResult.state === 'alreadyPaid') return res.status(200).json({ ok: true, alreadyPaid: true });
    if (txResult.state === 'underpaid') {
      await sendTelegram(`⚠️ <b>CHUYỂN THIẾU TIỀN</b>\nMã đơn: <code>${orderCode}</code>\nNhận: ${transferAmount.toLocaleString('vi-VN')}đ / Cần: ${Number(txResult.order.finalAmount).toLocaleString('vi-VN')}đ`);
      return res.status(200).json({ ok: false, error: 'Thiếu tiền' });
    }

    await sendTelegram(
      `✅ <b>ĐÃ TỰ ĐỘNG MỞ KHÓA GÓI HỌC</b>\n` +
      `• Mã đơn: <code>${orderCode}</code>\n` +
      `• Tài khoản: <b>${txResult.order.username}</b>\n` +
      `• Gói: <b>${txResult.order.packageLabel || 'Full PRO'}</b>\n` +
      `• Số tiền: <b>${transferAmount.toLocaleString('vi-VN')}đ</b>`
    );

    return res.status(200).json({ ok: true, orderCode, upgradedUser: txResult.order.username, targetTopicId: txResult.targetTopicId });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
};
