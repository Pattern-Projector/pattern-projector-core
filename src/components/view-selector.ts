import { state } from "@/state";
import { t } from "@/lib/i18n";
import { renderDropdown, DropdownOption } from "@/components/dropdown";
import * as Engine from "@/views/projection-engine";

export function renderViewSelector() {
  const hasFile = state.currentFileName !== "";
  const fileName = state.currentFileName.toLowerCase();
  const isPDF = fileName.endsWith(".pdf");
  const isSVG = fileName.endsWith(".svg");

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
  ];

  // Ensure the current view is in the list, if it's special (like info)
  if (!views.find((v) => v.value === state.view)) {
    views.unshift({
      value: state.view,
      label: state.view.toUpperCase(),
      disabled: false,
    });
  }

  return renderDropdown(views, state.view, (val) => {
    if (val === "calibrate") {
      Engine.settings.isCalibrating = true;
    }
    if (state.view === val) {
      state.triggerNotify();
    } else {
      state.view = val as any;
    }
  });
}
