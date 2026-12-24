# DNA workspace

Web app quản lý dự án của DNA, có PM AI trong chat. AI đọc tin nhắn, soạn việc sẵn, soát bài theo playbook, gửi bản tin sáng và check in. AI không tự đổi dữ liệu: mọi thay đổi là một thẻ chờ người có quyền bấm, và hoàn tác được trong 1 phút.

Next.js 16, Supabase (Postgres, đăng nhập, realtime), Claude API. Chạy trên Vercel.

## Cài đặt lần đầu

Làm theo thứ tự. Các giá trị lấy được thì điền vào biến môi trường theo mẫu `.env.example`.

### 1. Supabase

1. Tạo project, chọn vùng Singapore. Bản miễn phí tự tạm dừng khi lâu không dùng và không có sao lưu tự động, nên dùng bản Pro khi team bắt đầu làm việc thật.
2. Mở **SQL Editor**, chạy lần lượt năm file trong `supabase/migrations`: `0001_schema.sql`, `0002_rls.sql`, `0003_functions.sql`, `0004_tro_ly.sql`, `0005_bai_dang.sql`. File cuối cũng tạo kho ảnh kín `bai-dang`.
3. Mời Quản trị đầu tiên (thay email và tên):

   ```sql
   insert into public.invites (email, full_name, role)
   values ('ten@dna.vn', 'Tên hiển thị', 'quan_tri');
   ```

   Thiếu bước này thì không ai đăng nhập được. Những người sau mời trong app, trang **Nhóm**.
4. **Project Settings > API**: lấy URL, khoá anon (hoặc publishable) và khoá service_role (hoặc secret). Khoá thứ ba là bí mật.
5. **Authentication > Sign In / Providers**: tắt Email. Giữ bật cho phép người dùng mới đăng ký, vì cơ sở dữ liệu đã tự chặn người không được mời.

### 2. Google Cloud

Không cần quản trị Google Workspace của dna.vn. App chỉ xin tên, email, và quyền `drive.file` (chỉ thấy file người dùng tự chọn).

1. Tạo project. Ghi lại **Project number** (`NEXT_PUBLIC_GOOGLE_APP_ID`).
2. **APIs & Services > Library**: bật *Google Drive API* và *Google Picker API*.
3. **Google Auth Platform**: chọn người dùng **External**, để trạng thái **Testing**. Ở **Audience**, thêm email từng người vào **Test users** (tối đa 100). Ở **Data Access**, thêm scope `openid`, `userinfo.email`, `userinfo.profile`, `drive.file`.
4. **Clients > Create client > Web application**, thêm hai **Authorized redirect URIs**:
   - `https://<mã-project>.supabase.co/auth/v1/callback`
   - `https://<địa-chỉ-app>/api/google/callback`
5. Tạo **API key** cho Picker. Giới hạn theo website là địa chỉ app, và theo API là Google Picker API.
6. Về Supabase, **Authentication > Providers > Google**: bật, dán Client ID và Client secret.

Khi còn ở Testing, kết nối Drive hết hạn sau 7 ngày và app sẽ nhắc bấm **Kết nối lại**; đăng nhập không bị ảnh hưởng. Muốn hết giới hạn này, bấm **Publish app** trong Audience. Các quyền trên không thuộc nhóm nhạy cảm nên không phải qua bước xét duyệt dữ liệu. Nếu Workspace của dna.vn chặn app bên ngoài thì cần quản trị Workspace cho phép Client ID này.

### 3. Claude API

Tạo khoá ở Claude Console và đặt hạn mức chi tiêu hằng tháng. Hết hạn mức thì AI dừng, còn app vẫn chạy.

App dùng `claude-sonnet-5-6` cho chat, lên việc, soát bài, bản tin và `claude-haiku-5-5` cho việc nhỏ. Khi bộ lọc an toàn của Sonnet từ chối nhầm, Claude API tự chuyển sang model dự phòng (tham số `fallbacks` trong `lib/ai.ts`).

### 4. Vercel

1. Import repo này. Mỗi lần deploy, bộ test quyền và tín hiệu chạy trước; test hỏng thì không deploy.
2. Điền biến môi trường. `SITE_URL` là địa chỉ app, ví dụ `https://dna-workspace.vercel.app`. Tự sinh các khoá:

   ```bash
   openssl rand -base64 32              # TOKEN_ENCRYPTION_KEY
   openssl rand -hex 32                 # CRON_SECRET
   npx web-push generate-vapid-keys     # hai khoá VAPID, tuỳ chọn
   ```

   Các biến `NEXT_PUBLIC_` được ghi vào lúc build, nên đổi chúng thì phải deploy lại.
3. Repo đang để cấu hình cho Vercel Hobby: lịch 15 phút một lần chạy bằng Supabase, xem mục "Lịch bằng Supabase". Hobby chỉ dành cho dùng thử, phi thương mại; khi team dùng thật thì lên Pro.
4. Về Supabase, **Authentication > URL Configuration**: Site URL là địa chỉ app; Redirect URLs thêm `https://<địa-chỉ-app>/**`.

### 5. Email (tuỳ chọn)

Tạo tài khoản Resend, xác thực một tên miền bằng bản ghi DNS (cần người quản lý DNS của dna.vn; nên dùng tên miền con như `mail.dna.vn`), rồi điền `RESEND_API_KEY` và `EMAIL_FROM`. Chưa cài thì tin vẫn hiện trong app.

### 6. Dùng thử

1. Đăng nhập bằng email Quản trị đã mời.
2. **Tạo dự án**, rồi trong **Cài đặt dự án** nạp playbook và chọn thư mục Drive (cần kết nối Drive ở **Cá nhân**).
3. **Nhóm**: mời thành viên và chọn dự án cho họ. App không gửi email mời. Nhớ thêm họ vào Test users của Google.
4. Nhắn trong chat: "Giao Duyên 5 bài mass com, hạn thứ 4 17h".

## Lịch bằng Supabase

Sau khi deploy, bật extension `pg_cron` và `pg_net` trong Supabase, rồi chạy:

```sql
select vault.create_secret('<CRON_SECRET>', 'cron_secret');
select cron.schedule('dna-tick', '*/15 1-10 * * 1-5', $$
  select net.http_get(
    url := 'https://<địa-chỉ-app>/api/cron/tick',
    headers := jsonb_build_object('Authorization', 'Bearer ' ||
      (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
    timeout_milliseconds := 300000)
$$);
```

Lịch tính theo UTC: 1 đến 10 giờ UTC là 8 đến 17 giờ Việt Nam. App tự biết khung nào tới giờ và không gửi trùng. Kết quả từng lần xem ở **Quản trị > Lịch đã chạy**.

Khi lên Vercel Pro, có thể chuyển lịch về Vercel: chạy `select cron.unschedule('dna-tick');` trong Supabase, rồi thêm vào `vercel.json`:

```json
"crons": [{ "path": "/api/cron/tick", "schedule": "*/15 1-10 * * 1-5" }]
```

## Ai làm được gì

| | Quản trị | Lead dự án | Thành viên |
|---|---|---|---|
| Xem dự án | Tất cả | Dự án của mình | Dự án của mình |
| Tạo, lưu trữ dự án; đặt Lead; mời người | Có | | |
| Giao việc, đổi hạn, duyệt, trả sửa, tạo file production | Có | Có | |
| Sửa cài đặt dự án, thêm Thành viên vào dự án | Có | Có | |
| Cập nhật tình trạng, nộp bài cho việc của mình | Có | Có | Có |
| Tạo campaign và brief; duyệt, trả sửa, tạm dừng bài đăng; ghi khách đã duyệt | Có | Có | |
| Soạn bài đăng, gửi duyệt, đánh dấu đã đăng bài của mình | Có | Có | Có |
| Chat, trao đổi trong việc | Có | Có | Có |
| Chat riêng với AI ở Hôm nay | Của mình | Của mình | Của mình |

Quyền được khoá trong cơ sở dữ liệu (`supabase/migrations/0002_rls.sql`), nên gọi thẳng API cũng bị chặn.

## Bài đăng đi như thế nào

Nháp → Chờ duyệt → Chờ khách duyệt (nếu bài cần) → Đã duyệt → Đã đăng. Lead trả sửa thì bài về Cần sửa.

- Bấm **Gửi duyệt** thì AI soát theo brief của campaign và playbook dự án. AI hỏng thì Lead vẫn duyệt tay được.
- Khách không vào app. Người trong team gửi bài cho khách qua Zalo hoặc email, rồi Lead ghi ai duyệt.
- Sửa caption, hình hoặc link của bài đã duyệt thì bài quay về Chờ duyệt.
- App chưa tự đăng lên mạng xã hội; đăng xong thì dán link bài và đánh dấu.

## AI nhắc khi nào

Bản tin 8:30, check in 11:00, 14:00, 17:00, từ thứ 2 đến thứ 6. Không có gì mới thì check in im lặng. Mỗi việc nhắc mỗi người tối đa một lần một ngày. Giờ gửi chỉnh ở **Quản trị**, ngưỡng nhắc chỉnh theo từng dự án, loại nhắc tắt được ở **Cá nhân**.

- Việc chờ duyệt hoặc bị chặn không còn ở tay người làm, nên khi trễ chỉ nhắc Lead.
- "Đứng yên" tính cho việc đang làm hoặc cần sửa; việc chưa bắt đầu chỉ tính khi còn dưới 3 ngày tới hạn.
- Bài còn dưới 24 giờ tới giờ đăng mà chưa duyệt: nhắc người đang giữ bài (người viết hoặc Lead). Bài đã duyệt mà quá giờ đăng nửa tiếng: nhắc người phụ trách. Bài tạm dừng thì không nhắc.
- Dự án chưa có Lead thì Quản trị nhận nhắc thay.
- Claude hỏng lúc gửi bản tin thì app thử lại; lần thứ ba vẫn gửi danh sách việc, chỉ thiếu lời mở.

## Chạy ở máy và kiểm tra

```bash
npm install
cp .env.example .env.local   # điền giá trị
npm run dev                  # http://localhost:3000
npm test                     # quyền (Postgres nhúng) và tín hiệu, không cần mạng
npm run lint && npm run build
```

## Mã nguồn

- `app/actions.ts`: mọi thao tác ghi dữ liệu, chạy bằng quyền của người bấm.
- `app/bai-actions.ts`: thao tác với bài đăng và campaign. `lib/posts.ts`: AI soát bài và kho ảnh. Quy trình duyệt nằm ở trigger `guard_post`.
- `app/api`: chat, lên việc từ proposal, lịch, xuất CSV, kết nối Drive.
- `lib/signals.ts`: luật nhắc. `lib/proactive.ts`: bản tin và check in. `lib/chat.ts`: PM AI trong chat dự án. `lib/assistant.ts`: chat riêng ở trang Hôm nay.
- `supabase/migrations`: bảng, quyền, hàm. Sửa đổi sau này thêm file mới, không sửa file cũ.

## Giới hạn hiện tại

- File tải lên trực tiếp tối đa 4 MB; lớn hơn thì chọn từ Drive (tối đa 20 MB).
- Ảnh trong bài đăng được thu nhỏ còn tối đa 1600px, mỗi bài 10 ảnh; video thì dán link.
- Chưa có theo dõi lỗi bằng Sentry; lỗi AI và lịch xem ở trang Quản trị, lỗi khác xem log Vercel.
- Trên iPhone, thông báo đẩy chỉ chạy khi app đã được thêm vào Màn hình chính.
