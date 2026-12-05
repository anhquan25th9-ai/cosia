const { getDb } = require('./_firebase');

function generateKeyCode(prefix = 'CASIO') {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const part = (n) => Array.from({ length: n }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
  return `${prefix}-${part(4)}-${part(4)}`;
}

async function sendTelegram(text) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) return;
  try {
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML' })
    });
  } catch (_) {}
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method not allowed' });

  try {
    // Xac thuc API Key tu SePay (Header: Authorization: Apikey <SEPAY_API_KEY>)
    const expectedKey = process.env.SEPAY_API_KEY;
    const authHeader = req.headers['authorization'] || '';
    if (expectedKey && !authHeader.includes(expectedKey)) {
      return res.status(401).json({ ok: false, error: 'Unauthorized webhook' });
    }

    const body = req.body || {};
    const transferAmount = Number(body.transferAmount || body.amount || 0);
    const content = String(body.content || body.description || '').toUpperCase();

    // Tim ma don hang dang CSXXXXXX trong noi dung chuyen khoan
    const match = content.match(/CS[A-Z0-9]{5,10}/);
    if (!match) {
      return res.status(200).json({ ok: true, ignored: true, reason: 'Không thấy mã đơn CS...' });
    }
    const orderCode = match[0];

    const db = getDb();
    const orderRef = db.collection('orders').doc(orderCode);
    const orderSnap = await orderRef.get();
    if (!orderSnap.exists) {
      return res.status(200).json({ ok: true, ignored: true, reason: 'Đơn hàng không tồn tại' });
    }

    const order = orderSnap.data();
    if (order.status === 'paid') {
      return res.status(200).json({ ok: true, alreadyPaid: true, key: order.issuedKey });
    }
    if (transferAmount < Number(order.finalAmount || 0)) {
      await sendTelegram(`⚠️ <b>CHUYỂN THIẾU TIỀN</b>\nMã đơn: <code>${orderCode}</code>\nNhận: ${transferAmount.toLocaleString('vi-VN')}đ / Cần: ${Number(order.finalAmount).toLocaleString('vi-VN')}đ`);
      return res.status(200).json({ ok: false, error: 'Số tiền chuyển khoản chưa đủ' });
    }

    // Tu dong tao Key moi
    const newKey = generateKeyCode('CASIO');
    const days = Number(order.days || 180);
    const now = Date.now();
    const expiresAt = now + days * 24 * 60 * 60 * 1000;

    await db.collection('keys').doc(newKey).set({
      code: newKey,
      owner: order.buyerName || 'Học viên VIP',
      contact: order.buyerContact || '',
      scope: order.scope || 'all',
      topicIds: order.topicIds || [],
      maxDevices: 1,
      devices: [],
      status: 'active',
      createdAt: now,
      expiresAt,
      orderCode
    });

    await orderRef.update({
      status: 'paid',
      paidAt: now,
      paidAmount: transferAmount,
      issuedKey: newKey
    });

    await sendTelegram(
      `✅ <b>ĐƠN HÀNG MỚI ĐÃ THANH TOÁN</b>\n` +
      `• Mã đơn: <code>${orderCode}</code>\n` +
      `• Học viên: ${order.buyerName || 'Khách'}\n` +
      `• Số tiền: <b>${transferAmount.toLocaleString('vi-VN')}đ</b>\n` +
      `• Key tự cấp: <code>${newKey}</code> (${days} ngày)`
    );

    return res.status(200).json({ ok: true, orderCode, issuedKey: newKey });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
};
