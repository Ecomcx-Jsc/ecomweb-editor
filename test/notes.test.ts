import assert from "node:assert/strict";
import { test } from "node:test";
import { cloneBlock, makeBlock, type BNode } from "../src/v2/core/model";
import { followNote, placeNote, type NoteAnchor, type NotePlace } from "../src/v2/core/notes";

const p = (t: string, id?: string): BNode => ({ ...makeBlock("paragraph", {}, t), ...(id ? { id } : {}) });
const img = (src: string) => makeBlock("image", { src });
const at = (list: BNode[], id: string, word: string) => { const t = list.find((b) => b.id === id)!.inline!.map((n) => n.text).join(""), from = t.indexOf(word); return placeNote(list, { id, from, to: from + word.length }, "")!; };
const load = (anchor: NoteAnchor): NotePlace => ({ anchor, found: false, from: 0, to: 0 });
const again = (list: BNode[]) => list.map((b) => cloneBlock(b)); // nạp lại bài: mã khối mới

test("sửa chữ trong bài: góp ý bám theo đoạn của nó", () => {
  const a = p("Mở cửa từ 7 giờ sáng mỗi ngày", "a");
  let n = at([a], "a", "7 giờ sáng");
  n = followNote([p("Quán mở cửa từ 7 giờ sáng mỗi ngày", "a")], n);
  assert.equal(n.anchor.quote, "7 giờ sáng");
  n = followNote([p("Quán mở cửa từ 8 giờ sáng mỗi ngày", "a")], n);
  assert.equal(n.anchor.quote, "8 giờ sáng");
  n = followNote([p("mới", "x"), p("Quán mở cửa từ 8 giờ sáng", "a")], n);
  assert.deepEqual([n.id, n.anchor.order, n.anchor.quote], ["a", 1, "8 giờ sáng"]);
});

test("xoá đoạn được góp ý: không nhảy sang chữ trùng ở chỗ khác, hoàn tác thì về lại", () => {
  const list = [p("Buổi sáng quán vắng", "a"), p("Nên đến lúc sáng sớm", "b")];
  const n = at(list, "a", "sáng");
  const gone = followNote([p("Buổi quán vắng", "a"), list[1]], n);
  assert.equal(gone.found, false);
  const back = followNote(list, gone);
  assert.deepEqual([back.found, back.id, back.anchor.quote], [true, "a", "sáng"]);
  const lostBlock = followNote([list[1]], n);
  assert.equal(lostBlock.found, false);
});

test("tách đoạn: góp ý theo phần chữ sang khối mới", () => {
  const n = at([p("Câu đầu tiên. Câu thứ hai cần xem lại nguồn.", "a")], "a", "cần xem lại nguồn");
  const now = followNote([p("Câu đầu tiên. ", "a"), p("Câu thứ hai cần xem lại nguồn.", "b")], n);
  assert.deepEqual([now.id, now.anchor.quote], ["b", "cần xem lại nguồn"]);
});

test("nạp lại bài: tìm đúng chỗ dù mã khối đổi, có chữ trùng, có đoạn chèn thêm", () => {
  const list = [p("Giá 50.000đ một ly"), p("Giá 50.000đ một bánh"), img("a.jpg")];
  const { anchor } = at(list, list[1].id, "50.000đ");
  const next = [p("mới"), ...again(list)];
  const n = followNote(next, load(anchor));
  assert.deepEqual([n.id, n.anchor.quote], [next[2].id, "50.000đ"]);
  // Đoạn đó đã được viết lại từ nơi khác: nhận theo chữ đứng quanh nó
  const other = followNote([p("Giá 50.000đ một ly"), p("Giá từ 45.000đ một bánh")], load({ ...anchor, before: "Giá ", after: " một bánh" }));
  assert.equal(other.anchor.quote, "từ 45.000đ");
});

test("góp ý cả khối: đổi ảnh vẫn bám, xoá ảnh thì không nhảy sang ảnh kế bên, kể cả sau khi lưu", () => {
  const list = [img("a.jpg"), img("b.jpg")];
  const n = placeNote(list, { id: list[0].id }, "Hình ảnh")!;
  assert.equal(n.anchor.quote, "Hình ảnh");
  assert.equal(followNote([{ ...list[0], attrs: { src: "c.jpg" } }, list[1]], n).found, true);
  const gone = followNote([list[1]], n);
  assert.equal(gone.found, false);
  assert.equal(followNote(again([list[1]]), load({ ...gone.anchor, lost: true })).found, false);
  assert.equal(followNote(again(list), load({ ...n.anchor, lost: true })).found, true);
  assert.equal(followNote(again([{ ...list[0], attrs: { src: "c.jpg" } }]), load(n.anchor)).found, true);
});

test("đoạn chữ không bôi đen = cả đoạn; đoạn trống = cả khối", () => {
  const list = [p("Cả đoạn này"), p("")];
  assert.equal(placeNote(list, { id: list[0].id }, "Đoạn văn")!.anchor.quote, "Cả đoạn này");
  assert.equal(placeNote(list, { id: list[1].id }, "Đoạn văn")!.anchor.from, undefined);
});
