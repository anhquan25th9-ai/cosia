const admin = require('firebase-admin');
const { isFirebaseConfigured, getFirebase, sendTelegram } = require('./_lib');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method not allowed' });
  if (!isFirebaseConfigured()) return res.status(503).json({ ok: false, error: 'Chưa cấu hình Firebase.' });

  try {
    const expectedKey = process.env.SEPAY_API_KEY;
    const authHeader = req.headers['authorization'] || '';
    if (expectedKey && !authHeader.includes(expectedKey)) {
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
    const orderSnap = await orderRef.get();
    if (!orderSnap.exists) return res.status(200).json({ ok: true, ignored: true });

    const order = orderSnap.data();
    if (order.status === 'paid') return res.status(200).json({ ok: true, alreadyPaid: true });

    if (transferAmount < Number(order.finalAmount || 0)) {
      await sendTelegram(`⚠️ <b>CHUYỂN THIẾU TIỀN</b>\nMã đơn: <code>${orderCode}</code>\nNhận: ${transferAmount.toLocaleString('vi-VN')}đ / Cần: ${Number(order.finalAmount).toLocaleString('vi-VN')}đ`);
      return res.status(200).json({ ok: false, error: 'Thiếu tiền' });
    }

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

    await orderRef.update({ status: 'paid', paidAt: now, paidAmount: transferAmount });

    await sendTelegram(
      `✅ <b>ĐÃ TỰ ĐỘNG MỞ KHÓA GÓI HỌC</b>\n` +
      `• Mã đơn: <code>${orderCode}</code>\n` +
      `• Tài khoản: <b>${order.username}</b>\n` +
      `• Gói: <b>${order.packageLabel || 'Full PRO'}</b>\n` +
      `• Số tiền: <b>${transferAmount.toLocaleString('vi-VN')}đ</b>`
    );

    return res.status(200).json({ ok: true, orderCode, upgradedUser: order.username, targetTopicId });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
};
