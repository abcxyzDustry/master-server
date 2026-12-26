# Iron Empire (Đế Chế Thiết Giáp) — Master Server (`master-server`)

Máy chủ trung gian (Master / Directory Server) viết bằng **Node.js (Express)** và **MongoDB** (Official Driver), dùng để quản lý danh sách các máy chủ game (`server-java`) đang hoạt động cho cả bản Web (`web`) và Mobile (`mobile-rn`).

- Lưu trữ danh sách máy chủ trong MongoDB (collection `servers`) với **Unique Index** trên `serverId` và **TTL Index** trên `lastSeen` (mặc định **45 giây**), kết hợp lọc truy vấn thời gian thực để máy chủ mất kết nối tự động biến mất ngay lập tức.
- Hỗ trợ đầy đủ **CORS** (`Access-Control-Allow-Origin: *`, `GET, POST, DELETE, OPTIONS`, `Content-Type, Authorization`, `Access-Control-Allow-Private-Network: true`).

---

## 1. Cấu hình biến môi trường

Sao chép `.env.example` thành `.env` khi chạy local:

```bash
cd master-server
cp .env.example .env
```

Các biến môi trường hỗ trợ:

| Biến | Mặc định | Mô tả |
| :--- | :--- | :--- |
| `PORT` | `8090` | Cổng HTTP lắng nghe (hỗ trợ cả `--port 8090` hoặc `SERVER_PORT`). |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/iron_empire` | Chuỗi kết nối MongoDB (Local hoặc MongoDB Atlas `mongodb+srv://...`). |
| `MONGODB_DB` | *(từ URI hoặc `iron_empire`)* | Tên database MongoDB (tùy chọn). |
| `SERVER_TTL_SECONDS` | `45` | Thời gian hết hạn (giây) nếu game server ngừng gửi heartbeat. |

---

## 2. Chạy Local

Yêu cầu **Node.js >= 18** và một instance **MongoDB** đang chạy (local hoặc MongoDB Atlas):

```bash
cd master-server
npm install
npm start
# Hoặc:
PORT=8090 MONGODB_URI="mongodb://127.0.0.1:27017/iron_empire" node index.js
```

Kiểm tra nhanh:

```bash
curl http://localhost:8090/api/health
curl http://localhost:8090/api/servers
```

---

## 3. Triển khai lên Cloud (Render / Railway / Fly.io)

### Chuẩn bị MongoDB (MongoDB Atlas miễn phí)
1. Tạo cluster miễn phí tại [MongoDB Atlas](https://www.mongodb.com/atlas).
2. Tạo Database User và cho phép IP truy cập (`0.0.0.0/0` để cloud platform kết nối).
3. Lấy Connection String dạng:
   `mongodb+srv://<user>:<password>@<cluster>.mongodb.net/iron_empire?retryWrites=true&w=majority`

### Deploy trên **Render**
1. Tạo **New Web Service**, kết nối repo và đặt **Root Directory** = `master-server`.
2. **Build Command**: `npm install`
3. **Start Command**: `npm start`
4. Thêm Environment Variables:
   - `MONGODB_URI` = chuỗi kết nối MongoDB Atlas của bạn
   - `SERVER_TTL_SECONDS` = `45`
   - *(Render tự cấp `PORT`)*
5. Health Check Path: `/api/health`.

### Deploy trên **Railway**
1. Tạo dự án mới từ repo, chọn thư mục gốc `master-server` (hoặc thêm service MongoDB sẵn của Railway).
2. Đặt biến môi trường `MONGODB_URI` (nếu dùng plugin MongoDB của Railway, trỏ `MONGODB_URI=${{MongoDB.MONGO_URL}}`).
3. Railway tự chạy `npm install` và `npm start`, cấp sẵn tên miền HTTPS.

### Deploy trên **Fly.io**
1. Cài `flyctl`, chạy trong thư mục `master-server`:
   ```bash
   fly launch --no-deploy
   fly secrets set MONGODB_URI="mongodb+srv://<user>:<password>@<cluster>.mongodb.net/iron_empire?retryWrites=true&w=majority"
   fly deploy
   ```
2. Đảm bảo `internal_port = 8090` (hoặc khớp với `PORT`) trong `fly.toml`.

> Sau khi deploy xong, bạn sẽ có URL HTTPS cố định (VD: `https://iron-empire-master.onrender.com`). Dùng URL này làm Master URL trong game Web/Mobile (tránh lỗi Mixed Content HTTPS) và cấu hình cho `server-java`.

---

## 4. Kết nối `server-java` vào Master Server

```bash
java -jar rts-master-server.jar \
  --port 32311 \
  --master https://iron-empire-master.onrender.com \
  --public-url http://51.83.49.125:32311
```

Hoặc cú pháp Lemehost / Pterodactyl:

```bash
java -jar server-release.jar config port 32311,config master https://iron-empire-master.onrender.com,config public-url http://51.83.49.125:32311
```

---

## 5. API Reference

| Method & Path | Mô tả |
| :--- | :--- |
| `GET /api/health` *(hoặc `/health`, `/`)* | Kiểm tra trạng thái service & MongoDB: `{ ok: true, service: "iron-empire-master-server", database: "connected", serverCount, pruneTtlSeconds, uptimeSeconds }` |
| `GET /api/servers` | Lấy danh sách các game server đang hoạt động (lọc TTL 45s, hỗ trợ `?mode=...&mapPreset=...`). |
| `POST /api/servers/register` | Đăng ký hoặc cập nhật (upsert) game server theo `serverId` / `id` / `address`. |
| `POST /api/servers/heartbeat` | Gia hạn `lastSeen` / `lastHeartbeat` và cập nhật `players`, `rooms`, `status`, `phase`, v.v. |
| `POST /api/servers/unregister` | Gỡ máy chủ theo `serverId` / `id` hoặc `address` khi tắt server. |
| `DELETE /api/servers/:id` | Xóa máy chủ theo `serverId` / `id` hoặc `address`. |
