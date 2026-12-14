# Nét PDF

A Chrome extension for exporting Google Drive previews as high-resolution PDFs or PNGs. It preserves page proportions and supports incremental folder sync for files Google Drive allows you to download.

Giao diện tiếng Việt. Mỗi tài liệu được lưu thành một PDF riêng. Bạn có thể mở PDF bằng trình đọc thông thường hoặc nhập vào ứng dụng ghi chú trên iPad.

## Cài đặt nhanh

1. [Tải mã nguồn ZIP](https://github.com/nhatnews/document-preview-clone-google-drive/archive/refs/heads/main.zip) và giải nén vào một vị trí cố định.
2. Mở `chrome://extensions` trên Chrome máy tính phiên bản 116 trở lên. Bật **Developer mode**.
3. Chọn **Load unpacked** rồi chọn thư mục **`extension`** chứa `manifest.json`.
4. Ghim biểu tượng **Nét PDF** lên thanh công cụ.

Bản mặc định chạy trực tiếp trên máy. Bạn có thể xuất từng tài liệu hoặc ghép ảnh ngay sau khi cài. Phần đồng bộ thư mục và lưu trực tiếp lên Drive cần [cấu hình Google OAuth](#drive).

## Xuất một tài liệu

1. Mở bản xem trước tài liệu bạn được phép lưu trên `drive.google.com`. Chờ thấy trang đầu rồi bấm biểu tượng extension.
2. Xem kích thước pixel của trang hiện tại. Nếu có nút **Tăng zoom đến 3.200 px**, bạn có thể dùng nút này hoặc tăng zoom trong trình xem Drive rồi chọn **Đo lại**. Extension giữ nguyên mức zoom đã chọn.
3. Kiểm tra tên và tổng số trang. Nếu Drive không cung cấp số trang cho extension, nhập số trên thanh công cụ của Drive.
4. Chọn **Thử riêng trang đầu** để kiểm tra chữ nhỏ. Chọn **Xuất PDF** để lưu toàn bộ. Giữ nguyên tab tài liệu và bảng điều khiển trong lúc xử lý. Không cuộn, đổi tệp hoặc đổi zoom giữa chừng.
5. Khi chuyển tab, bấm lại biểu tượng Nét PDF trên tab mới rồi chọn **Đo lại**.

**Chọn ảnh trên máy** nhận PNG, JPEG và WebP. Mỗi ảnh là một trang, sắp xếp tự nhiên theo tên, ví dụ `1.png`, `2.png`, `10.png`. Có thể chọn PDF, ZIP ảnh PNG hoặc từng ảnh PNG. Bản PDF dùng nền trắng và nén RGB không mất dữ liệu. Cạnh ngắn trang được đặt bằng cạnh ngắn A4, chiều còn lại tính theo tỉ lệ ảnh. Trang ngang và dọc có thể cùng nằm trong một PDF.

3.200 px theo cạnh ngắn tương đương khoảng 387 ppi khi in với bề rộng 210 mm. Đây là mục tiêu. Độ nét phụ thuộc ảnh mà Drive thực sự hiển thị. Tăng số pixel bằng nội suy không khôi phục được chi tiết. PDF tạo từ ảnh không có lớp OCR, liên kết hay chữ chọn được. Nếu cần văn bản và hình vector, ưu tiên PDF gốc khi được phép tải.

<a id="drive"></a>

## Đồng bộ thư mục và lưu trực tiếp lên Drive

Phần này dành cho người dùng tự cấu hình ứng dụng Google Cloud. Cần Node.js 20 trở lên để tạo bản cài, không cần máy chủ. Giữ thư mục `build/drive` ở cùng một đường dẫn để ID bản cài không đổi.

1. Tại thư mục gốc của dự án, chạy `node tools/configure.mjs`. Nạp thư mục `build/drive` trong Chrome như trên và sao chép **ID extension** của bản này.
2. Trong [Google Cloud Console](https://console.cloud.google.com/), bật **Google Drive API**. Thiết lập màn hình đồng ý OAuth và thêm tài khoản thử nghiệm nếu ứng dụng ở chế độ Testing.
3. Tạo [OAuth client cho Chrome Extension](https://developer.chrome.com/docs/extensions/how-to/integrate/oauth) theo đúng ID vừa sao chép. Chỉ cần **Client ID**. Không nhập Client Secret, mật khẩu hoặc token vào dự án.
4. Chạy `node tools/configure.mjs CLIENT_ID`, thay `CLIENT_ID` bằng chuỗi kết thúc bằng `.apps.googleusercontent.com`. Tại `chrome://extensions` bấm **Reload** cho bản `build/drive`. Có thể tắt bản mặc định để tránh nhầm biểu tượng.
5. Đăng nhập Chrome bằng tài khoản có quyền đọc nguồn. Trong mục **Thư mục**, dán liên kết thư mục, chọn nơi lưu rồi bấm **Quét thư mục**. Khi lưu trên máy, chọn cùng thư mục đích trong những lần quét sau.
6. Kiểm tra các mục được chọn trước khi bấm **Lưu mục đã chọn**. Thư mục con được tạo khi có tệp cần lưu. Với đích đám mây, bản sao nằm dưới **Drive của tôi / Nét PDF**.

| Khi quét lại | Cách xử lý |
| --- | --- |
| Tệp mới hoặc thiếu bản đích | Chọn sẵn để lưu |
| Nguồn và đích không đổi | Bỏ qua |
| Nguồn được sửa | Mặc định giữ cả hai bản, có thể chọn ghi đè và xác nhận |
| Bản đích đã sửa | Cảnh báo và bỏ chọn |
| Đổi tên hoặc di chuyển | Đề xuất lưu theo đường dẫn mới, giữ bản cũ |
| Không còn thấy tệp nguồn | Giữ bản đã lưu |
| Drive không cho tải | Chỉ hiển thị trạng thái và liên kết đến bài gốc |

Đồng bộ một chiều và chỉ chạy khi bấm nút. Chế độ thư mục dùng Drive API để lấy PDF gốc hoặc xuất Google Docs, Sheets, Slides và Drawings sang PDF trong giới hạn của Google. Tệp chỉ xem bị khóa tải không được tự động xuất hàng loạt. Lưu ý Google có thể giới hạn kích thước bản xuất. Nếu một tệp gặp lỗi, quét lại để thử các mục còn thiếu.

## Quyền và dữ liệu

- Chỉ sử dụng với tài liệu bạn sở hữu hoặc được chủ sở hữu cho phép lưu. Kiểm tra quy định của khóa học hoặc tổ chức trước khi xuất.
- Bản mặc định dùng `activeTab`, `scripting` và `sidePanel`. Xử lý trong trình duyệt, không có máy chủ trung gian, mã theo dõi hay dịch vụ OCR.
- Bản Drive dùng thêm `identity` và `www.googleapis.com`. [Phạm vi OAuth](https://developers.google.com/workspace/drive/api/guides/api-specific-auth) `drive.readonly` cho phép đọc và tải các tệp mà tài khoản truy cập được, rộng hơn một thư mục. `drive.file` cho phép tạo và quản lý tệp do ứng dụng sử dụng. Chỉ cấp quyền cần thiết cho chức năng bạn chọn. Việc phát hành ứng dụng OAuth cho nhiều người có thể cần Google xác minh.
- Nhật ký tên, ID, phiên bản, vị trí đích và tham chiếu thư mục cục bộ được lưu trong IndexedDB của bản cài. Gỡ extension có thể làm mất lịch sử so sánh. Nét bút trong bản riêng của ứng dụng iPad có thể không xuất hiện trong tệp đích.
- Giao diện Drive có thể thay đổi. Nếu không thấy ảnh hoặc Chrome chặn đọc ảnh, hãy thử mở tài liệu ở tab riêng, dùng **Đo lại** hoặc chọn ảnh hợp lệ trên máy. Mỗi trang tối đa 48 triệu pixel, mỗi chiều không quá 16.384 px.

## Kiểm thử cho người phát triển

Bản cài cơ bản không cần cài thư viện. Bộ kiểm thử dùng Node.js 22+, Playwright và Python với pypdf, Pillow.

```sh
node --test tests/drive.test.mjs
npm install --no-save --no-package-lock playwright
npx playwright install chromium --no-shell
node tests/browser.cjs
python -m pip install pypdf Pillow
python tests/verify.py
```

Kiểm thử trình duyệt dùng hồ sơ tạm, dữ liệu tự tạo, mô phỏng tab Drive và kiểm tra đồng bộ với hệ thống tệp riêng của trình duyệt. Để so trực tiếp với một PDF ảnh RGB nén Flate, chuẩn bị thư mục gồm `1.png`, `2.png`… trích nguyên vẹn theo thứ tự trang, chạy `node tests/browser.cjs THU_MUC_ANH` rồi `python tests/verify.py FILE_GOC.pdf`.

Xem [thiết kế và giới hạn](docs/THIET-KE.md). Lấy cảm hứng từ [Document Preview Exporter](https://chromewebstore.google.com/detail/document-preview-exporter/npapjbliocdhineglcjkmmmaddpgeono).
