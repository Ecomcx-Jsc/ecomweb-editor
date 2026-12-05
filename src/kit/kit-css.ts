/**
 * CSS của bộ component dùng chung (@ecomcx/ecomweb-editor/kit). Tự gắn vào đúng document chứa component (cả iframe khung soạn),
 * không cần import file CSS. Màu / phông / bo góc lấy theo biến, ứng dụng nào cũng đặt được:
 *   --ecx-kit-* (riêng cho bộ này) → nếu không có thì --ecx-ed-* (màu của trình soạn / admin) → mặc định ECOMCX.
 * Chọn theo class đơn (độ ưu tiên 0,1,0) và tự đặt lại font / margin / appearance để CSS của theme (vd `button { … }`) không làm lệch.
 */
export const KIT_CSS = String.raw`
:is(.ek-btn, .ek-input, .ek-check, .ek-chip, .ek-spinner, .ek-field, .ek-status, .ek-surface, .ek-row, .ek-badge) {
  --_fg: var(--ecx-kit-fg, var(--ecx-ed-fg, #0f1e29));
  --_muted: var(--ecx-kit-muted, var(--ecx-ed-muted, #475561));
  --_panel: var(--ecx-kit-panel, var(--ecx-ed-panel, #fff));
  --_hover: var(--ecx-kit-hover, var(--ecx-ed-hover, #eceff2));
  --_line: var(--ecx-kit-line, var(--ecx-ed-line, #e2e6ea));
  --_line-strong: var(--ecx-kit-line-strong, var(--ecx-ed-line-strong, #c9d0d7));
  --_accent: var(--ecx-kit-accent, var(--ecx-ed-accent, #1a597b));
  --_accent-hover: var(--ecx-kit-accent-hover, var(--ecx-ed-accent-hover, #154a67));
  --_accent-soft: var(--ecx-kit-accent-soft, var(--ecx-ed-accent-soft, #e8f0f5));
  --_accent-fg: var(--ecx-kit-accent-fg, var(--ecx-ed-accent-fg, #fff));
  --_danger: var(--ecx-kit-danger, var(--ecx-ed-danger, #b42525));
  --_success: var(--ecx-kit-success, var(--ecx-ed-success, #1e7030));
  --_font: var(--ecx-kit-font, var(--ecx-ed-font, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif));
  --_shadow: var(--ecx-kit-shadow, var(--ecx-ed-shadow, 0 1px 2px rgb(14 40 58 / .06), 0 8px 24px -6px rgb(14 40 58 / .16)));
  --_radius: var(--ecx-kit-radius, 6px);
  box-sizing: border-box;
}
.ek-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 32px; margin: 0; padding: 4px 12px;
  border: 1px solid var(--_line-strong); border-radius: var(--_radius); background: var(--_panel); color: var(--_fg);
  font: 500 13px/1.3 var(--_font); letter-spacing: normal; text-transform: none; text-decoration: none; white-space: nowrap;
  box-shadow: none; appearance: none; cursor: pointer; transition: background-color .12s, border-color .12s, color .12s; }
.ek-btn:hover:not(:disabled) { background: var(--_hover); }
.ek-btn:disabled { opacity: .5; cursor: default; }
.ek-btn--primary, .ek-btn[aria-pressed="true"] { background: var(--_accent); border-color: var(--_accent); color: var(--_accent-fg); }
.ek-btn--primary:hover:not(:disabled), .ek-btn[aria-pressed="true"]:hover:not(:disabled) { background: var(--_accent-hover); border-color: var(--_accent-hover); }
.ek-btn--ghost { border-color: transparent; background: transparent; }
.ek-btn--danger { color: var(--_danger); }
.ek-btn--sm { min-height: 28px; padding: 2px 8px; font-size: 12px; }
.ek-btn--icon { width: 32px; padding: 0; }
.ek-btn--sm.ek-btn--icon { width: 28px; }
.ek-btn svg { width: 16px; height: 16px; flex: none; }
:is(.ek-btn, .ek-chip, .ek-input, .ek-check input):focus-visible { outline: 2px solid var(--_accent); outline-offset: 2px; }

.ek-input { display: block; width: 100%; min-width: 0; min-height: 32px; margin: 0; padding: 5px 10px;
  border: 1px solid var(--_line-strong); border-radius: var(--_radius); background: var(--_panel); color: var(--_fg);
  font: 13px/1.4 var(--_font); box-shadow: none; appearance: none; }
.ek-input[aria-invalid="true"] { border-color: var(--_danger); }
.ek-input::placeholder { color: var(--_muted); opacity: .8; }
.ek-input:focus { outline: none; border-color: var(--_accent); box-shadow: 0 0 0 3px color-mix(in srgb, var(--_accent) 18%, transparent); }
textarea.ek-input { min-height: 56px; resize: vertical; }
select.ek-input { padding-right: 28px; cursor: pointer; background-repeat: no-repeat; background-position: right 9px center; background-size: 10px;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 10 6'%3E%3Cpath d='M1 1l4 4 4-4' fill='none' stroke='%23667' stroke-width='1.6'/%3E%3C/svg%3E"); }

.ek-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; font: 12px/1.4 var(--_font); color: var(--_muted); }
.ek-field-label { font-weight: 600; color: var(--_fg); }
.ek-check { display: inline-flex; align-items: center; gap: 8px; font: 13px/1.4 var(--_font); color: var(--_fg); cursor: pointer; }
.ek-check input { width: 15px; height: 15px; margin: 0; accent-color: var(--_accent); }

.ek-chip { display: inline-flex; align-items: center; min-height: 26px; margin: 0; padding: 2px 10px; border: 1px solid var(--_line);
  border-radius: 999px; background: var(--_panel); color: var(--_fg); font: 12px/1.3 var(--_font); text-transform: none;
  box-shadow: none; appearance: none; cursor: pointer; }
.ek-chip:hover { border-color: var(--_accent); color: var(--_accent); }
.ek-chip[aria-pressed="true"] { border-color: var(--_accent); background: var(--_accent-soft); color: var(--_accent); }

.ek-badge { display: inline-flex; align-items: center; gap: 5px; min-height: 24px; padding: 1px 8px; border: 1px solid var(--ek-badge-color, var(--_line-strong));
  border-radius: var(--_radius); background: var(--_panel); color: var(--_fg); font: 600 12px/1.3 var(--_font); }

.ek-spinner { display: inline-block; width: 14px; height: 14px; flex: none; border: 2px solid color-mix(in srgb, currentColor 25%, transparent);
  border-top-color: currentColor; border-radius: 50%; animation: ek-spin .7s linear infinite; }
@keyframes ek-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .ek-spinner { animation-duration: 2.4s; } }

.ek-status { display: flex; align-items: center; gap: 8px; margin: 0; font: 13px/1.4 var(--_font); color: var(--_muted); }
.ek-status--error { color: var(--_danger); }
.ek-status--success { color: var(--_success); }
.ek-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.ek-row--end { justify-content: flex-end; }
.ek-row--stack { flex-direction: column; align-items: stretch; }
.ek-row > .ek-grow { flex: 1; width: auto; }
.ek-surface { padding: 12px; border: 1px solid var(--_line); border-radius: calc(var(--_radius) + 4px); background: var(--_panel); color: var(--_fg);
  box-shadow: var(--_shadow); font: 13px/1.45 var(--_font); }
`;

/** Biến màu / phông mà bộ component đọc (chép sang iframe để UI trong khung soạn cùng màu với trang ngoài). */
export const KIT_TOKENS = [
  "--ecx-ed-fg", "--ecx-ed-muted", "--ecx-ed-panel", "--ecx-ed-hover", "--ecx-ed-line", "--ecx-ed-line-strong", "--ecx-ed-accent",
  "--ecx-ed-accent-hover", "--ecx-ed-accent-soft", "--ecx-ed-accent-fg", "--ecx-ed-danger", "--ecx-ed-success", "--ecx-ed-font", "--ecx-ed-shadow",
  "--ecx-kit-fg", "--ecx-kit-muted", "--ecx-kit-panel", "--ecx-kit-hover", "--ecx-kit-line", "--ecx-kit-line-strong", "--ecx-kit-accent",
  "--ecx-kit-accent-hover", "--ecx-kit-accent-soft", "--ecx-kit-accent-fg", "--ecx-kit-danger", "--ecx-kit-success", "--ecx-kit-font",
  "--ecx-kit-shadow", "--ecx-kit-radius",
] as const;
