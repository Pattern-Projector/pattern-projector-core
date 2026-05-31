import { el } from "@/lib/dom";
import { t } from "@/lib/i18n";
import { renderToolbar } from "@/components/toolbar";
import { renderStepper } from "@/components/stepper";
import * as Calibration from "@/views/calibration";
import { CalibrationSettings } from "@/views/calibration-engine";
import { ProjectionSettings } from "@/views/projection-engine";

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