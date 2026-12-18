import { Monitor, Smartphone, Tablet } from "lucide-react";
import { useEditor } from "../context";
import { useMsgs } from "../i18n";
import { rovingKeys } from "./roving";
import { slideTabs } from "./sliding-tabs";
import { cx, type Icon } from "./style-controls";
import type { UiDevice } from "./device-logic";

const ITEMS: Array<[UiDevice, Icon, "desktop" | "tablet" | "mobile"]> = [["desktop", Monitor, "desktop"], ["tablet", Tablet, "tablet"], ["mobile", Smartphone, "mobile"]];

const SHORT = { desktop: "deviceDesktop", tablet: "deviceTablet", mobile: "deviceMobile" } as const;

/** Một bộ chọn khổ màn hình dính ở đầu mỗi tab: mọi hàng sửa giá trị của khổ này; dùng chung `ui.device` với khung soạn và thanh trên. */
export function DeviceBar() {
  const { ui } = useEditor();
  const t = useMsgs("controls");
  return (
    <div ref={slideTabs} className="ecx-devbar" role="radiogroup" aria-label={t.device} onKeyDown={rovingKeys}>
      {ITEMS.map(([d, I, k]) => (
        <button key={d} type="button" role="radio" aria-checked={ui.device === d} tabIndex={ui.device === d ? 0 : -1} title={t[k]} aria-label={t[k]} className={cx(ui.device === d && "is-active")} onClick={() => ui.setDevice(d)}>
          <I className="ecx-icon" /><span>{t[SHORT[k]]}</span>
        </button>
      ))}
    </div>
  );
}
