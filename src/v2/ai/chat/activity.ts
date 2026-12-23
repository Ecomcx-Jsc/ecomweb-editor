/**
 * Chữ trạng thái khung chat bài viết (plan 78 mục 5): nói việc AI đang làm thật như Claude — "Đang xem bảng…", "Đang đổi màu cột Giá…",
 * "Đang viết đoạn mở đầu…". Trước lệnh đầu: đoán từ câu hỏi; khi trình soạn chạy lệnh: lấy từ chính lệnh đó. Trả khoá chữ + biến; đổi ra chữ bằng chatText().
 */
import type { ChatKey } from "./text";

export interface Activity { key: ChatKey; vars?: Record<string, string | number> }

const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replaceAll("đ", "d");

/** Đoán việc từ câu người dùng (trước khi có lệnh nào). */
export function guessActivity(message: string): Activity {
  const text = fold(message);
  if (/\b(tim nguon|nguon tin|tra cuu|nghien cuu|tim tren mang|kiem chung|research|search the web|sources?|verify|fact.?check)\b/.test(text)) return { key: "aiChat.stage_sources" };
  if (/\b(mo dau|mo bai|loi gioi thieu|doan dau|intro(duction)?|opening)\b/.test(text)) return { key: "aiChat.stage_intro" };
  if (/\b(bang|cot|dong|hang|o bang|don gia|gia(?! dinh| tri)|table|columns?|rows?|cells?|price)\b/.test(text)) return { key: "aiChat.stage_table" };
  if (/\b(viet|soan|bai viet|doan van|tom tat|ket bai|write|draft|rewrite|summar(y|ise|ize))\b/.test(text)) return { key: "aiChat.stage_writing" };
  if (/\b(mau|kieu|bo cuc|thiet ke|de nhin|dep|phong chu|co chu|nen|vien|color|colour|style|design|layout|font|theme)\b/.test(text)) return { key: "aiChat.stage_design" };
  if (/\b(danh sach|liet ke|list|bullets?)\b/.test(text)) return { key: "aiChat.stage_list" };
  return { key: "aiChat.stage_reading" };
}

/** Đoán đã lâu mà chưa có lệnh: đổi chữ để người dùng biết AI vẫn đang làm. */
export function waitingActivity(guess: Activity, elapsedMs: number): Activity {
  if (guess.key === "aiChat.stage_sources") return guess;
  if (elapsedMs >= 30_000) return { key: "aiChat.stage_slow" };
  if (elapsedMs >= 8_000) return { key: "aiChat.stage_planning" };
  return guess;
}

const str = (v: unknown, max = 48) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
/** Nhãn ô do AI gửi: dùng khi giống nhãn người đọc (có dấu cách / chữ hoa / dấu tiếng Việt), không dùng khoá thô ("density", "color.background"). */
const isLabel = (s: string) => !!s && !/^[a-z][\w.-]*$/.test(s);
const lowerFirst = (s: string) => (s.length > 1 && s[1] === s[1].toLowerCase() ? s[0].toLowerCase() + s.slice(1) : s);
const coloured = (v: unknown) => /colou?r|background|highlight|#[0-9a-f]{3}/i.test(JSON.stringify(v ?? ""));

/** Việc của một lệnh trình soạn ({op, …}) đang chạy. */
export function commandActivity(command: unknown): Activity {
  const c = (command && typeof command === "object" ? command : {}) as Record<string, unknown>;
  const op = typeof c.op === "string" ? c.op : "";
  const column = str(c.column);
  const named = column && !/^\d+$/.test(column) ? column : "";
  switch (op) {
    case "table.mark":
      if (!named) return { key: "aiChat.act_format_table" };
      return { key: coloured(c.marks) || coloured(c.rules) ? "aiChat.stage_column" : "aiChat.act_format_column", vars: { column: named } };
    case "table.add_column": { const name = str(c.header) || str(c.text); return name ? { key: "aiChat.act_add_column_named", vars: { column: name } } : { key: "aiChat.act_add_column" }; }
    case "table.rename_column": { const name = str(c.text); return name ? { key: "aiChat.act_rename_column", vars: { column: name } } : { key: "aiChat.act_format_table" }; }
    case "table.remove_column": return { key: "aiChat.act_remove_column" };
    case "table.add_row": return { key: "aiChat.act_add_row" };
    case "table.remove_row": return { key: "aiChat.act_remove_row" };
    case "table.set_cell": return { key: "aiChat.act_fill_cell" };
    case "table.merge": return { key: "aiChat.act_merge" };
    case "table.split": return { key: "aiChat.act_split" };
    case "table.header_row": return { key: "aiChat.act_header_row" };
    case "theme.color": return { key: "aiChat.act_theme_color" };
    case "block.set": {
      const label = str(c.label, 76);
      if (c.value === "center" && isLabel(label)) return { key: "aiChat.act_align_named", vars: { label: lowerFirst(label) } };
      const control = str(c.control) || str(c.key);
      return isLabel(control) ? { key: "aiChat.act_set", vars: { control: lowerFirst(control) } } : { key: "aiChat.act_style" }; }
    case "text.set": case "text.replace": return { key: "aiChat.act_text" };
    case "mark.apply": return { key: "aiChat.act_marks" };
    case "doc.write": case "section.write": {
      const heading = str(c.heading, 60);
      if (/\b(mo dau|mo bai|gioi thieu|intro(duction)?)\b/.test(fold(heading))) return { key: "aiChat.stage_intro" };
      if (heading) return { key: "aiChat.act_write_section", vars: { heading } };
      return { key: op === "doc.write" ? "aiChat.act_write_doc" : "aiChat.act_write_part" };
    }
    case "block.insert": case "block.content": return { key: "aiChat.act_insert" };
    case "block.remove": return { key: "aiChat.act_remove" };
    case "block.move": return { key: "aiChat.act_move" };
    case "block.duplicate": return { key: "aiChat.act_duplicate" };
    case "block.transform": return { key: "aiChat.act_transform" };
    default: return op.startsWith("list.") ? { key: "aiChat.act_list" } : { key: "aiChat.ops_applying" };
  }
}

/** Chữ trạng thái kết thúc bằng "…" → tách ra để vẽ chấm động. */
export function splitDots(text: string): { text: string; dots: boolean } {
  const m = /^(.*?)(…|\.\.\.)\s*$/s.exec(text);
  return m ? { text: m[1], dots: true } : { text, dots: false };
}
