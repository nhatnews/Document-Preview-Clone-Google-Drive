# Nét PDF

A Chrome extension that opens Google Drive previews in parallel, zooms and scrolls through each document, and saves one high-resolution PDF per file. Save locally or choose a Drive folder and upload only missing PDFs.

Giao diện tiếng Việt. Mỗi tài liệu được lưu thành một PDF riêng. Bạn có thể mở PDF bằng trình đọc thông thường hoặc nhập vào ứng dụng ghi chú trên iPad.

## Cài đặt nhanh

1. [Tải mã nguồn ZIP](https://github.com/nhatnews/document-preview-clone-google-drive/archive/refs/heads/main.zip) và giải nén vào một vị trí cố định.
2. Mở `chrome://extensions` trên Chrome máy tính phiên bản 116 trở lên. Bật **Developer mode**.
3. Chọn **Load unpacked** rồi chọn thư mục **`extension`** chứa `manifest.json`.
4. Ghim biểu tượng **Nét PDF** lên thanh công cụ.

Bản mặc định hỗ trợ cả thư mục và lưu trên máy. Chỉ cần [cấu hình Google OAuth](#drive) khi muốn lưu trực tiếp vào Drive, dùng thông tin phiên bản chi tiết hoặc tải bản gốc qua API.

## Xuất cả thư mục từ bản xem trước

1. Mở thư mục nguồn trong Drive, bấm biểu tượng Nét PDF và chọn **Thư mục**. Chọn **Dùng tab này** hoặc dán liên kết. Khi quét qua giao diện Drive tiếng Việt hoặc tiếng Anh, Nét PDF tự chuyển từ lưới sang danh sách trong tab quét, kể cả với thư mục con.
2. Chọn **3 cửa sổ**, **3.200 px** và bật **Chỉ lưu khi mọi trang đủ nét**. Đây là mặc định. Nếu máy thiếu bộ nhớ, giảm số cửa sổ trước khi giảm độ phân giải.
3. Bấm **Chọn thư mục lưu trên máy**. Trong tab Nét PDF vừa mở, bấm **Chọn thư mục** và cho phép đọc, ghi tệp. **Giữ tab “Thư mục lưu · Nét PDF” mở ở nền** để Chrome duy trì quyền truy cập. Tab này tự đóng khi bạn đóng bảng bên hoặc đổi nơi lưu. Kiểm tra tên ở dòng **Lưu tại** rồi bấm **Quét và so sánh**. Lần đầu, Chrome yêu cầu quyền trên `drive.google.com` để đọc danh sách và điều khiển các tab tiện ích mở.
4. Kiểm tra danh sách, bỏ chọn tài liệu không cần lưu rồi bấm **Xuất PDF đã chọn**. Chỉ xuất tài liệu bạn có quyền lưu bản riêng. Bạn có thể ở tab gốc. Giữ bảng bên mở và tránh thu nhỏ, đóng hay điều khiển các cửa sổ xử lý.
5. Lần sau, kiểm tra thư mục đích rồi quét lại. Nét PDF có thể nhớ thư mục vừa chọn cho cùng nguồn nếu Chrome vẫn cho phép truy cập. Nếu chưa có nơi lưu, **Quét và so sánh** sẽ mở tab chọn thư mục rồi tiếp tục quét. Dùng **Chọn thay đổi** để quay về các mục được đề xuất. Mục bị lỗi vẫn được chọn để thử lại. Bấm **Dừng** để ngừng các tab đang chạy và giữ những tệp đã ghi xong.

Nếu gặp thông báo **“Chrome không còn quyền đọc và ghi thư mục này”** sau khi bấm **Allow**, hãy kiểm tra phiên bản ở `chrome://extensions`. Với bản 0.3.2 trở về trước, cập nhật thư mục `extension` tại vị trí đã cài rồi bấm **Reload**. Chọn lại thư mục lưu và để tab Nét PDF mở đến khi xuất xong. Chrome có thể [thu hồi quyền theo phiên khi tab cuối cùng của tiện ích đóng](https://developer.chrome.com/blog/persistent-permissions-for-the-file-system-access-api).

### Tốc độ và độ nét

- Có thể chọn từ một đến năm cửa sổ. Mỗi cửa sổ xử lý một tệp rồi tự đóng. PDF giữ nguyên tỉ lệ ảnh. Mọi trang trong một tài liệu phải hoàn tất trước khi ghi tệp.
- Khi Chrome ẩn tab, Drive có thể ngừng vẽ danh sách hoặc giữ ảnh ở mức 1.600 px. Nét PDF mở từng tab trong cửa sổ riêng. Nếu danh sách, mức zoom hoặc trang tiếp theo không tải xong, tiện ích lần lượt đưa từng cửa sổ lên trước để thử lại. Nếu bạn chuyển cửa sổ trong lúc đó, tiện ích sẽ giữ lựa chọn của bạn khi kết thúc lượt thử.
- Mục tiêu 3.200 px áp dụng cho cạnh ngắn. Nếu trang vẫn mờ sau thời gian chờ, chế độ nghiêm ngặt báo số trang và giữ bản cũ. Nếu cần, có thể chọn 2.400 hoặc 1.600 px rồi quét lại. Tắt kiểm tra nghiêm ngặt cho phép dùng độ phân giải thực thấp hơn nếu ảnh các trang tương đối đồng đều.
- Bản mặc định đọc danh sách tệp và thư mục con ngay trên giao diện Drive. Hỗ trợ PDF và thử nghiệm DOC/DOCX, PPT/PPTX khi Drive hiển thị bản xem trước dạng trang. Bỏ qua lối tắt và định dạng không phù hợp. Nếu không xác định được số trang, kiểm tra tệp ở chế độ **Tài liệu**.
- Lịch sử gắn theo thư mục nguồn, tài khoản hoặc vị trí tài khoản trong trình duyệt và thư mục đích trên cùng bản cài. Chế độ giao diện so sánh ID, đường dẫn, ngày sửa và dung lượng Drive hiển thị. Nếu ngày sửa bị ẩn, các bản đã lưu được đánh dấu để kiểm tra thủ công. Hai lần sửa có cùng ngày và dung lượng hiển thị có thể bị bỏ sót. Chọn lại tệp để ép xuất hoặc dùng chế độ OAuth để đối chiếu phiên bản chi tiết hơn.


## Xuất một tài liệu

1. Mở bản xem trước tài liệu bạn được phép lưu trên `drive.google.com`. Chờ thấy trang đầu rồi bấm biểu tượng extension.
2. Xem kích thước pixel của trang hiện tại. Nếu có nút **Tăng zoom đến 3.200 px**, bạn có thể dùng nút này hoặc tăng zoom trong trình xem Drive rồi chọn **Đo lại**. Extension giữ nguyên mức zoom đã chọn.
3. Kiểm tra tên và tổng số trang. Nếu Drive không cung cấp số trang cho extension, nhập số trên thanh công cụ của Drive.
4. Chọn **Thử riêng trang đầu** để kiểm tra chữ nhỏ. Chọn **Xuất PDF** để lưu toàn bộ. Giữ nguyên tab tài liệu và bảng điều khiển trong lúc xử lý. Không cuộn, đổi tệp hoặc đổi zoom giữa chừng.
5. Khi chuyển tab, bấm lại biểu tượng Nét PDF trên tab mới rồi chọn **Đo lại**.

**Chọn ảnh trên máy** nhận PNG, JPEG và WebP. Mỗi ảnh là một trang, sắp xếp tự nhiên theo tên, ví dụ `1.png`, `2.png`, `10.png`. Có thể chọn PDF, ZIP ảnh PNG hoặc từng ảnh PNG. Bản PDF dùng nền trắng và nén RGB không mất dữ liệu. Cạnh ngắn trang được đặt bằng cạnh ngắn A4, chiều còn lại tính theo tỉ lệ ảnh. Trang ngang và dọc có thể cùng nằm trong một PDF.

3.200 px theo cạnh ngắn tương đương khoảng 387 ppi khi in với bề rộng 210 mm. Đây là mục tiêu. Độ nét phụ thuộc ảnh mà Drive thực sự hiển thị. Tăng số pixel bằng nội suy không khôi phục được chi tiết. PDF tạo từ ảnh không có lớp OCR, liên kết hay chữ chọn được. Nếu cần văn bản và hình vector, ưu tiên PDF gốc khi được phép tải.

<a id="drive"></a>

## Lưu trực tiếp vào Google Drive

### Thiết lập Google OAuth lần đầu

Cần Node.js 20 trở lên để tạo bản cài trên máy. Chrome xử lý đăng nhập Google, không cần máy chủ.

1. Mở Terminal tại thư mục gốc dự án, chạy `node tools/configure.mjs`. Vào `chrome://extensions`, bật **Developer mode**, chọn **Load unpacked** và nạp **`build/drive`**. Sao chép ID của **Nét PDF • Google Drive**. Bản này cũng hiện ID tại **Thư mục → Nơi lưu bản sao → Google Drive** khi chưa có OAuth.
2. Chọn hoặc tạo dự án trên [Google Cloud](https://console.cloud.google.com/) rồi [bật Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com).
3. Vào [Google Auth Platform](https://console.cloud.google.com/auth/overview) để [thiết lập màn hình đồng ý](https://developers.google.com/workspace/guides/configure-oauth-consent). Với Gmail cá nhân, chọn **External** rồi thêm Gmail của mình tại **Audience → Test users** trong chế độ **Testing**. Tại **Data Access**, thêm hai phạm vi `drive.readonly` và `drive.file` được giải thích ở phần quyền bên dưới.
4. Tại [Clients](https://console.cloud.google.com/auth/clients), chọn **Create client → Chrome Extension**. Dán ID ở bước 1 vào **Item ID**, tạo client rồi sao chép **Client ID** kết thúc bằng `.apps.googleusercontent.com`. Xem [hướng dẫn của Chrome](https://developer.chrome.com/docs/extensions/how-to/integrate/oauth). Không nhập Client Secret, mật khẩu hoặc token vào dự án.
5. Chạy `node tools/configure.mjs CLIENT_ID`, thay `CLIENT_ID` bằng giá trị Google vừa cấp. Tại `chrome://extensions` bấm **Reload** cho bản **Nét PDF • Google Drive**. Đăng nhập Chrome bằng tài khoản có quyền đọc nguồn và thêm tệp vào đích.

Khi cập nhật mã nguồn ở cùng vị trí, chạy lại `node tools/configure.mjs` rồi bấm **Reload**. Lệnh giữ Client ID đã cấu hình trong `build/drive`. Giữ nguyên đường dẫn thư mục này để ID extension ổn định.

### Chọn thư mục đích và chỉ tải tệp còn thiếu

1. Mở tab **Thư mục** và nhập thư mục nguồn. Chọn **Mở từng bản xem trước** để tự zoom và cuộn hoặc **Tải bản gốc qua Drive API** cho các tệp được phép tải.
2. Tại **Nơi lưu bản sao**, chọn **Google Drive**. Bấm **Duyệt Drive**, mở thư mục muốn lưu rồi bấm **Chọn thư mục này**. Bạn cũng có thể dán liên kết hoặc ID thư mục đích. Chọn nơi lưu bên ngoài thư mục nguồn.
3. Bấm **Quét và so sánh**. Kiểm tra tên thư mục và tài khoản đích, bỏ chọn những tệp chưa muốn lưu rồi bấm **Tải lên Drive**. Chỉ khi bạn bấm tải lên, tiện ích mới tạo các thư mục con còn thiếu và ghi PDF.

Ví dụ với nguồn `Khóa học/Chương 1/Bài 1.pdf`, khi chọn đích `Ôn thi`, tệp sẽ nằm tại `Ôn thi/Chương 1/Bài 1.pdf`. Để trống ô đích sẽ dùng `Drive của tôi/Nét PDF/Khóa học/Chương 1/Bài 1.pdf`.

**Quy tắc bỏ qua** áp dụng cho tab **Thư mục** khi lưu vào Google Drive. Nét PDF kiểm tra tên PDF đầu ra trong đúng thư mục con, không phân biệt hoa thường hay cách mã hóa dấu tiếng Việt. Tệp có sẵn được bỏ qua dù do ứng dụng khác tạo, nguồn đã sửa hoặc bạn bấm **Chọn tất cả**. Tiện ích kiểm tra lại ngay trước khi tải, không ghi đè và không tạo bản đánh số. Hai tệp cùng tên ở hai thư mục con khác nhau vẫn được lưu riêng. Đổi tên tệp hoặc chuyển sang thư mục khác có thể khiến tệp được xem là mới.

### Khi lưu vào thư mục trên máy

| Khi quét lại | Cách xử lý |
| --- | --- |
| Tệp mới hoặc thiếu bản đích | Chọn sẵn để lưu |
| Nguồn và đích không đổi | Bỏ qua |
| Nguồn được sửa | Mặc định giữ cả hai bản, có thể chọn ghi đè và xác nhận |
| Bản đích đã sửa | Cảnh báo và bỏ chọn |
| Đổi tên hoặc di chuyển | Đề xuất lưu theo đường dẫn mới, giữ bản cũ |
| Không còn thấy tệp nguồn | Giữ bản đã lưu |
| Drive không cho tải bản gốc | Bỏ qua trong chế độ tải qua API |

Đồng bộ một chiều theo thao tác của bạn. Chế độ bản gốc có thể lấy PDF gốc hoặc xuất Google Docs, Sheets, Slides và Drawings sang PDF trong giới hạn kích thước và quyền của Google. Chế độ xem trước chỉ đọc các trang hiển thị được trong phiên của bạn.

## Quyền và dữ liệu

- Chỉ sử dụng với tài liệu bạn sở hữu hoặc được chủ sở hữu cho phép lưu. Kiểm tra quy định của khóa học hoặc tổ chức trước khi xuất.
- Bản mặc định dùng `activeTab`, `scripting` và `sidePanel`. Chế độ thư mục xin thêm quyền tùy chọn trên `https://drive.google.com/*`. Xử lý trong trình duyệt, không có máy chủ trung gian, mã theo dõi hay dịch vụ OCR.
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

Kiểm thử trình duyệt dùng hồ sơ tạm và dữ liệu tự tạo. Bộ thử mô phỏng nhiều tab Drive cuộn tải ảnh, chọn thư mục trên máy, duyệt Drive và tải lên qua API giả lập, kể cả khi tệp trùng xuất hiện sau lần quét. Để so trực tiếp với một PDF ảnh RGB nén Flate, chuẩn bị thư mục gồm `1.png`, `2.png`… trích nguyên vẹn theo thứ tự trang, chạy `node tests/browser.cjs THU_MUC_ANH` rồi `python tests/verify.py FILE_GOC.pdf`.

Xem [thiết kế và giới hạn](docs/THIET-KE.md). Lấy cảm hứng từ [Document Preview Exporter](https://chromewebstore.google.com/detail/document-preview-exporter/npapjbliocdhineglcjkmmmaddpgeono).
