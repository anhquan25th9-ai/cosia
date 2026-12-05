# CASIO Studio LMS — Bộ cài đặt Deploy lên Vercel

## Cấu trúc thư mục
```text
casio-studio-lms/
├── public/
│   └── index.html           # Giao diện đầy đủ: Phòng học, CASIO fx-580VN X (7 chế độ), VietQR, Admin Panel 6 tab
├── api/
│   ├── _firebase.js         # Kết nối Firebase Admin SDK
│   ├── verify-key.js        # Xác thực Key, giới hạn thiết bị & Single Active Session
│   ├── get-media.js         # Trả link video/tài liệu VIP sau khi kiểm tra Key trên server
│   └── sepay-webhook.js     # Tự động duyệt tiền SePay/Casso 24/7 + sinh Key + báo Telegram
├── scripts/
│   └── sync_video_folder.py # Script quét thư mục Video/ cục bộ ra file course_manifest.json
├── firestore.rules          # Quy tắc bảo mật chặn học viên F12 đọc/sửa bảng Key
├── vercel.json              # Cấu hình định tuyến Vercel
├── package.json
└── .env.example             # Mẫu biến môi trường cần điền trên Vercel
```

## 4 bước đẩy lên web chạy thật (Vercel + GitHub)

### Bước 1: Đẩy code lên GitHub
1. Giải nén file `casio-studio-lms-vercel.zip`.
2. Tạo một Repository mới trên GitHub và upload toàn bộ các thư mục/file bên trong `casio-studio-lms/`.

### Bước 2: Deploy lên Vercel
1. Vào [vercel.com](https://vercel.com) → **Add New Project** → chọn repo GitHub vừa tạo.
2. Ở mục **Environment Variables**, điền các biến theo mẫu trong file `.env.example` (nếu muốn dùng ngay chế độ Demo cục bộ thì có thể bỏ qua bước này rồi thêm sau).
3. Bấm **Deploy** để nhận tên miền `.vercel.app`.

### Bước 3: Bật bảo mật Firebase Firestore
1. Vào **Firebase Console → Firestore Database → Rules**, dán nội dung file `firestore.rules` rồi bấm **Publish**.
2. Vào **Project Settings → Service Accounts → Generate new private key** để lấy `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` điền vào Vercel.

### Bước 4: Nối Webhook tự duyệt tiền SePay & Telegram
1. Trên trang quản trị SePay, tạo Webhook trỏ về:
   `https://<ten-mien-cua-ban>.vercel.app/api/sepay-webhook`
2. Chọn xác thực **API Key** và điền đúng chuỗi `SEPAY_API_KEY` bạn đã đặt trên Vercel.
3. Mở web → vào **Admin Panel** (mật khẩu mặc định bản demo: `admin123`) → Tab **6. Hệ thống** → bật **Chế độ Backend Vercel (`/api`)** và điền thông tin ngân hàng VietQR.

## Quét nhanh thư mục Video trên Windows
Mở CMD tại thư mục chứa folder `Video` và chạy:
```bat
python scripts/sync_video_folder.py "Video" "https://cdn-cua-ban.b-cdn.net/video"
```
Sau đó vào **Admin Panel → Tab 2 (Upload Video)** để nhập file `course_manifest.json` hoặc chọn trực tiếp thư mục `Video` trên máy.
