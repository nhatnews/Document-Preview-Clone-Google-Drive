# Kiến trúc Nét PDF

## Xuất từng tài liệu

- `background.js` mở bảng bên khi người dùng bấm biểu tượng. `panel.mjs` quản lý tiến trình và hủy thao tác. Phiên xuất tồn tại trong thời gian bảng bên mở.
- `preview.mjs` đo ảnh hoặc canvas đã hiển thị trong trình xem Drive, ưu tiên khung xem trước cùng nguồn khi mở từ danh sách. Mỗi lần đọc gắn với ID tài liệu của Chrome để tránh lấy nhầm trang sau khi chuyển tab. Tên và số trang dựa trên giao diện trình xem. Nếu không xác định được, người dùng tự kiểm tra trước khi xuất.
- Nút tăng zoom sử dụng nút thu phóng trong giao diện Drive rồi đo lại kích thước ảnh. Mục tiêu là 3.200 px theo cạnh ngắn. Số điểm ảnh có thể thấp hơn nếu nguồn giới hạn độ phân giải. Công cụ không tạo thêm chi tiết bằng nội suy.
- Khi xuất, extension cuộn từ trang đầu, chờ ảnh ổn định và kiểm tra số thứ tự nếu có. Kết thúc hoặc hủy sẽ khôi phục vị trí cuộn. Nếu tài liệu thiếu trang hoặc Chrome không cho đọc ảnh, công cụ báo lỗi trước khi phát hành PDF.
- `format.mjs` chuyển ảnh sang RGB nền trắng, nén bằng `CompressionStream` theo dải 96 dòng rồi ghi một đối tượng ảnh cho mỗi trang PDF. Tệp ZIP chứa PNG đánh số. Không gửi ảnh đến máy chủ chuyển đổi.

## Quét thư mục

`drive.mjs` giao tiếp với Google Drive API. `sync.mjs` lưu hai nhóm dữ liệu trong IndexedDB theo tài khoản, thư mục nguồn và nơi lưu.

1. Lần quét hoàn chỉnh gần nhất lưu đường dẫn và thông tin phiên bản để so sánh, kể cả với tài liệu chỉ xem. Nếu một lần quét lỗi giữa chừng, danh sách lần trước vẫn được giữ.
2. Lần ghi thành công gần nhất của mỗi tệp lưu thông tin nguồn và đích. Mục tải lỗi vẫn được đề xuất khi quét lại. Thiếu quyền tải sẽ vô hiệu hóa nút chọn tệp đó. Thư mục con được tạo khi lưu tài liệu đầu tiên ở nhánh tương ứng. Các thư mục đích do ứng dụng tạo trên Drive có dấu nhận diện để không quét ngược vào bản sao.

Bản cục bộ được kiểm tra theo dung lượng và thời điểm sửa, bản Drive theo phiên bản tệp đích. So sánh nội dung nguồn bằng MD5 khi Drive cung cấp, nếu không thì dùng phiên bản và thời điểm sửa làm tín hiệu cần kiểm tra. Phát hiện thay đổi trong bản riêng của ứng dụng ghi chú nằm ngoài phạm vi đồng bộ.

## Giới hạn cần kiểm thử khi phát hành

- Thử cả liên kết tệp riêng và xem trước mở từ thư mục. Kiểm tra tên, trang đầu, giữa, cuối và tài liệu có trang ngang. Nếu giao diện Drive đổi, cần kiểm tra lại việc nhận diện khung, số trang và nút zoom.
- Khi thử đồng bộ, luôn dùng một thư mục mẫu. Quét hai lần liên tiếp, thêm một tệp, thay đổi nguồn và đích riêng rẽ, di chuyển hoặc xóa tệp nguồn, ngắt kết nối giữa chừng. Kiểm tra lại trước khi ghi đè và bảo toàn bản cũ theo mặc định.
- Bộ kiểm thử ngoại tuyến thay Drive bằng dữ liệu mẫu. Luồng đồng ý OAuth và ghi lên Drive thật cần xác minh bằng ứng dụng Google Cloud đã cấu hình cho ID extension được cài.

[Quyền thao tác và phiên bản tệp](https://developers.google.com/workspace/drive/api/reference/rest/v3/files) · [Duyệt thư mục](https://developers.google.com/workspace/drive/api/guides/search-files) · [Tải và xuất tài liệu](https://developers.google.com/workspace/drive/api/guides/manage-downloads) · [Chọn thư mục trên máy](https://developer.chrome.com/docs/capabilities/web-apis/file-system-access)
