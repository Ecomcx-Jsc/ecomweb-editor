import assert from "node:assert/strict";
import { test } from "node:test";
import { commandActivity, guessActivity, splitDots, waitingActivity } from "../src/v2/ai/chat/activity";
import { aiChat as enText } from "../src/locales/en/ai-chat";
import { aiChat as viText } from "../src/locales/vi/ai-chat";

const flat = (dict: Record<string, string>): Record<string, string> => Object.fromEntries(Object.entries(dict).map(([key, value]) => [`aiChat.${key}`, value]));
const vi = flat(viText), en = flat(enText);
const say = (a: { key: string; vars?: Record<string, string | number> }, dict = vi) =>
  dict[a.key].replace(/\{(\w+)\}/g, (_, k: string) => String(a.vars?.[k] ?? `{${k}}`));

test("trước lệnh đầu: đoán việc từ câu hỏi", () => {
  assert.equal(say(guessActivity("Làm cho bảng dễ nhìn hơn, thêm số lượng và đơn giá")), "Đang xem bảng…");
  assert.equal(say(guessActivity("Viết đoạn mở đầu hấp dẫn hơn")), "Đang viết đoạn mở đầu…");
  assert.equal(say(guessActivity("tìm nguồn cho số liệu này")), "Đang tìm nguồn…");
  assert.equal(say(guessActivity("đổi màu chữ tiêu đề cho đẹp")), "Đang thiết kế…");
  assert.equal(say(guessActivity("bài này ổn chưa?")), "Đang đọc nội dung…");
  assert.equal(guessActivity("ảnh gia đình").key, "aiChat.stage_reading");
});

test("chờ lâu: chữ đổi dần, không đứng yên một câu", () => {
  const g = guessActivity("làm bảng gọn hơn");
  assert.equal(waitingActivity(g, 2000), g);
  assert.equal(waitingActivity(g, 9000).key, "aiChat.stage_planning");
  assert.equal(waitingActivity(g, 31_000).key, "aiChat.stage_slow");
});

test("khi chạy lệnh: chữ lấy từ chính lệnh, không lộ tên lệnh / khoá thô", () => {
  assert.equal(say(commandActivity({ op: "table.mark", table: "t", column: "Giá", marks: { color: "#d92d20" } })), "Đang đổi màu cột Giá…");
  assert.equal(say(commandActivity({ op: "table.mark", column: "Giá", rules: [{ op: "gt", value: 100000, marks: { color: "green" } }] })), "Đang đổi màu cột Giá…");
  assert.equal(say(commandActivity({ op: "table.mark", column: 2, marks: { bold: true } })), "Đang định dạng bảng…");
  assert.equal(say(commandActivity({ op: "table.add_column", header: "Số lượng" })), "Đang thêm cột Số lượng…");
  assert.equal(say(commandActivity({ op: "table.rename_column", column: "Giá", text: "Đơn giá" })), "Đang đổi tên cột thành Đơn giá…");
  assert.equal(say(commandActivity({ op: "block.set", id: "t", control: "Độ thoáng ô", value: "roomy" })), "Đang đổi độ thoáng ô…");
  assert.equal(say(commandActivity({ op: "block.set", id: "t", control: "density", value: "roomy" })), "Đang chỉnh kiểu dáng…");
  assert.equal(say(commandActivity({ op: "section.write", heading: "Mở đầu", markdown: "…" })), "Đang viết đoạn mở đầu…");
  assert.equal(say(commandActivity({ op: "doc.write", heading: "Cách pha cà phê" })), "Đang viết phần “Cách pha cà phê”…");
  assert.equal(say(commandActivity({ op: "list.add_item", text: "x" })), "Đang sửa danh sách…");
  assert.equal(say(commandActivity({ op: "something.new" })), "Đang sửa bản nháp…");
  for (const op of ["block.insert", "block.remove", "block.move", "block.duplicate", "block.transform", "text.set", "mark.apply", "table.add_row", "table.remove_row", "table.remove_column", "table.set_cell", "table.merge", "table.split", "table.header_row"]) {
    const a = commandActivity({ op });
    assert.ok(vi[a.key] && en[a.key], a.key);
    assert.doesNotMatch(say(a), /[a-z]+\.[a-z_]+/);
  }
  assert.equal(say(commandActivity({ op: "block.set", control: "Độ thoáng ô" }), en), "Changing độ thoáng ô…");
});

test("chấm động: tách dấu … cuối câu", () => {
  assert.deepEqual(splitDots("Đang xem bảng…"), { text: "Đang xem bảng", dots: true });
  assert.deepEqual(splitDots("Bước 1/3 · Đang thêm dòng…"), { text: "Bước 1/3 · Đang thêm dòng", dots: true });
  assert.deepEqual(splitDots("AI tạm dừng vì bạn đang sửa."), { text: "AI tạm dừng vì bạn đang sửa.", dots: false });
});
