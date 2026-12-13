# Lô 15 — Báo cáo sửa trình soạn khối

Ngày: 2026-12-13  
Repo/nhánh: `/Volumes/SSD-1/Code/ecomweb/TextEditor`, `fix/lo15-editor`  
Phạm vi: EDITOR-2, EDITOR-3, EDITOR-5, EDITOR-6, EDITOR-7 và A11Y-5 phần khung soạn.

## Kết quả

### EDITOR-2 — chữ gắn dữ liệu

- Nguyên nhân: `useBindingPreview()` chỉ trả `value` và `label`, nên `BoundText` không bao giờ nhận `EditorBindingSource.sample()`; nó rơi về `[Website › Tên website]`.
- Cách sửa: gọi `sample(args)` khi preview thật rỗng và trả `sample`; `BoundText` đã có sẵn fallback mẫu nên hiển thị chữ dễ hiểu. Giữ nguyên bản dịch vi/en của repo.
- Test: `test/lo15-regressions.test.ts` kiểm tra sample lõi `core/site`.

### EDITOR-3 — resize khi menu “Thêm” đang mở

- Nguyên nhân: listener `resize` nhận `e.target === window`, nhưng handler gọi `menuRef.current.contains(e.target as Node)`.
- Cách sửa: resize/scroll chỉ đóng menu trực tiếp; không truy cập `target` như `Node`. Kiểm tra mousedown ngoài vẫn dùng `contains` vì đó là `MouseEvent` trên document.
- Test: regression kiểm tra handler resize; `npm test` chạy architecture + toàn bộ test.

### EDITOR-5 — mô tả ảnh (alt)

- Nguyên nhân: media upload/pick ghi `m.alt || undefined`, nên ảnh mới không có alt nếu host chưa trả mô tả.
- Cách sửa: chuẩn hoá tên tệp (bỏ phần mở rộng, đổi `.`, `_`, `-` thành khoảng trắng) làm mô tả tạm cho ảnh đơn và gallery; alt thật từ host vẫn được ưu tiên. Thêm lời nhắc vi/en ở trường Alt của cài đặt ảnh.
- Test: `test/media-attrs.test.ts` kiểm tra tên tệp, alt tường minh và fallback.

### EDITOR-6 — bảng lồng trong ô bảng

- Nguyên nhân: luật cấu trúc mặc định cho phép mọi loại con trong `tableCell`/`tableHeader`.
- Cách sửa: `canContain()` chặn đúng cặp `tableCell/tableHeader` → `table`; các khối plugin và nội dung hợp lệ khác không bị giới hạn thêm.
- Test: `test/v2-core.test.ts` kiểm tra `canContain()` và `fixTree()`.

### EDITOR-7 — ⌘A hai lần rồi gõ

- Nguyên nhân: `useCanvasKeys()` xử lý ⌘A và các phím xoá, nhưng không có nhánh ký tự thường khi `selection.ids` đang chứa các khối.
- Cách sửa: ký tự đầu tiên xoá các khối còn lại, thay khối đầu bằng đoạn văn chứa ký tự, đặt `editing` và caret sau ký tự; toàn bộ thao tác nằm trong một batch để hoàn tác một bước.
- Test: regression kiểm tra nhánh thay khối; logic store hiện hành đã có test batch/selection. Chưa có DOM keyboard harness trong repo để chạy thao tác thật.

### A11Y-5 — cấu trúc tiêu đề trong khung soạn

- Nguyên nhân: `DocTitle` dùng `h1.ecx-doc-title` để bọc trực tiếp `textarea`; h1 rỗng về mặt nội dung heading và làm trình đọc màn hình đọc sai cấu trúc.
- Cách sửa: đổi wrapper thành `div.ecx-doc-title`, giữ `textarea` với `aria-label` hiện có. Việc thêm h1 ẩn “Soạn bài” ở trang admin nằm ngoài repo editor và không được sửa trong lô này.
- Test: regression kiểm tra không còn h1 bọc textarea và vẫn giữ wrapper class.

## Kiểm tra đã chạy

- `npm run typecheck` — PASS.
- `npm test` — PASS: architecture check OK, 96/96 test.
- Không sửa `node_modules`, không đổi phiên bản gói, không commit và không phát hành.

## Chưa làm

- Không chạy E2E/browser nên chưa có xác nhận pageerror/axe bằng trình duyệt sau sửa; regression UI hiện là source invariant do repo chưa có DOM harness.
- `/Volumes/SSD-1/Code/ecomweb/core/ecomweb/tests/reports/w3-editor.md` không tồn tại khi đọc (lệnh `sed` trả `No such file or directory`); đã dùng mô tả lỗi tương ứng trong `53-ket-qua-test-dot-3.md` và `w3-a11y.md`.
- A11Y-5 phần trang admin ngoài iframe (`PostEditor` thêm h1 sr-only “Soạn bài”) thuộc repo core/admin, không nằm trong phạm vi repo này và không sửa.
