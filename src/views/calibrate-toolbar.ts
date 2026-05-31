import { el } from "@/lib/dom";
import { t } from "@/lib/i18n";
import { renderToolbar } from "@/components/toolbar";
import { renderStepper } from "@/components/stepper";
import * as Calibration from "@/views/calibration";
import { CalibrationSettings } from "@/views/calibration-engine";
import { ProjectionSettings } from "@/views/projection-engine";

export function renderProjectionToolbar(s: ProjectionSettings, updateTransform: () => void, refreshView: () => void, resetSession: () => void) {
  const content = [
    el("button", { 
      class: "btn-ghost", 
      title: t("Header.rotate90"),
      onclick: () => { s.rotation = (s.rotation + 90) % 360; updateTransform(); } 
    }, [el("span", { class: "material-symbols-rounded" }, ["rotate_right"])]),
    
    el("button", { 
      class: "btn-ghost", 
      title: t("Header.flipHorizontal"),
      onclick: () => { s.flipH = !s.flipH; updateTransform(); } 
    }, [el("span", { class: "material-symbols-rounded" }, ["flip"])]),
    
    el("button", { 
      class: "btn-ghost", 
      title: t("Header.invertColor"),
      onclick: () => {
        const themes = ["light", "dark", "green"] as const;
        const currentTheme = (document.documentElement.dataset.theme as any) || "light";
        const nextTheme = themes[(themes.indexOf(currentTheme) + 1) % themes.length];
        document.documentElement.dataset.theme = nextTheme;
        localStorage.setItem("theme", nextTheme);
        refreshView();
      } 
    }, [el("span", { class: "material-symbols-rounded" }, ["invert_colors"])]),
  ];

  const globalActions = [
    el("button", { 
      class: "btn-primary icon-only",
      title: t("Header.recenter"),
      onclick: () => { resetSession(); updateTransform(); } 
    }, [
      el("span", { class: "material-symbols-rounded" }, ["center_focus_strong"]),
    ])
  ];

  return renderToolbar(content, globalActions);
}

export function renderCalibrationToolbar(cs: CalibrationSettings, ps: ProjectionSettings, refreshView: () => void, resetSettings: () => void, onHandleUnitsChange: (val: number) => void) {
  const content = [
    el("button", {
      class: "btn-ghost icon-only",
      title: t("Header.delete"),
      onclick: () => {
        resetSettings();
        refreshView();
      }
    }, [el("span", { class: "material-symbols-rounded" }, ["restart_alt"])]),
    Calibration.renderCalibrationModeSelector(cs, refreshView),
    ...(cs.calibrationMode === "custom_marker" ? [
      renderStepper(cs.handleUnitsX, 1, 100, onHandleUnitsChange),
      Calibration.renderUnitSelector(cs, refreshView),
    ] : []),
    ...(cs.calibrationMode === "custom_grid" ? [
      Calibration.renderUnitSelector(cs, refreshView),
    ] : []),
  ];

  const globalActions = ps.isCalibrating ? [
    el("button", {
      class: "btn-primary",
      title: t("Header.project"),
      onclick: () => {
        ps.isCalibrating = false;
        refreshView();
      },
    }, [t("Header.project")]),
  ] : [];

  return renderToolbar(content, globalActions);
}