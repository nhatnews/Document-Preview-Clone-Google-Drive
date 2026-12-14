# Kiến trúc Nét PDF

## Xuất từng tài liệu

- `background.js` mở bảng bên khi người dùng bấm biểu tượng. `panel.mjs` quản lý tiến trình và hủy thao tác. Phiên xuất tồn tại trong thời gian bảng bên mở.
- `preview.mjs` đo ảnh hoặc canvas đã hiển thị trong trình xem Drive, ưu tiên khung xem trước cùng nguồn khi mở từ danh sách. Mỗi lần đọc gắn với ID tài liệu của Chrome để tránh lấy nhầm trang sau khi chuyển tab. Tên và số trang dựa trên giao diện trình xem. Nếu không xác định được, người dùng tự kiểm tra trước khi xuất.
- Nút tăng zoom sử dụng nút thu phóng trong giao diện Drive rồi đo lại kích thước ảnh. Mục tiêu là 3.200 px theo cạnh ngắn. Số điểm ảnh có thể thấp hơn nếu nguồn giới hạn độ phân giải. Công cụ không tạo thêm chi tiết bằng nội suy.
- Khi xuất, extension cuộn từ trang đầu, chờ ảnh ổn định và kiểm tra số thứ tự nếu có. Kết thúc hoặc hủy sẽ khôi phục vị trí cuộn. Nếu tài liệu thiếu trang hoặc Chrome không cho đọc ảnh, công cụ báo lỗi trước khi phát hành PDF.
- `format.mjs` chuyển ảnh sang RGB nền trắng, nén bằng `CompressionStream` theo dải 96 dòng rồi ghi một đối tượng ảnh cho mỗi trang PDF. Tệp ZIP chứa PNG đánh số. Không gửi ảnh đến máy chủ chuyển đổi.

## Xuất thư mục bằng nhiều tab

- `folders.mjs` mở mỗi thư mục Drive ở một tab tạm. Nếu Drive hiển thị lưới, tiện ích chọn nút bố cục danh sách rồi chờ các ô lưới được thay bằng dòng tệp trước khi cuộn và thu thập các mục theo ID. Bản có OAuth đọc danh sách và phiên bản qua API. Chế độ tải bản gốc vẫn kiểm tra `canDownload`.
- `drive-window.mjs` mở mỗi tab xử lý trong một cửa sổ riêng, ban đầu giữ tiêu điểm ở cửa sổ gốc. Khi danh sách hoặc ảnh tải chậm, Web Locks cho phép từng cửa sổ lên trước để thử lại. Tiện ích chỉ trả tiêu điểm về cửa sổ trước đó nếu người dùng chưa chuyển sang cửa sổ khác. Khi hoàn tất, lỗi hoặc dừng, tiện ích chỉ đóng tab do nó mở nếu đường dẫn vẫn khớp.
- Có thể chạy từ 1 đến 5 cửa sổ cùng lúc. `export.mjs` dùng chung logic zoom, đợi ảnh và đọc trang cho cả chế độ đơn và hàng loạt. Khi thử lại, trình đọc giữ nguyên số trang đã đọc, vị trí trang tiếp theo và ngưỡng chất lượng.
- Mỗi tab giữ thứ tự trang riêng, chờ ảnh đạt mục tiêu khi bật kiểm tra độ nét và đợi ghi trước khi nhận tệp kế tiếp. Tối đa hai tác vụ nén cùng lúc. Ghi tệp và lưu lịch sử lần lượt để tránh tạo trùng thư mục hoặc xung đột khi hai tab hoàn thành cùng lúc.
- Chế độ không OAuth dựa vào ngày sửa và kích thước đã làm tròn trên giao diện. Không thể phát hiện chắc chắn thay đổi nếu hai thông tin này vẫn giống nhau.

## Quét thư mục

`drive.mjs` giao tiếp với Google Drive API. `sync.mjs` lưu hai nhóm dữ liệu trong IndexedDB theo tài khoản, thư mục nguồn và nơi lưu.

1. Lần quét hoàn chỉnh gần nhất lưu đường dẫn và thông tin phiên bản để so sánh, kể cả với tài liệu chỉ xem. Nếu một lần quét lỗi giữa chừng, danh sách lần trước vẫn được giữ.
2. Lần ghi thành công gần nhất của mỗi tệp lưu thông tin nguồn và đích. Mục tải lỗi vẫn được đề xuất khi quét lại. Chế độ tải bản gốc vô hiệu hóa tệp không được phép tải. Thư mục con được tạo khi lưu tài liệu đầu tiên ở nhánh tương ứng. Các thư mục đích do ứng dụng tạo trên Drive có dấu nhận diện để không quét ngược vào bản sao.

Với đích trên máy, `local.mjs` mở `picker.html` trong tab riêng để Chrome có thể hiện yêu cầu cấp quyền. Tab chuyển tham chiếu thư mục qua `BroadcastChannel` riêng cho lần chọn đó. Chrome có thể thu hồi quyền theo phiên khi tab cuối cùng của tiện ích đóng dù bảng bên vẫn mở. Vì vậy tab chọn thư mục chuyển về nền, chỉ tự đóng khi bảng bên đóng, đổi nơi lưu hoặc phát hiện mất quyền. Hủy đổi thư mục vẫn giữ tab của lựa chọn cũ. Khi mở `panel.html` trực tiếp trong tab, tiện ích chọn thư mục ngay trong tab đó.

Khi bản ghi nhớ khớp nguồn, kiểm tra lại quyền trước khi dùng. So sánh tệp cục bộ theo dung lượng và thời điểm sửa. Khi có OAuth, so sánh nội dung nguồn bằng MD5 khi Drive cung cấp, nếu không thì dùng phiên bản và thời điểm sửa làm tín hiệu cần kiểm tra. Phát hiện thay đổi trong bản riêng của ứng dụng ghi chú nằm ngoài phạm vi đồng bộ.

## Tải thư mục lên Drive

- `drive-picker.mjs` duyệt các thư mục trong Drive của tôi qua API. Người dùng cũng có thể nhập liên kết hoặc ID. `Drive.destination` kiểm tra loại thư mục, trạng thái thùng rác và quyền liệt kê, thêm tệp. Khi chọn đích cụ thể, khóa lịch sử có thêm ID đích và đường dẫn tương đối bắt đầu từ bên trong thư mục nguồn. Đích mặc định giữ đường dẫn `Nét PDF/<tên nguồn>`.
- `DriveDestination` đọc danh sách có phân trang của từng thư mục cần so sánh. Kết quả được dùng lại trong một lần quét. Kiểm tra trùng theo tên PDF chuẩn hóa Unicode NFC và chữ thường trong cùng thư mục, bao gồm cả tệp có sẵn bên ngoài lịch sử. Khi có nhiều thư mục con cùng tên hoặc Drive báo danh sách thiếu, thao tác dừng để tránh ghi nhầm.
- Khi ghi, Web Locks tuần tự hóa việc kiểm tra và tải lên giữa các bảng của cùng bản cài cho một tài khoản. Mỗi lần ghi đều đọc lại đường dẫn và danh sách đích. Nếu tên đã có thì bỏ qua, không gửi yêu cầu tải lên. Chế độ thư mục trên Drive chỉ tạo mới. Một ứng dụng khác hoặc máy khác vẫn có thể tạo tệp trùng giữa hai yêu cầu kiểm tra và ghi.

## Giới hạn cần kiểm thử khi phát hành

- Thử cả liên kết tệp riêng và xem trước mở từ thư mục. Kiểm tra tên, trang đầu, giữa, cuối và tài liệu có trang ngang. Nếu giao diện Drive đổi, cần kiểm tra lại việc nhận diện khung, số trang và nút zoom.
- Khi thử đồng bộ, luôn dùng một thư mục mẫu. Quét hai lần liên tiếp, thêm một tệp, thay đổi nguồn và đích riêng rẽ, di chuyển hoặc xóa tệp nguồn, ngắt kết nối giữa chừng. Kiểm tra lại trước khi ghi đè và bảo toàn bản cũ theo mặc định.
- Thử quyền theo phiên bằng một thư mục thật trên máy, mở bảng bên từ Drive và đóng các tab Nét PDF khác trước khi chọn. Sau khi cấp quyền một lần, kiểm tra tab chọn thư mục ở nền, quét, xuất PDF và quét lại. Đóng bảng bên và kiểm tra tab giữ quyền đã tự đóng.
- Bộ kiểm thử ngoại tuyến thay Drive bằng dữ liệu mẫu. Luồng đồng ý OAuth và ghi lên Drive thật cần xác minh bằng ứng dụng Google Cloud đã cấu hình cho ID extension được cài.

[Quyền thao tác và phiên bản tệp](https://developers.google.com/workspace/drive/api/reference/rest/v3/files) · [Duyệt thư mục](https://developers.google.com/workspace/drive/api/guides/search-files) · [Tải và xuất tài liệu](https://developers.google.com/workspace/drive/api/guides/manage-downloads) · [Chọn thư mục trên máy](https://developer.chrome.com/docs/capabilities/web-apis/file-system-access)
