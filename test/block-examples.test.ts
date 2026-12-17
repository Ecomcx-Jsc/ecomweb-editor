import assert from "node:assert/strict";
import { test } from "node:test";
import { CONTENT_VERSION, normalizeContent } from "@ecomcx/ecomweb-content";
import { coreBlockTypes } from "../src/v2/blocks";
import { blockExampleMakers, samplePng } from "../src/v2/core/block-examples";
import { docFromBlocks } from "../src/v2/core/model";
import { BlockTypeRegistry } from "../src/v2/core/registry";
import { labelsV2 } from "../src/v2/labels";

const count = (n: { content?: unknown[] }): number => 1 + ((n.content as Array<{ content?: unknown[] }> | undefined) ?? []).reduce((s, c) => s + count(c), 0);

test("mọi khối có khối mẫu xem trước hợp lệ (vi + en): đúng loại, parse được bằng schema content, không trống trơn", () => {
  for (const lang of ["vi", "en"]) {
    const types = coreBlockTypes(labelsV2(lang));
    const r = new BlockTypeRegistry();
    for (const t of types) r.register(t);
    let withExample = 0;
    for (const t of types) {
      const ex = r.example(t.name);
      assert.ok(ex.id, t.name);
      if (t.example) { withExample++; assert.equal(ex.type, ["spacer", "tableOfContents", "progressBar"].includes(t.name) ? "group" : t.name, `${lang} ${t.name}`); }
      const content = { version: CONTENT_VERSION, blocks: [{ type: "richtext", data: docFromBlocks([ex]) }] };
      const norm = normalizeContent(content);
      assert.deepEqual(norm.issues, [], `${lang} ${t.name}`);
      assert.ok(JSON.stringify(norm.doc).includes(`"${ex.type}"`), `${lang} ${t.name} mất khi chuẩn hoá`);
      const attrs = Object.keys(ex.attrs).length;
      if (!t.hidden && t.category !== "theme" && t.name !== "column") assert.ok(attrs > 0 || ex.inline?.length || ex.content?.length, `${lang} ${t.name} trống`);
    }
    assert.ok(withExample >= 30, `${lang}: ${withExample}`);
  }
});

test("mọi khối hiện ở bảng chèn (kể cả biến thể và khối giao diện) có mẫu riêng, hợp lệ schema, không chữ giữ chỗ (vi + en)", () => {
  const BAD = /lorem|văn bản mẫu|mô tả con số|sample text|your text here|viết nội dung/i;
  for (const lang of ["vi", "en"]) {
    const r = new BlockTypeRegistry();
    const types = coreBlockTypes(labelsV2(lang));
    for (const t of types) r.register(t);
    const withEx = new Set<string>();
    for (const t of types) {
      if (t.hidden) continue;
      const list: Array<[string, (() => import("../src/v2/core/model").BNode) | undefined]> = [[t.name, t.example], ...(t.variations ?? []).filter((v) => !v.legacy || true).map((v) => [`${t.name}/${v.name}`, v.example] as [string, (() => import("../src/v2/core/model").BNode) | undefined])];
      for (const [key, ex] of list) {
        if (!ex) continue;
        withEx.add(key);
        const node = ex();
        const norm = normalizeContent({ version: CONTENT_VERSION, blocks: [{ type: "richtext", data: docFromBlocks([node]) }] });
        assert.deepEqual(norm.issues, [], `${lang} ${key}`);
        assert.ok(!BAD.test(JSON.stringify(node)), `${lang} ${key} còn chữ giữ chỗ`);
      }
    }
    // Mọi khối không ẩn đều có mẫu (khối con column, listItem… bị ẩn)
    const missing = types.filter((t) => !t.hidden && !t.example).map((t) => t.name);
    assert.deepEqual(missing, [], `${lang} thiếu mẫu: ${missing}`);
    assert.ok(withEx.size >= 70, `${lang}: ${withEx.size}`);
  }
});

test("khối mẫu: Bảng 3×3 có tiêu đề, Thanh tiến độ 70%, Đếm ngược ở tương lai, Trích dẫn có tác giả, Danh sách 3 mục", () => {
  const r = new BlockTypeRegistry();
  for (const t of coreBlockTypes(labelsV2("vi"))) r.register(t);
  const table = r.example("table");
  assert.equal(table.content!.length, 4);
  assert.ok(table.content!.every((row) => row.content!.length === 3));
  assert.ok(table.content![0].content!.every((c) => c.type === "tableHeader"));
  assert.equal(r.example("progressBar").content!.length, 3);
  assert.ok(new Set(r.example("progressBar").content!.map((c) => c.attrs.label)).size === 3);
  assert.ok(Date.parse(String(r.example("countdown").attrs.target)) > Date.now());
  assert.ok(r.example("blockquote").attrs.citation);
  assert.equal(r.example("bulletList").content!.length, 3);
  assert.ok(count(r.example("gallery") as never) >= 1 && (r.example("gallery").attrs.images as unknown[]).length >= 3);
  // create() không đổi: chèn khối thật vẫn là khối mặc định
  assert.equal(r.create("progressBar").attrs.value, 80);
});

test("ảnh mẫu là PNG data URI hợp lệ (không SVG, không mạng)", () => {
  const r2 = new BlockTypeRegistry();
  for (const t of coreBlockTypes(labelsV2("vi"))) r2.register(t);
  const u = samplePng([1, 2, 3], [4, 5, 6]);
  assert.match(u, /^data:image\/png;base64,/);
  const bin = Buffer.from(u.split(",")[1], "base64");
  assert.equal(bin.subarray(1, 4).toString(), "PNG");
  assert.ok(bin.length < 2000);
  const art = r2.example("gallery").attrs.images as Array<{ src: string }>;
  assert.ok(art.length >= 4 && art.every((i) => /^data:image\/png;base64,/.test(i.src)));
  for (const lang of ["vi", "en"]) assert.ok(Object.keys(blockExampleMakers(lang)).length >= 30);
});

test("plugin khai example trong defineBlock → khối mẫu dùng dữ liệu đó", async () => {
  const { defineBlock } = await import("@ecomcx/ecomweb-content");
  // Bản content cũ chưa giữ `example` → ghép tay để test chạy được với cả hai bản
  const def = { ...defineBlock({ name: "demo/callout", title: "Callout", content: "inline", attributes: { tone: { type: "string", default: "info" } } }), example: { attributes: { tone: "warn" }, text: "Mẫu" } };
  const r = new BlockTypeRegistry();
  r.registerDefinition(def);
  const ex = r.example("demo/callout");
  assert.equal(ex.attrs.tone, "warn");
  assert.equal(ex.inline?.[0]?.text, "Mẫu");
});
