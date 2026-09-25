import { el } from "@/lib/dom";
import { t } from "@/lib/i18n";
import { TraceSettings } from "@/views/trace-engine";
import * as Engine from "@/views/trace-engine";
import * as CalibrateGrid from "@/components/calibrate-grid";
import type { TraceActions } from "./trace-toolbar";

export function renderTraceSetupMenu(settings: TraceSettings, actions: TraceActions, isImage?: boolean) {
  const controls = CalibrateGrid.renderCalibrateControls(settings, actions.refresh, actions.resetCorners, () => {
    Engine.saveSettings();
    actions.refresh();
  }, true);
  controls.unshift(
    el("button", {
      class: "btn-ghost icon-only",
      title: `${t("Header.rotate90") || "Rotate 90"} (R)`,
      onclick: () => actions.rotate()
    }, [el("span", { class: "material-symbols-rounded" }, ["rotate_right"])])
  );
  return controls;
}
