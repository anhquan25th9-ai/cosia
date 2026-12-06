const {
  isFirebaseConfigured, getFirebase, requireUser, setCors, getAppDoc, sendTelegram
} = require('./_lib');

module.exports = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (!isFirebaseConfigured()) {
    return res.status(503).json({ ok: false, cloudMode: false, error: 'Chưa cấu hình Firebase.' });
  }

  const { db } = getFirebase();
  const userAuth = requireUser(req);
  if (!userAuth) return res.status(401).json({ ok: false, error: 'Vui lòng đăng nhập.' });

  try {
    if (req.method === 'POST') {
      const { voucherCode, targetTopicId } = req.body || {};
      const appData = await getAppDoc(db);
      const userSnap = await db.collection('users').doc(userAuth.username).get();
      const userDoc = userSnap.data();

      const target = String(targetTopicId || 'ALL').trim();
      let basePrice = Number(appData.config.proPrice || 75000);
      let packageLabel = 'Full PRO Toàn Khóa';
      let creditDeducted = 0;

      if (target !== 'ALL') {
        const topic = (appData.topics || []).find(t => t.id === target);
        if (!topic || Number(topic.price || 0) <= 0) {
          return res.status(400).json({ ok: false, error: 'Chuyên đề này không hỗ trợ mua lẻ.' });
        }
        basePrice = Number(topic.price);
        packageLabel = topic.title;
      } else {
        // Bù trừ tiền các chuyên đề lẻ đã thanh toán, giới hạn trần tối đa 50% giá Full PRO
        let rawPaidTopics = 0;
        const ordersSnap = await db.collection('orders').where('username', '==', userAuth.username).get();
        ordersSnap.forEach(d => {
          const o = d.data();
          if (o.status === 'paid' && o.targetTopicId && o.targetTopicId !== 'ALL') {
            rawPaidTopics += Number(o.paidAmount || o.finalAmount || 0);
          }
        });
        const maxCreditCap = Math.floor(basePrice * 0.5);
        creditDeducted = Math.min(rawPaidTopics, maxCreditCap);
      }

      let finalAmount = Math.max(0, basePrice - creditDeducted);
      let appliedVoucher = null;
      if (voucherCode) {
        const cleanCode = String(voucherCode).trim().toUpperCase();
        if (cleanCode) {
          const found = (appData.vouchers || []).find(v => v.code === cleanCode);
          if (!found) {
            return res.status(400).json({ ok: false, error: 'Mã giảm giá không hợp lệ.' });
          }
          const scope = found.scope || 'ANY';
          if (scope !== 'ANY' && scope !== target) {
            const targetName = scope === 'ALL'
              ? 'Gói Full PRO toàn khóa'
              : ((appData.topics || []).find(t => t.id === scope)?.title || 'chuyên đề chỉ định');
            return res.status(400).json({ ok: false, error: `Mã ${found.code} chỉ áp dụng cho: ${targetName}.` });
          }
          appliedVoucher = found.code;
          if (found.type === 'percent') finalAmount = Math.max(0, Math.round(finalAmount * (100 - found.value) / 100));
          else finalAmount = Math.max(0, finalAmount - Number(found.value));
        }
      }

      const orderCode = 'PRO' + Math.random().toString(36).slice(2, 8).toUpperCase();
      const orderDoc = {
        orderCode,
        username: userAuth.username,
        fullName: userDoc.fullName || userAuth.username,
        contact: userDoc.contact || '',
        targetTopicId: target,
        packageLabel,
        creditDeducted,
        voucherCode: appliedVoucher,
        finalAmount,
        days: Number(appData.config.proDays || 180),
        status: 'pending',
        createdAt: Date.now()
      };
      await db.collection('orders').doc(orderCode).set(orderDoc);

      await sendTelegram(
        `🛒 <b>ĐƠN ĐĂNG KÝ MỚI</b>\n` +
        `• Mã đơn: <code>${orderCode}</code>\n` +
        `• Tài khoản: <b>${orderDoc.username}</b> (${orderDoc.fullName})\n` +
        `• Gói: <b>${packageLabel}</b>\n` +
        (creditDeducted > 0 ? `• Đã bù trừ chuyên đề lẻ (tối đa 50%): <b>-${creditDeducted.toLocaleString('vi-VN')}đ</b>\n` : '') +
        (appliedVoucher ? `• Voucher: <code>${appliedVoucher}</code>\n` : '') +
        `• Thanh toán: <b>${finalAmount.toLocaleString('vi-VN')}đ</b>`
      );

      const bankId = appData.config.bankId || 'MB';
      const bankAcc = appData.config.bankAcc || '';
      const bankName = appData.config.bankName || '';
      const qrUrl = `https://img.vietqr.io/image/${bankId}-${bankAcc}-compact2.png?amount=${finalAmount}&addInfo=${encodeURIComponent(orderCode)}&accountName=${encodeURIComponent(bankName)}`;

      return res.status(200).json({
        ok: true,
        order: orderDoc,
        qrUrl,
        bankInfo: { bankId, bankAcc, bankName }
      });
    }

    if (req.method === 'GET') {
      const code = String(req.query.code || '').trim().toUpperCase();
      if (!code) return res.status(400).json({ ok: false, error: 'Thiếu mã đơn.' });
      const snap = await db.collection('orders').doc(code).get();
      if (!snap.exists) return res.status(404).json({ ok: false, error: 'Không tìm thấy đơn hàng.' });
      const order = snap.data();
      if (order.username !== userAuth.username) return res.status(403).json({ ok: false, error: 'Không có quyền xem đơn này.' });
      return res.status(200).json({ ok: true, order });
    }

    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
};
