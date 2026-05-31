import { state } from "@/state";
import { t } from "@/lib/i18n";
import { renderDropdown, DropdownOption } from "@/components/dropdown";
import * as Engine from "@/views/projection-engine";

export function renderViewSelector() {
  const hasFile = state.currentFileName !== "";
  const fileName = state.currentFileName.toLowerCase();
  const isPDF = fileName.endsWith(".pdf");
  const isSVG = fileName.endsWith(".svg");
  const isProjecting = state.view === "calibrate" && !Engine.settings.isCalibrating;
  const currentVal = isProjecting ? "project" : state.view;

  const views: DropdownOption[] = [
    { value: "load", label: t("Core.viewLoad"), disabled: false },
    {
      value: "prep",
      label: t("Core.viewPrep"),
      disabled: !isPDF || !hasFile,
      title: !isPDF || !hasFile ? t("Core.noFileTooltip") : "",
    },
    {
      value: "trace",
      label: t("Core.viewTrace"),
      disabled: !hasFile,
      title: !hasFile ? t("Core.noFileTooltip") : "",
    },
    {
      value: "calibrate",
      label: t("Core.viewCalibrate"),
      disabled: !hasFile && !isSVG,
      title: !hasFile && !isSVG ? t("Core.noFileTooltip") : "",
    },
    {
      value: "project",
      label: t("Header.project"),
      disabled: !hasFile,
      title: !hasFile ? t("Core.noFileTooltip") : "",
    },
  ];

  // Ensure the current view is in the list, if it's special (like info)
  if (!views.find((v) => v.value === currentVal)) {
    views.unshift({
      value: state.view,
      label: state.view.toUpperCase(),
      disabled: false,
    });
  }

  return renderDropdown(views, currentVal, (val) => {
    if (val === "project") {
      state.view = "calibrate";
      Engine.settings.isCalibrating = false;
    } else if (val === "calibrate") {
      state.view = "calibrate";
      Engine.settings.isCalibrating = true;
    } else {
      state.view = val as any;
    }
    state.triggerNotify();
  });
}
