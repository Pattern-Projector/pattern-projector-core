import { state } from "@/state";
import { t } from "@/lib/i18n";
import { renderDropdown, DropdownOption } from "@/components/dropdown";
import * as Engine from "@/views/project-engine";
import { isViewSupported } from "@/lib/file-utils";

export function renderViewSelector(triggerPrefix?: HTMLElement) {
  const fileName = state.currentFileName;

  const mimeType = state.fileData?.type;

  const views: DropdownOption[] = [
    { value: "load", label: t("Core.viewLoad"), disabled: false },
    {
      value: "prep",
      label: t("Core.viewPrep"),
      disabled: !isViewSupported("prep", fileName, mimeType),
      title: !isViewSupported("prep", fileName, mimeType) ? t("Core.noFileTooltip") : "",
    },
    {
      value: "alter",
      label: t("Core.viewAlter"),
      disabled: !isViewSupported("alter", fileName, mimeType),
      title: !isViewSupported("alter", fileName, mimeType) ? t("Core.noFileTooltip") : "",
    },
    {
      value: "arrange",
      label: t("Core.viewArrange"),
      disabled: !isViewSupported("arrange", fileName, mimeType),
      title: !isViewSupported("arrange", fileName, mimeType) ? t("Core.noFileTooltip") : "",
    },
    {
      value: "trace",
      label: t("Core.viewTrace"),
      disabled: !isViewSupported("trace", fileName, mimeType),
      title: !isViewSupported("trace", fileName, mimeType) ? t("Core.noFileTooltip") : "",
    },
    {
      value: "calibrate",
      label: t("Core.viewCalibrate"),
      disabled: !isViewSupported("calibrate", fileName, mimeType),
      title: !isViewSupported("calibrate", fileName, mimeType) ? t("Core.noFileTooltip") : "",
    },
  ];

  // "Project" (projection mode) should only be an option when already on the calibrate/project view
  if (state.view === "project") {
    views.push({
      value: "project",
      label: t("Header.project"),
      disabled: !isViewSupported("project", fileName, mimeType),
      title: !isViewSupported("project", fileName, mimeType) ? t("Core.noFileTooltip") : "",
    });
  }

  // Ensure the current view is in the list, if it's special (like info)
  if (!views.find((v) => v.value === state.view)) {
    views.unshift({
      value: state.view,
      label: state.view.toUpperCase(),
      disabled: false,
    });
  }

  const currentVal = state.view === "project"
    ? (Engine.settings.isCalibrating ? "calibrate" : "project")
    : state.view;

  const dropdownNode = renderDropdown(views, currentVal, (val) => {
    if (val === "calibrate" || val === "project") {
      Engine.settings.isCalibrating = val === "calibrate";
      if (val === "calibrate") {
        Engine.settings.isZoomedOut = false;
        if (Engine.settings.autoFullScreen && !document.fullscreenElement) {
          document.documentElement.requestFullscreen().catch((err) => {
            console.warn(`Error attempting to enable fullscreen: ${err.message}`);
          });
        }
      }
      if (state.view === "project") {
        state.triggerNotify();
      } else {
        state.view = "project";
      }
    } else if (state.view === val) {
      state.triggerNotify();
    } else {
      state.view = val as any;
    }
  }, triggerPrefix);

  dropdownNode.classList.add("view-selector-dropdown");
  return dropdownNode;
}
