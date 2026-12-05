# CASIO Studio LMS — Bộ cài đặt hoàn chỉnh (Vercel + Firebase + SePay)

## Cấu trúc thư mục (Đủ 12 file)
```text
casio-studio-lms/
├── public/
│   ├── index.html           # Trang Học viên (User): Phòng học, Tài liệu tải xuống, CASIO fx-580VN X (7 chế độ), VietQR
│   └── admin.html           # Trang Quản trị riêng (/admin): Dashboard 6 tab (Key, Upload Video, Bài giảng, Voucher, Đơn hàng, Hệ thống)
├── api/
│   ├── _firebase.js         # Kết nối Firebase Admin SDK
│   ├── verify-key.js        # Xác thực Key, giới hạn thiết bị & Single Active Session
│   ├── get-media.js         # Trả link video/tài liệu VIP sau khi kiểm tra Key trên server
│   └── sepay-webhook.js     # Tự động duyệt tiền SePay/Casso 24/7 + sinh Key + báo Telegram
├── scripts/
│   └── sync_video_folder.py # Script quét thư mục Video/ cục bộ ra file course_manifest.json
├── firestore.rules          # Quy tắc bảo mật dán vào Firebase Console (chặn F12 đọc bảng Key)
├── vercel.json              # Định tuyến: / -> index.html, /admin -> admin.html, /api/* -> api/*
├── package.json             # Khai báo thư viện firebase-admin cho Vercel
├── .env.example             # Mẫu biến môi trường điền vào Vercel Environment Variables
└── README.md                # Hướng dẫn này
```

## Đường dẫn sau khi Deploy lên Vercel
- **Trang Học viên:** `https://<ten-mien-cua-ban>.vercel.app/`
- **Trang Quản trị (Admin):** `https://<ten-mien-cua-ban>.vercel.app/admin` (Mật khẩu mặc định bản demo: `admin123`)
- **Webhook SePay:** `https://<ten-mien-cua-ban>.vercel.app/api/sepay-webhook`

## Các bước hoàn thiện chạy thật
1. **Up toàn bộ 12 file** trong `casio-studio-lms/` lên repo GitHub → Vercel tự deploy lại.
2. **Dán `firestore.rules`** vào **Firebase Console → Firestore Database → Rules → Publish**.
3. **Điền biến môi trường** theo mẫu `.env.example` vào **Vercel → Project Settings → Environment Variables** rồi **Redeploy**.
4. **Cấu hình Webhook SePay** trỏ về `/api/sepay-webhook` với Header `Authorization: Apikey <SEPAY_API_KEY>`.
