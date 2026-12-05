# EduPro Studio LMS — Bản Hoàn Chỉnh (Cloud Sync + Đăng nhập Thường/PRO)

## Điểm nâng cấp cốt lõi ở bản này
1. **Đã bỏ hoàn toàn máy tính CASIO giả lập** — giao diện sạch, nhẹ, hiện đại và dễ dùng.
2. **Đồng bộ Cloud thật qua mọi thiết bị (Firebase Firestore + Storage + Vercel API)**:
   - Admin lưu chủ đề/bài học/video/tài liệu ở `/admin` là học viên trên điện thoại, máy tính bảng, laptop khác thấy ngay lập tức.
   - Hỗ trợ upload video/tài liệu trực tiếp lên Firebase Storage hoặc dán link CDN (Bunny Stream, Cloudflare R2, Google Drive).
3. **Bắt buộc Đăng nhập / Đăng ký + Phân hạng Thường & PRO**:
   - Học viên vào `/` phải đăng nhập hoặc đăng ký tài khoản mới (mặc định **Hạng Thường**).
   - **Hạng Thường**: Xem các bài học thử miễn phí và tải tài liệu của bài miễn phí.
   - **Hạng PRO (Trả phí)**: Mở khóa 100% bài giảng và tài liệu — nâng cấp tự động qua VietQR + Webhook SePay, Admin duyệt tay, hoặc nhập mã kích hoạt PRO.

## 3 bước kích hoạt Cloud Sync thật trên Vercel
1. **Up toàn bộ thư mục `casio-lms-pro/` lên GitHub** → Vercel tự deploy lại.
2. **Firebase Console**:
   - Bật **Firestore Database** → vào tab **Rules** → dán nội dung `firestore.rules` → **Publish**.
   - Vào **Project Settings → Service Accounts → Generate new private key** để lấy `project_id`, `client_email`, `private_key`.
   - (Nếu muốn upload file video/tài liệu trực tiếp từ máy) Bật **Storage** và lấy tên bucket (VD: `ten-project.firebasestorage.app`).
3. **Vercel → Project Settings → Environment Variables**:
   - Điền 4 biến theo mẫu `.env.example`: `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`, `ADMIN_PASSWORD` (và `FIREBASE_STORAGE_BUCKET` nếu dùng upload trực tiếp).
   - Bấm **Redeploy** → vào `/admin` thấy thanh màu xanh **🟢 Đã kết nối Cloud Firebase** là xong.
