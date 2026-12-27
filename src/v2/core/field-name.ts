import { FORM_FIELD_NAME } from "@ecomcx/ecomweb-content";

/** Tên ô hợp lệ (khoá trong bài gửi) từ nhãn: bỏ dấu, chữ thường, gạch dưới. */
export function fieldNameFrom(label: string, taken: string[] = []): string {
  const base = label.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").replace(/^(\d)/, "f_$1").slice(0, 32) || "field";
  let name = FORM_FIELD_NAME.test(base) ? base : "field", n = 2;
  while (taken.includes(name)) name = `${base}_${n++}`;
  return name;
}
