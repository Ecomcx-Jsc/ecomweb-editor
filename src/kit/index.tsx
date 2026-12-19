/**
 * Bộ component giao diện dùng chung (@ecomcx/ecomweb-editor/kit): nút, ô nhập, chọn, hộp kiểm, chip, nhãn, vòng chờ, hộp nổi.
 * Chỉ cần React — dùng được trong mọi dự án, cả trong iframe (CSS tự gắn vào document chứa component).
 * Giao diện theo biến --ecx-kit-* / --ecx-ed-* (xem kit-css.ts): ứng dụng đặt biến là các component theo màu, phông của ứng dụng.
 */
import { forwardRef, useCallback, type ButtonHTMLAttributes, type HTMLAttributes, type InputHTMLAttributes, type ReactNode, type Ref,
  type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { KIT_CSS, KIT_TOKENS } from "./kit-css";

export { KIT_CSS, KIT_TOKENS };

const cx = (...c: unknown[]) => c.filter((x): x is string => typeof x === "string" && x !== "").join(" ");
const injected = new WeakSet<Document>();

/** Gắn CSS của bộ component vào document (một lần; đặt đầu <head> để CSS của ứng dụng ghi đè được). Component tự gọi. */
export function ensureKitStyles(doc: Document) {
  if (injected.has(doc)) return;
  injected.add(doc);
  if (doc.querySelector("style[data-ecx-kit]")) return;
  const style = doc.createElement("style");
  style.setAttribute("data-ecx-kit", "");
  style.textContent = KIT_CSS;
  (doc.head ?? doc.documentElement).prepend(style);
}

/**
 * Chép giá trị biến giao diện (đã tính) từ một phần tử sang phần tử khác — vd từ khung iframe (nằm trong ứng dụng) vào <html> của iframe,
 * để component bên trong iframe cùng màu với ứng dụng. Gọi lại khi ứng dụng đổi giao diện sáng / tối.
 */
export function copyKitTokens(from: Element, to: HTMLElement, names: readonly string[] = KIT_TOKENS) {
  const style = getComputedStyle(from);
  for (const name of names) {
    const value = style.getPropertyValue(name).trim();
    if (value) to.style.setProperty(name, value);
    else to.style.removeProperty(name);
  }
}

function useKitRef<T extends Element>(ref: Ref<T> | undefined) {
  return useCallback((node: T | null) => {
    if (node) ensureKitStyles(node.ownerDocument);
    if (typeof ref === "function") ref(node);
    else if (ref) (ref as { current: T | null }).current = node;
  }, [ref]);
}

export type ButtonVariant = "default" | "primary" | "ghost" | "danger";
export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: "md" | "sm";
  /** Đang chạy: hiện vòng chờ thay biểu tượng và khoá nút. */
  busy?: boolean;
  icon?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button({ variant = "default", size = "md", busy, icon, className, children, type = "button", disabled, ...rest }, ref) {
  return (
    <button ref={useKitRef(ref)} type={type} disabled={disabled || busy} aria-busy={busy || undefined}
      className={cx("ek-btn", variant !== "default" && `ek-btn--${variant}`, size === "sm" && "ek-btn--sm", className)} {...rest}>
      {busy ? <Spinner /> : icon}{children}
    </button>
  );
});

/** Nút chỉ có biểu tượng: bắt buộc `label` (đọc màn hình + chú thích khi rê chuột). */
export const IconButton = forwardRef<HTMLButtonElement, Omit<ButtonProps, "icon"> & { label: string }>(function IconButton({ label, className, children, ...rest }, ref) {
  return <Button ref={ref} aria-label={label} title={label} className={cx("ek-btn--icon", className)} {...rest}>{children}</Button>;
});

export const TextInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function TextInput({ className, type = "text", ...rest }, ref) {
  return <input ref={useKitRef(ref)} type={type} className={cx("ek-input", className)} {...rest} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...rest }, ref) {
  return <textarea ref={useKitRef(ref)} className={cx("ek-input", className)} {...rest} />;
});

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> { options?: ReadonlyArray<{ value: string; label: string }> }
export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select({ className, options, children, ...rest }, ref) {
  return (
    <select ref={useKitRef(ref)} className={cx("ek-input", className)} {...rest}>
      {options?.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}{children}
    </select>
  );
});

export const Checkbox = forwardRef<HTMLInputElement, Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & { label: ReactNode; "data-ecx-key"?: string }>(function Checkbox({ label, className, "data-ecx-key": ecxKey, ...rest }, ref) {
  return <label className={cx("ek-check", className)} data-ecx-key={ecxKey}><input ref={useKitRef(ref)} type="checkbox" {...rest} />{label}</label>;
});

/** Ô có nhãn phía trên (và gợi ý phía dưới): bọc một TextInput / Textarea / Select. */
export function Field({ label, hint, className, children, "data-ecx-key": ecxKey }: { label: ReactNode; hint?: ReactNode; className?: string; children: ReactNode; "data-ecx-key"?: string }) {
  return <label ref={useKitRef<HTMLLabelElement>(undefined)} className={cx("ek-field", className)} data-ecx-key={ecxKey}><span className="ek-field-label">{label}</span>{children}{hint && <span>{hint}</span>}</label>;
}

/** Gợi ý chọn nhanh (bấm để điền / chạy). `pressed` = đang chọn. */
export const Chip = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { pressed?: boolean }>(function Chip({ className, pressed, type = "button", ...rest }, ref) {
  return <button ref={useKitRef(ref)} type={type} aria-pressed={pressed} className={cx("ek-chip", className)} {...rest} />;
});

/** Nhãn trạng thái nhỏ; `color` = màu viền (vd màu của loại thay đổi). */
export function Badge({ color, className, style, ...rest }: HTMLAttributes<HTMLSpanElement> & { color?: string }) {
  return <span ref={useKitRef<HTMLSpanElement>(undefined)} className={cx("ek-badge", className)} style={color ? { ...style, ["--ek-badge-color" as string]: color } : style} {...rest} />;
}

export function Spinner({ label, className }: { label?: string; className?: string }) {
  return <span ref={useKitRef<HTMLSpanElement>(undefined)} className={cx("ek-spinner", className)} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true} />;
}

/** Dòng trạng thái (đang chạy / lỗi / xong) — có vòng chờ khi `busy`. Lỗi đọc ngay cho trình đọc màn hình. */
export function Status({ tone = "info", busy, className, children }: { tone?: "info" | "error" | "success"; busy?: boolean; className?: string; children: ReactNode }) {
  return (
    <p ref={useKitRef<HTMLParagraphElement>(undefined)} role={tone === "error" ? "alert" : "status"} className={cx("ek-status", tone !== "info" && `ek-status--${tone}`, className)}>
      {busy && <Spinner />}{children}
    </p>
  );
}

/** Hàng nút / ô: `end` = dồn phải (nút hành động), `stack` = xếp dọc. Con có class "ek-grow" chiếm phần còn lại. */
export function Row({ end, stack, className, ...rest }: HTMLAttributes<HTMLDivElement> & { end?: boolean; stack?: boolean }) {
  return <div ref={useKitRef<HTMLDivElement>(undefined)} className={cx("ek-row", end && "ek-row--end", stack && "ek-row--stack", className)} {...rest} />;
}

/** Hộp nổi (popover, hộp AI): nền, viền, bóng theo giao diện. */
export const Surface = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(function Surface({ className, ...rest }, ref) {
  return <div ref={useKitRef(ref)} className={cx("ek-surface", className)} {...rest} />;
});
