import assert from "node:assert/strict";
import { test } from "node:test";
import { CONTENT_VERSION, isSafeUrl, normalizeContent } from "@ecomcx/ecomweb-content";
import { docFromBlocks, type BNode } from "../src/v2/core/model";
import { EditorStore } from "../src/v2/core/store";
import { BlockTypeRegistry, templateBlock } from "../src/v2/core/registry";
import { registerCoreBlocks } from "../src/v2/blocks";
import { labelsV2 } from "../src/v2/labels";
import { runAiOps } from "../src/v2/ai/run-ops";
import { designCatalog } from "../src/v2/ai/chat/catalog";

const setup = (lang = "vi") => {
  const registry = new BlockTypeRegistry(), labels = labelsV2(lang);
  registerCoreBlocks(registry, labels);
  const store = new EditorStore({ blocks: [] });
  return { registry, store, run: (ops: unknown[]) => runAiOps({ store, registry, labels, colors: {} } as never, ops as never), blocks: () => store.getState().docs.root.blocks as any[] };
};
const all = (b: any): any[] => [b, ...(b.content ?? []).flatMap(all)];
const words = (b: any) => all(b).flatMap((n) => [n.attrs.title, n.attrs.text, (n.inline ?? []).map((x: any) => x.text).join("")]).filter(Boolean);
const TEMPLATES: Record<string, string[]> = { carousel: ["split", "cards", "logos"], cover: ["center", "left", "card"], form: ["contact", "signup", "booking"], popup: ["notice", "signup", "offer"] };

test("every template is a valid block with sample content, in vi and en", () => {
  for (const lang of ["vi", "en"]) {
    const { registry } = setup(lang);
    for (const [type, ids] of Object.entries(TEMPLATES)) {
      const list = registry.get(type)!.layouts!.filter((l) => l.create);
      assert.deepEqual(list.map((l) => l.id), ids, type);
      for (const l of list) {
        const b = templateBlock(l) as BNode;
        const norm = normalizeContent({ version: CONTENT_VERSION, blocks: [{ type: "richtext", data: docFromBlocks([b]) }] });
        assert.deepEqual(norm.issues, [], `${lang} ${type}/${l.id}`);
        assert.ok(all(b).some((n) => n.type === type), `${type}/${l.id} holds its own block`);
        assert.equal(new Set(all(b).map((n) => n.id)).size, all(b).length, "ids are unique");
        for (const n of all(b)) if (n.attrs.src) assert.ok(isSafeUrl(n.attrs.src));
        for (const n of all(b)) assert.ok(n.attrs.href === undefined, "a sample never links to nowhere");
        if (lang === "en") assert.doesNotMatch(words(b).join(" "), /[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i);
      }
    }
    const fields = all(templateBlock(registry.get("form")!.layouts!.find((l) => l.id === "booking")!)).filter((n) => n.type === "formField");
    assert.deepEqual(fields.map((f) => f.attrs.kind), ["text", "tel", "date", "select", "textarea"]);
  }
});

test("the assistant names a template and sends only the words and pictures", async () => {
  const { run, blocks } = setup();
  const src = "/uploads/a.webp";
  const r = await run([
    { op: "block.insert", type: "cover", preset: "left", to: "end", src, alt: "Phòng khám", eyebrow: "Nha khoa", title: "Khám răng cho cả nhà", text: "Đặt lịch trước, tới là khám.", buttons: [{ text: "Đặt lịch", href: "/dat-lich" }], attrs: { align: "full" } },
    { op: "block.insert", type: "carousel", preset: "cards", to: "end", items: [{ title: "Trẻ em", text: "Khám nhẹ nhàng.", src, alt: "Bé khám răng" }, { title: "Người lớn", text: "Kiểm tra định kỳ.", button: "Xem thêm", href: "/nguoi-lon" }] },
    { op: "block.insert", type: "form", preset: "booking", to: "end", title: "Đặt lịch khám", submitText: "Gửi" },
    { op: "block.insert", type: "group", to: "end", children: [{ type: "form", preset: "signup", title: "Nhận tin" }] },
    { op: "block.insert", type: "imageOverlay", preset: "corner", to: "end", attrs: { src, alt: "Phòng riêng", title: "Phòng riêng" } },
  ]);
  assert.deepEqual(r.results?.map((x) => [x.reason ?? "ok", (x as any).warnings ?? []]), Array(5).fill(["ok", []]));
  const [cover, slides, form, nested, overlay] = blocks();
  assert.equal(cover.type, "cover");
  assert.deepEqual([cover.attrs.src, cover.attrs.align, cover.attrs.contentAlign], [src, "full", "bottom"]);
  assert.deepEqual(words(cover), ["Nha khoa", "Khám răng cho cả nhà", "Đặt lịch trước, tới là khám.", "Đặt lịch"]);
  assert.equal(all(cover).find((n) => n.type === "button").attrs.href, "/dat-lich");
  assert.equal(slides.content.length, 2);
  assert.deepEqual([slides.attrs.slidesPerView, slides.attrs.slidesMobile], [3, 1]);
  assert.equal(all(slides.content[0]).filter((n) => n.type === "image").length, 1);
  assert.equal(all(slides.content[1]).filter((n) => n.type === "image").length, 0, "no picture given: no sample picture");
  assert.match(JSON.stringify(slides.content[1]), /\/nguoi-lon/);
  assert.equal(all(form).find((n) => n.type === "form").attrs.submitText, "Gửi");
  assert.deepEqual(all(nested).filter((n) => n.type === "formField").map((n) => n.attrs.kind), ["email"]);
  assert.deepEqual([overlay.attrs.vAlign, overlay.attrs.title], ["bottom", "Phòng riêng"]);
});

test("what the assistant does not say is left out, never filled with sample facts", async () => {
  const { run, blocks } = setup();
  await run([{ op: "block.insert", type: "cover", preset: "center", to: "end", title: "Chỉ có tiêu đề" }, { op: "block.insert", type: "popup", preset: "offer", to: "end", title: "Ưu đãi" }]);
  assert.deepEqual(words(blocks()[0]), ["Chỉ có tiêu đề"]);
  assert.equal(blocks()[0].attrs.src, undefined);
  assert.equal(blocks()[0].attrs.opacity, 100, "white words need a solid background when there is no picture");
  assert.deepEqual(words(blocks()[1]), ["Ưu đãi"]);
});

test("an unknown template is refused with the names that exist", async () => {
  const { run, blocks } = setup();
  const r = await run([{ op: "block.insert", type: "cover", preset: "nope", to: "end", title: "A" }]);
  assert.match(r.results![0].reason!, /center.*left.*card/);
  assert.equal(blocks().length, 0);
});

test("a template never replaces the content of a block that already exists", async () => {
  const { run, blocks, registry } = setup();
  await run([{ op: "block.insert", type: "cover", to: "end", children: [{ type: "heading", text: "Chữ của chủ web" }] }]);
  const r = await run([{ op: "layout", id: blocks()[0].id, name: "center" }]);
  assert.ok(r.results![0].reason);
  assert.deepEqual(words(blocks()[0]), ["Chữ của chủ web"]);
  const spec = designCatalog("vi").blocks.find((b) => b.name === "carousel")!;
  assert.deepEqual(spec.layouts.map((l) => l.name), ["s1", "s2", "s3"]);
  assert.deepEqual(spec.presets?.map((l) => l.name), ["split", "cards", "logos"]);
  assert.ok(registry.get("imageOverlay")!.layouts!.every((l) => !l.create));
});

test("ready-made buttons are in the inserter", () => {
  const { registry } = setup();
  const made = registry.get("buttons")!.variations!.map((v) => v.create!());
  assert.deepEqual(made.map((b) => b.content!.map((x) => x.attrs.variant)), [["primary", "outline"], ["primary"], ["outline"]]);
  assert.deepEqual(made.slice(1).map((b) => b.content![0].attrs.icon), ["arrow-right", "arrow-right"]);
});
