const admin = require('firebase-admin');
const crypto = require('crypto');

const AUTH_SECRET = process.env.AUTH_SECRET || 'lms_default_secret_change_me_2026';

function isFirebaseConfigured() {
  return Boolean(
    process.env.FIREBASE_PROJECT_ID &&
    process.env.FIREBASE_CLIENT_EMAIL &&
    process.env.FIREBASE_PRIVATE_KEY
  );
}

function getFirebase() {
  if (!isFirebaseConfigured()) return { db: null, bucket: null };
  if (!admin.apps.length) {
    const privateKey = (process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n');
    const cfg = {
      credential: admin.credential.cert({
        projectId: process.env.FIREBASE_PROJECT_ID,
        clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
        privateKey
      })
    };
    if (process.env.FIREBASE_STORAGE_BUCKET) {
      cfg.storageBucket = process.env.FIREBASE_STORAGE_BUCKET;
    }
    admin.initializeApp(cfg);
  }
  const db = admin.firestore();
  const bucket = process.env.FIREBASE_STORAGE_BUCKET ? admin.storage().bucket() : null;
  return { db, bucket };
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, key] = stored.split(':');
  const hashBuf = crypto.scryptSync(String(password), salt, 64);
  const keyBuf = Buffer.from(key, 'hex');
  if (hashBuf.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(hashBuf, keyBuf);
}

function signToken(payload, ttlMs = 7 * 24 * 60 * 60 * 1000) {
  const now = Date.now();
  const data = Buffer.from(JSON.stringify({ ...payload, iat: now, exp: now + ttlMs })).toString('base64url');
  const sig = crypto.createHmac('sha256', AUTH_SECRET).update(data).digest('base64url');
  return `${data}.${sig}`;
}

function verifyToken(token) {
  if (!token || !token.includes('.')) return null;
  const [data, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', AUTH_SECRET).update(data).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
    if (parsed.exp && Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function getBearerToken(req) {
  const h = req.headers['authorization'] || '';
  if (h.startsWith('Bearer ')) return h.slice(7).trim();
  return '';
}

function requireAdmin(req) {
  const payload = verifyToken(getBearerToken(req));
  return payload && payload.role === 'admin' ? payload : null;
}

function requireUser(req) {
  const payload = verifyToken(getBearerToken(req));
  return payload && payload.role === 'user' ? payload : null;
}

async function verifyActiveUser(req, db) {
  const auth = requireUser(req);
  if (!auth) return { error: 'Vui lòng đăng nhập.', status: 401 };
  const ref = db.collection('users').doc(auth.username);
  const snap = await ref.get();
  if (!snap.exists) return { error: 'Tài khoản không tồn tại.', status: 401 };
  const user = snap.data();
  if (user.status === 'locked') {
    return { error: 'Tài khoản đã bị khóa.', status: 403, kicked: true };
  }
  if (user.activeSessionId && user.activeSessionId !== auth.sessionId) {
    return { error: 'Tài khoản vừa đăng nhập ở thiết bị khác.', status: 409, kicked: true };
  }
  return { auth, user, ref };
}

function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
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

function defaultState() {
  return {
    config: {
      siteName: 'EduPro Studio',
      proPrice: 399000,
      proDays: 180,
      bankId: 'MB',
      bankAcc: '0987654321',
      bankName: 'EDUPRO STUDIO',
      zalo: 'https://zalo.me/',
      fb: 'https://m.me/',
      welcomeTitle: 'Chào mừng bạn đến với hệ thống học trực tuyến',
      welcomeBody: 'Tài khoản hạng Thường được xem miễn phí các bài học thử. Nâng cấp lên hạng PRO để mở khóa toàn bộ bài giảng và tài liệu tải về.',
      welcomeCode: 'PRO50'
    },
    vouchers: [
      { code: 'PRO50', type: 'percent', value: 50 },
      { code: 'GIAM50K', type: 'fixed', value: 50000 }
    ],
    topics: [
      {
        id: 't1',
        title: 'Chủ đề 1: Kiến thức nền tảng & Phương pháp giải nhanh',
        lessons: [
          {
            id: 't1_l1',
            title: 'Bài 1: Tổng quan lộ trình & Bài giảng học thử',
            tier: 'free',
            videos: [
              {
                title: 'Phần 1: Lý thuyết trọng tâm',
                url: '',
                duration: '08:40',
                files: [
                  { name: 'Tai_Lieu_Phan_1.pdf', size: '1.1 MB', type: 'PDF', url: '' }
                ]
              },
              {
                title: 'Phần 2: Bài tập vận dụng',
                url: '',
                duration: '12:15',
                files: [
                  { name: 'Bai_Tap_Phan_2.pdf', size: '950 KB', type: 'PDF', url: '' }
                ]
              }
            ],
            files: [
              { name: 'De_Cuong_Tong_Hop_Bai_1.docx', size: '420 KB', type: 'DOCX', url: '' }
            ],
            note: 'Học viên hạng Thường có thể xem trọn vẹn bài học thử này và tải đầy đủ tài liệu đi kèm.',
            timestamps: [
              { time: 15, label: '00:15 - Mở đầu' },
              { time: 180, label: '03:00 - Ví dụ minh họa' }
            ]
          },
          {
            id: 't1_l2',
            title: 'Bài 2: Kỹ thuật xử lý bài toán nâng cao (Hạng PRO)',
            tier: 'pro',
            videos: [
              {
                title: 'Bài giảng chuyên sâu',
                url: '',
                duration: '16:20',
                files: [
                  { name: 'Chuyen_De_Nang_Cao_PRO.pdf', size: '2.4 MB', type: 'PDF', url: '' }
                ]
              }
            ],
            files: [],
            note: 'Bài giảng này dành riêng cho tài khoản hạng PRO.',
            timestamps: []
          }
        ]
      }
    ]
  };
}

function toArr(x) {
  return Array.isArray(x) ? x : (x ? [x] : []);
}

function normalizeTopics(rawTopics) {
  return toArr(rawTopics).map(t => ({
    ...t,
    lessons: toArr(t.lessons).map(l => {
      const vids = toArr(l.videos).map(v => ({
        ...v,
        files: toArr(v.files)
      }));
      const lessonTier = (l.tier === 'free' || (l.tier === undefined && l.isFree === true)) ? 'free' : 'pro';
      if (vids.length === 1) {
        vids[0].tier = lessonTier;
      }
      const cleanLesson = {
        ...l,
        tier: lessonTier,
        videos: vids,
        files: toArr(l.files),
        timestamps: toArr(l.timestamps)
      };
      delete cleanLesson.isFree;
      return cleanLesson;
    })
  }));
}

async function getAppDoc(db) {
  const ref = db.collection('app_state').doc('main');
  const snap = await ref.get();
  if (!snap.exists) {
    const seed = defaultState();
    await ref.set(seed);
    return seed;
  }
  const data = snap.data() || {};
  const seed = defaultState();
  return {
    config: { ...seed.config, ...(data.config || {}) },
    vouchers: Array.isArray(data.vouchers) ? data.vouchers : seed.vouchers,
    topics: data.topics ? normalizeTopics(data.topics) : seed.topics
  };
}

module.exports = {
  isFirebaseConfigured,
  getFirebase,
  hashPassword,
  verifyPassword,
  signToken,
  verifyToken,
  getBearerToken,
  requireAdmin,
  requireUser,
  verifyActiveUser,
  setCors,
  sendTelegram,
  defaultState,
  normalizeTopics,
  getAppDoc
};
