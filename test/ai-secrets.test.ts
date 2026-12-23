import assert from "node:assert/strict";
import { test } from "node:test";
import { defineBlock } from "@ecomcx/ecomweb-content";
import { makeBlock } from "../src/v2/core/model";
import { EditorStore } from "../src/v2/core/store";
import { contractRegistry } from "../src/v2/ai/contract";
import { aiControls } from "../src/v2/ai/commands";
import { aiSafeAttrs, secretName } from "../src/v2/ai/controls";
import { aiOutline } from "../src/v2/ai/outline";
import { registerBlockPanel } from "../src/shared/panel-store";

const HIDDEN = "gia-tri-bi-mat";
// Tên thật hay gặp ở mọi loại plugin; plugin không khai gì cả
const SECRETS: Record<string, string[]> = {
  "bản đồ": ["apiKey", "mapsApiKey", "google_api_key"], "thanh toán": ["secretKey", "checksumKey", "webhookSecret", "merchantPassword", "clientSecret", "merchant_key", "vnp_HashSecret"],
  "email, SMS": ["smtpPassword", "smtp_pass", "authToken"], "mạng xã hội": ["accessToken", "refresh_token", "pageAccessToken"],
  "chat, AI": ["openaiKeyApiKey", "botToken"], "lưu trữ, sao lưu": ["accessKey", "privateKey", "encryptionKey", "serviceAccountKey"],
  "bản quyền": ["licenseKey", "licenceKey"], "nội dung có khoá": ["password", "contentPassword", "passphrase"], "bảo mật": ["otp", "recoveryTokens"], "biểu mẫu, webhook": ["signingKey", "credentials"],
};
const NORMAL = ["title", "keyword", "focusKeyword", "keyboard", "monkey", "passenger", "passport", "compass", "description", "authorName", "secretary", "tokenize", "publicNote", "layoutKey", "key", "primaryKey"];

test("tên bí mật được nhận ra ở mọi loại plugin, tên thường thì không", () => {
  for (const [kind, names] of Object.entries(SECRETS)) for (const name of names) assert.ok(secretName(name), `${kind}: ${name}`);
  for (const name of NORMAL) assert.ok(!secretName(name), name);
});

test("giá trị bí mật của khối, dù khai cờ, quên khai hay nằm sâu bên trong, không vào phần gửi AI", () => {
  const registry = contractRegistry();
  registry.registerDefinition(defineBlock({ name: "acme/widget", title: "Tiện ích lạ", content: "none", attributes: {
    title: { type: "string", role: "label", label: "Tiêu đề", default: "" },
    apiKey: { type: "string", label: "Khoá bản đồ", default: "" },
    branch: { type: "string", role: "secret", label: "Mã nội bộ", default: "" },
    accounts: { type: "json", fields: { name: { type: "string", role: "label" }, note: { type: "string", role: "secret" } } },
    config: { type: "json" },
    showToken: { type: "boolean", label: "Hiện mã", default: false },
    maxTokens: { type: "number", label: "Số từ", default: 0 },
    password: { type: "string", role: "label", label: "Chữ của ô mật khẩu", default: "" },
  } }) as never);
  registerBlockPanel({ owner: "acme", id: "p", title: "Thêm", blocks: ["acme/widget"], attributes: { crmToken: { default: "" }, tint: { default: "" } }, render: () => null } as never);
  const attrs = { title: "Bản đồ quán", apiKey: HIDDEN, branch: HIDDEN, accounts: [{ name: "Cơ sở 1", note: HIDDEN, access_token: HIDDEN }], config: { zoom: 3, auth: { clientSecret: HIDDEN } },
    showToken: true, maxTokens: 500, password: "Nhập mật khẩu", crmToken: HIDDEN, tint: "ấm" };
  const store = new EditorStore({ blocks: [{ ...makeBlock("acme/widget", attrs), id: "w" }] });
  const sent = JSON.stringify(aiSafeAttrs(registry, "acme/widget", attrs)) + aiOutline(store, registry, { lang: "vi", message: "đổi khối này", selection: ["w"] });
  assert.ok(!sent.includes(HIDDEN), sent);
  for (const kept of ["Bản đồ quán", "Cơ sở 1", "Nhập mật khẩu", "ấm", "500"]) assert.ok(sent.includes(kept), kept);
  const keys = aiControls(registry, "acme/widget").map((c) => c.key);
  for (const key of ["apiKey", "branch", "crmToken"]) assert.ok(!keys.includes(key), key);
  for (const key of ["title", "showToken", "maxTokens", "password", "tint"]) assert.ok(keys.includes(key), key);
});

test("mọi tên bí mật × mọi chỗ plugin có thể cất: không giá trị nào lọt", () => {
  const registry = contractRegistry();
  registry.registerDefinition(defineBlock({ name: "acme/any", title: "Bất kỳ", content: "none", attributes: { title: { type: "string", role: "label", default: "" }, data: { type: "json" } } }) as never);
  let checked = 0;
  for (const name of Object.values(SECRETS).flat()) for (const shape of [
    { [name]: HIDDEN }, { data: { [name]: HIDDEN } }, { data: [{ [name]: HIDDEN }] }, { data: { a: { b: [{ [name]: HIDDEN }] } } }, { data: { [name]: [HIDDEN] } }, { data: { [name]: { value: HIDDEN } } },
  ]) {
    const attrs = { title: "Giữ lại", ...shape };
    const store = new EditorStore({ blocks: [{ ...makeBlock("acme/any", attrs), id: "x" }] });
    const sent = JSON.stringify(aiSafeAttrs(registry, "acme/any", attrs)) + aiOutline(store, registry, { selection: ["x"] });
    assert.ok(!sent.includes(HIDDEN), `${name}: ${JSON.stringify(shape)}`);
    assert.ok(sent.includes("Giữ lại"));
    checked++;
  }
  assert.ok(checked > 150);
});
