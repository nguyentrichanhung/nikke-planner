# Cách tính

Mọi con số trong app là ước tính. Trang này ghi app tính thế nào, sai bao nhiêu khi đo thử, và phần nào chưa kiểm chứng.

## Phát triển

**Chi phí** lên level sync lấy từ bảng game, level 1 tới 1400.

**Thu nhập** = outpost + nguồn cố định + event + phần khác.

- *Outpost:* bảng level 1–800 nhân bonus Tactics Academy của bạn. Trên 800 thì giữ mức của 800.
- *Nguồn cố định:* càn quét miễn phí, nhiệm vụ ngày và tuần, Recycling Shop, shop đổi điểm blablalink, pass mùa miễn phí. Mỗi nguồn tắt được.
- *Event:* lượt đánh màn, màn thử thách, shop event. Số lượng thưởng theo bảng game tháng 3/2026, dùng chung cho event mới, nên là ước tính.
- *Phần khác:* đo từ tài khoản. Nhập số hộp chưa mở, sau ít nhất 7 ngày nhập lại rồi bấm **Cập nhật**; app lấy thay đổi thật trừ các phần trên.

App mô phỏng từng ngày với cả ba tài nguyên, lên level khi đủ cả ba, và dồn lượt event vào thứ đang thiếu nhất. Có ba kịch bản: chỉ outpost, chỉ event đã công bố, và nhịp event giữ như sáu tháng gần đây. Event đọc từ lịch và thông báo chính thức mỗi 30 phút.

## Union raid

Số đo là **tổng HP boss mất trong cả trận**, không phải DPS.

1. App học từ lượt hard cũ của chính union bạn: lực chiến, hệ và tên boss, từng Nikke, từng đội và từng người. Ba mùa gần nhất nặng gấp đôi.
2. Đội được xếp chỉ gồm đội bạn lưu trong **Mô phỏng** và đội chính người đó từng đánh trước boss cùng hệ. Không có thì lượt đó ghi "Tự chọn đội" và ước theo năm Nikke mạnh nhất còn lại.
3. App đổi dần lựa chọn của từng người tới khi tổng HP có ích của cả union không tăng nữa, rồi xếp thứ tự để hạ boss với ít HP thừa nhất.

HP boss hard theo level (thường / lớn, tỷ): L1 99,9 / 150,8; L2 149,8 / 226,3; L3 292,4 / 349,2. Từ level 4, HP không giới hạn.

**Sai số**, đo trên lịch sử 8 mùa của một union: giấu từng mùa rồi đoán lại, một lượt lệch trung vị 8% với đội từng dùng, 11% với đội mới. Union có ít lịch sử thì lệch nhiều hơn.

**Boss mùa tới** đọc từ ảnh "Union Raid Enemy List" trên kênh chính thức khi máy có Tesseract. Hệ được đọc theo hai cách (màu biểu tượng và chữ); hai cách lệch nhau thì app bỏ tên và để bạn chọn. Đã thử ba mùa 45–47, đúng cả 15 boss.

## Mô phỏng

Chạy từ mô tả skill và chỉ số súng chính thức trên ShiftyPad, tải lại mỗi tuần. Mỗi trận dài 180 giây, tính theo thời gian: tốc độ bắn, nạp đạn, tụ lực, nạp burst, thứ tự kích burst, buff của đồng đội, khắc hệ, cube, dòng trang bị và tầm đứng của boss.

Công thức một phát bắn: `ATK × (1 + chí mạng + lõi + full burst + tầm) × khắc hệ × tụ lực × (1 + tăng sát thương) × (1 + địch nhận thêm)`. Cùng loại thì cộng, khác loại thì nhân.

Kết quả được căn theo lượt raid thật, nên tính bằng tỷ HP và so được với số trong game.

- Mức gốc là đánh tự động. Chọn điều khiển tay có thể cộng tới khoảng 35%, nên coi đó là mức lạc quan.
- **Chưa kiểm chứng:** solo raid suy từ bảng game và lượt union, chưa đối chiếu với điểm solo thật. Kích thước lõi từng boss không được công bố nên dùng mức trung bình.

## PVP

**Sáu tiêu chí**, thang 10: tốc độ burst, giữ mạng, kết liễu, phá nhịp, được đánh giá cao, mức nuôi của bạn. *Nổi bật* là mức các bài arena 45 ngày gần nhất nhắc tới Nikke trong đội. Đội chưa có trận thật bị trừ điểm.

**Khả năng thắng** gộp khắc hệ, bên nào burst trước (kể cả cube Quantum), điểm skill và tier, chênh lệch lực chiến, và thành tích ở Champion Arena. Lực chiến kém hơn 15,4% thì mất ngay 20% chỉ số, theo bảng game.

**Độ tin cậy**, đo trên 611 trận Champion Arena: giấu từng cặp đội rồi đoán lại thì đúng 15 trên 21 cặp. Với đội chưa có trận thật nào thì đúng 10 trên 21, tức không hơn tung đồng xu. Vì vậy các đội đó được ghi rõ và tính ngang đội yếu nhất trong bảng.

Bảng Champion Arena đọc từ ảnh trong bài của hai tác giả trên blablalink. Mỗi số phải qua kiểm tra chéo, không chắc thì bỏ. Bảng quá 30 ngày thì cứ 60 ngày sức nặng giảm một nửa.

## Nikke và boss mới

Danh sách chính thức được so mỗi 30 phút. Có Nikke mới thì app thêm tên, hình, hệ, súng và skill; có boss mới thì thêm tên, hình và hệ. Chưa ai đo số nạp burst của Nikke đó thì app lấy mức giữa của nhóm cùng loại súng.
