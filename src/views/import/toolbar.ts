import { t } from "@/lib/i18n";
import { el } from "@/lib/dom";
import { state } from "@/state";
import { renderDropdown } from "@/components/dropdown";
import { renderStepper } from "@/components/stepper";
import "@/views/import/toolbar.css";
import "@/components/stepper/index.css";

export interface ToolbarActions {
  triggerRender: () => void;
  updateGridLayout: (autoFit?: boolean) => void;
  fitToScreen: () => void;
  refreshView: () => void;
  rotateImage?: () => void;
}

export interface ToolbarState {
  currentLineCount: number;
  currentLineDirection: "column" | "row";
  currentVerticalAlignment: "top" | "bottom";
  currentHorizontalMargin: number;
  currentVerticalMargin: number;
  currentOverlap: number;
  overlapUnit: "pt" | "cm" | "in";
  isDraggingOverlap: boolean;
  currentPageRange: string;
  showAdvancedStitch: boolean;
  exportFormat: "pdf" | "svg";
  pageWidth: number;
  pageHeight: number;
  pageCount: number;
  pageRotation: number;
  lineOffsets: Record<number, number>;
  deletedElementIds: string[];
}

export interface PathListCallbacks {
  getSelectedCount: () => number;
  getDeletedCount: () => number;
  canUndo: () => boolean;
  getMergeConnected?: () => boolean;
  onToggleMergeConnected?: () => void;
  onDeleteSelected: () => void;
  onClearSelection: () => void;
  onUndo: () => void;
  onRestoreAll: () => void;
}

export function createPathList(callbacks: PathListCallbacks) {
  const container = el("div", { class: "shared-tab-container styles-tab-container paths-tab-container" });
  const list = el("div", { class: "styles-controls-content" });

  function render() {
    container.innerHTML = "";
    list.innerHTML = "";

    const selectedCount = callbacks.getSelectedCount();
    const deletedCount = callbacks.getDeletedCount();
    const canUndo = callbacks.canUndo();
    const mergeConnected = callbacks.getMergeConnected ? callbacks.getMergeConnected() : true;

    const mergeBtn = el("button", {
      class: `layer-chip ${mergeConnected ? "active" : ""}`,
      style: "height: 38px;",
      title: "Automatically select connected path segments across stitched pages when you tap a path",
      onclick: () => callbacks.onToggleMergeConnected?.(),
    }, [
      el("span", { class: "material-symbols-rounded", style: "font-size: 16px;" }, [mergeConnected ? "link" : "link_off"]),
      mergeConnected ? "Link Pages: On" : "Link Pages: Off",
    ]);

    const deleteBtn = el("button", {
      class: `btn-ghost keep-selected-btn ${selectedCount === 0 ? "disabled" : ""}`,
      disabled: selectedCount === 0,
      title: "Delete Selected",
      onclick: () => callbacks.onDeleteSelected(),
    }, [selectedCount > 0 ? `Delete Selected (${selectedCount})` : "Delete Selected"]);

    const undoBtn = el("button", {
      class: `btn-ghost icon-only ${!canUndo ? "disabled" : ""}`,
      disabled: !canUndo,
      title: "Undo",
      onclick: () => callbacks.onUndo(),
    }, [el("span", { class: "material-symbols-rounded" }, ["undo"])]);

    const restoreBtn = el("button", {
      class: `btn-ghost icon-only ${deletedCount === 0 ? "disabled" : ""}`,
      disabled: deletedCount === 0,
      title: "Restore All",
      onclick: () => callbacks.onRestoreAll(),
    }, [el("span", { class: "material-symbols-rounded" }, ["restart_alt"])]);

    const stickyChildren: HTMLElement[] = [mergeBtn, deleteBtn];
    if (selectedCount > 0) {
      stickyChildren.push(
        el("button", {
          class: "btn-ghost keep-selected-btn",
          title: "Clear Selection",
          onclick: () => callbacks.onClearSelection(),
        }, ["Clear Selection"])
      );
    }
    stickyChildren.push(undoBtn, restoreBtn);

    const stickyControls = el("div", { class: "shared-sticky-controls" }, stickyChildren);
    container.appendChild(stickyControls);
    container.appendChild(list);

    const baseInstruction = mergeConnected
      ? 'Tap any path on the pattern to select it across all pages, then click "Delete Selected"'
      : 'Tap individual path segments or text to select, then click "Delete Selected"';
    const hintText = selectedCount > 0
      ? `${selectedCount} ${selectedCount === 1 ? "segment" : "segments"} selected — click "Delete Selected" to remove`
      : deletedCount > 0
        ? `${baseInstruction} (${deletedCount} deleted)`
        : baseInstruction;

    list.appendChild(el("span", { class: "styles-empty-hint" }, [hintText]));
  }

  render();

  return {
    container,
    list,
    update: render,
  };
}

import { getWizardSteps } from "./wizard-steps";
import { renderCalibrateControls } from "@/components/calibrate-grid";
import type { ImageEnhanceSettings } from "@/lib/image-unwarp";

export function renderEnhanceMenu(
  enhanceSettings: ImageEnhanceSettings,
  onEnhanceChange: (options?: { cropChanged?: boolean; refreshToolbar?: boolean }) => void
): HTMLElement[] {
  const cropBtn = el("button", {
    class: `layer-chip ${enhanceSettings.cropToGrid ? "active" : ""}`,
    style: "height: 38px;",
    title: "Crop to the calibrated grid area",
    onclick: () => {
      enhanceSettings.cropToGrid = !enhanceSettings.cropToGrid;
      onEnhanceChange({ cropChanged: true, refreshToolbar: true });
    },
  }, [
    el("span", { class: "material-symbols-rounded", style: "font-size: 16px;" }, ["crop"]),
    "Crop to Grid",
  ]);

  const cleanBgBtn = el("button", {
    class: `layer-chip ${enhanceSettings.cleanBackground ? "active" : ""}`,
    style: "height: 38px;",
    title: "Remove shadows and whiten background using SVG blur + divide",
    onclick: () => {
      enhanceSettings.cleanBackground = !enhanceSettings.cleanBackground;
      onEnhanceChange({ cropChanged: false, refreshToolbar: true });
    },
  }, [
    el("span", { class: "material-symbols-rounded", style: "font-size: 16px;" }, ["auto_fix_high"]),
    "Clean Background",
  ]);

  const stickyControls = el("div", {
    class: "shared-sticky-controls",
    style: enhanceSettings.cleanBackground ? "" : "border-right: none; padding-right: 0;",
  }, [cropBtn, cleanBgBtn]);

  const sliderControls: HTMLElement[] = [];
  if (enhanceSettings.cleanBackground) {
    sliderControls.push(
      el("div", { class: "control-group blur-radius-group" }, [
        el("label", {}, ["Blur Radius"]),
        renderStepper(enhanceSettings.blurRadius, 1, 200, (val) => {
          enhanceSettings.blurRadius = val;
          onEnhanceChange({ cropChanged: false, refreshToolbar: false });
        }, 2),
      ]),
      el("div", { class: "control-group contrast-group" }, [
        el("label", {}, ["Contrast"]),
        renderStepper(enhanceSettings.contrast, 1, 10, (val) => {
          enhanceSettings.contrast = val;
          onEnhanceChange({ cropChanged: false, refreshToolbar: false });
        }, 0.25),
      ]),
      el("div", { class: "control-group erode-group" }, [
        el("label", {}, ["Erode"]),
        renderStepper(enhanceSettings.erode, 0, 10, (val) => {
          enhanceSettings.erode = val;
          onEnhanceChange({ cropChanged: false, refreshToolbar: false });
        }, 0.5),
      ])
    );
  }

  return [
    el("div", { class: "shared-tab-container styles-tab-container enhance-tab-container" }, [
      stickyControls,
      ...sliderControls,
    ]),
  ];
}

export function renderImportToolbar(
  s: ToolbarState,
  actions: ToolbarActions,
  stepIndex: number,
  outputMode: "svg" | "pdf",
  layerList: HTMLElement,
  lineStyleList: HTMLElement,
  hasLayers: boolean,
  isImage: boolean,
  calibrateSettings: any,
  onNavigate: (index: number) => void,
  onImport: () => void,
  pathList?: HTMLElement,
  enhanceSettings?: ImageEnhanceSettings,
  onEnhanceChange?: (options?: { cropChanged?: boolean; refreshToolbar?: boolean }) => void
) {
  const steps = getWizardSteps(outputMode, hasLayers, isImage);
  const stepName = steps[stepIndex];

  const dots = steps.map((name, idx) => {
    const isCompleted = idx < stepIndex;
    const isActive = idx === stepIndex;
    return el(
      "div",
      { 
        class: `import-step-dot ${isActive ? "active" : ""} ${isCompleted ? "completed" : ""}`,
        onclick: () => onNavigate(idx)
      },
      [
        el("span", { class: "import-step-number" }, [
          isCompleted
            ? el("span", { class: "material-symbols-rounded", style: "font-size: 14px;" }, ["check"])
            : String(idx + 1),
        ]),
        el("span", {}, [name]),
      ]
    );
  });

  const stepIndicator = el("div", { class: "import-steps-indicator" }, dots);

  const globalActions = [];

  if (isImage && stepName === "Calibrate") {
    const calibrateControls = renderCalibrateControls(calibrateSettings, actions.refreshView, () => {
      if (calibrateSettings) {
        const container = document.querySelector(".import-wizard-body") as HTMLElement;
        const w = container?.clientWidth || window.innerWidth;
        const h = container?.clientHeight || window.innerHeight;
        const padding = Math.min(w, h) * 0.05;
        calibrateSettings.points = [
          { x: padding, y: padding },
          { x: w - padding, y: padding },
          { x: w - padding, y: h - padding },
          { x: padding, y: h - padding }
        ];
      }
    }, undefined, true);
    
    const rotateBtn = el("button", {
      class: "btn-ghost icon-only",
      title: "Rotate 90°",
      onclick: () => {
        if ((actions as any).rotateImage) {
          (actions as any).rotateImage();
        }
      },
    }, [el("span", { class: "material-symbols-rounded" }, ["rotate_right"])]);
    
    globalActions.unshift(...calibrateControls, rotateBtn);
  } else if (stepIndex > 0) {
    globalActions.push(
      el("button", {
        class: "btn-ghost icon-only",
        title: "Recenter",
        onclick: () => actions.fitToScreen(),
      }, [el("span", { class: "material-symbols-rounded" }, ["center_focus_strong"])])
    );
  }


  if (stepName !== "Output") {
    globalActions.push(
      el("button", {
        class: "btn-primary",
        onclick: onImport,
      }, [isImage ? "Import" : (outputMode === "svg" ? "Import" : "Export PDF")])
    );
  }

  state.headerToolbar = el("div", { class: "toolbar-header-promotion import-wizard-header" }, [stepIndicator]);
  state.headerActions = globalActions;

  let content: HTMLElement[] = [];
  if (stepName === "Output" || stepName === "Import" || stepName === "Export") {
    content = [];
  } else if (stepName === "Layout") {
    content = renderStitchMenu(s, actions);
  } else if (stepName === "Layers") {
    content = [layerList];
  } else if (stepName === "Styles") {
    content = [lineStyleList];
  } else if (stepName === "Paths" && pathList) {
    content = [pathList];
  } else if (stepName === "Enhance" && enhanceSettings && onEnhanceChange) {
    content = renderEnhanceMenu(enhanceSettings, onEnhanceChange);
  }

  if (content.length === 0) {
     return el("div", { class: "app-toolbar", style: "display: none;" });
  }

  const scrollContainer = el("div", { class: "toolbar-menu-content" }, content);
  
  const updateMask = () => {
    const isAtStart = scrollContainer.scrollLeft <= 0;
    const isAtEnd = scrollContainer.scrollLeft + scrollContainer.clientWidth >= scrollContainer.scrollWidth - 2;

    if (scrollContainer.scrollWidth <= scrollContainer.clientWidth) {
      scrollContainer.style.maskImage = 'none';
      scrollContainer.style.webkitMaskImage = 'none';
    } else if (isAtStart) {
      scrollContainer.style.maskImage = 'linear-gradient(to right, black calc(100% - 2rem), transparent)';
      scrollContainer.style.webkitMaskImage = 'linear-gradient(to right, black calc(100% - 2rem), transparent)';
    } else if (isAtEnd) {
      scrollContainer.style.maskImage = 'linear-gradient(to right, transparent, black 2rem)';
      scrollContainer.style.webkitMaskImage = 'linear-gradient(to right, transparent, black 2rem)';
    } else {
      scrollContainer.style.maskImage = 'linear-gradient(to right, transparent, black 2rem, black calc(100% - 2rem), transparent)';
      scrollContainer.style.webkitMaskImage = 'linear-gradient(to right, transparent, black 2rem, black calc(100% - 2rem), transparent)';
    }
  };

  scrollContainer.addEventListener('scroll', updateMask, { passive: true });
  setTimeout(updateMask, 0);
  new ResizeObserver(updateMask).observe(scrollContainer);

  return el("div", { class: "app-toolbar" }, [
    el("div", { class: "toolbar-section" }, [scrollContainer])
  ]);
}

export function renderStitchMenu(s: ToolbarState, actions: ToolbarActions) {
  return [
    el("div", { class: "control-group" }, [
      el("label", {}, [t("StitchMenu.pageRange") || "Page Range"]),
      el("input", {
        type: "text",
        value: s.currentPageRange,
        placeholder: "e.g. 1-5,>,6",
        class: "technical-input",
        oninput: (e: any) => {
          s.currentPageRange = e.target.value;
          actions.triggerRender();
        },
      }),
    ]),
    el("div", { class: "control-group" }, [
      el("label", {}, [
        s.currentLineDirection === "column"
          ? (t("StitchMenu.columnCount") || "Columns")
          : (t("StitchMenu.rowCount") || "Rows"),
      ]),
      renderStepper(s.currentLineCount, 1, Math.max(1, s.pageCount), (val) => {
        s.currentLineCount = val;
        actions.updateGridLayout(false);
      }),
    ]),
    el("div", { style: "display: flex; align-items: flex-start; gap: 0.5rem;" }, [
      el("div", { class: "control-group overlap-group" }, [
        el("label", {}, ["Overlap"]),
        el("div", { style: "display: flex; gap: 0.25rem;" }, [
          (() => {
            const conversion = s.overlapUnit === 'in' ? 72 : s.overlapUnit === 'cm' ? 72 / 2.54 : 1;
            const stepAmount = 1;
            const pageWidthPt = s.pageWidth * (72 / 96);
            const pageHeightPt = s.pageHeight * (72 / 96);
            return renderStepper(Number((s.currentOverlap / conversion).toFixed(2)), 0, Number((Math.min(pageWidthPt - 1, pageHeightPt - 1) / conversion).toFixed(2)), (val) => {
              s.currentOverlap = val * conversion;
              s.currentHorizontalMargin = val * conversion;
              s.currentVerticalMargin = val * conversion;
              
              const hInput = document.querySelector(".h-margin-group .stepper-input") as HTMLInputElement;
              const vInput = document.querySelector(".v-margin-group .stepper-input") as HTMLInputElement;
              if (hInput) hInput.value = val.toString();
              if (vInput) vInput.value = val.toString();

              actions.updateGridLayout(false);
            }, stepAmount);
          })(),
          renderDropdown(
            [
              { value: "pt", label: "pt" },
              { value: "cm", label: "cm" },
              { value: "in", label: "in" },
            ],
            s.overlapUnit || "pt",
            (val) => {
              s.overlapUnit = val as any;
              actions.refreshView();
            }
          )
        ])
      ]),
      el("div", { class: "control-group" }, [
        el("label", {}, ["Drag"]),
        el("button", {
          class: `btn-ghost ${s.isDraggingOverlap ? "active" : ""}`,
          style: "height: 38px; width: 38px; display: grid; place-content: center;",
          title: t("StitchMenu.dragOverlap") || "Drag pages to adjust overlap",
          onclick: () => {
            s.isDraggingOverlap = !s.isDraggingOverlap;
            actions.refreshView();
          },
        }, [
          el("span", { class: "material-symbols-rounded" }, 
            [s.isDraggingOverlap ? "pan_tool_alt" : "open_with"]
          )
        ]),
      ]),
    ]),
    el("div", { class: "control-group" }, [
      el("label", {}, ["More"]),
      el(
        "button",
        {
          class: `btn-ghost toggle-advanced ${s.showAdvancedStitch ? "active" : ""}`,
          title: t("StitchMenu.advancedOptions") || "Advanced options",
          onclick: () => {
            s.showAdvancedStitch = !s.showAdvancedStitch;
            actions.refreshView();
          },
        },
        [el("span", { class: "material-symbols-rounded" }, ["tune"])],
      ),
    ]),
    s.showAdvancedStitch
      ? el("div", { class: "advanced-controls" }, [
          el("div", { class: "control-group" }, [
            el("label", {}, ["Order"]),
            renderDropdown(
              [
                { value: "column", label: t("StitchMenu.columnCount") || "Columns" },
                { value: "row", label: t("StitchMenu.rowCount") || "Rows" },
              ],
              s.currentLineDirection,
              (val) => {
                s.currentLineDirection = val as any;
                actions.updateGridLayout(false);
                actions.refreshView();
              },
            ),
          ]),
          el("div", { class: "control-group" }, [
            el("label", {}, ["Alignment"]),
            renderDropdown(
              [
                { value: "top", label: t("StitchMenu.topAlignment") || "Top" },
                { value: "bottom", label: t("StitchMenu.bottomAlignment") || "Bottom" },
              ],
              s.currentVerticalAlignment,
              (val) => {
                s.currentVerticalAlignment = val as any;
                actions.updateGridLayout(false);
                actions.refreshView();
              },
            ),
          ]),
            el("div", { class: "control-group h-margin-group" }, [
            el("label", {}, [t("StitchMenu.horizontal") || "Horizontal"]),
            (() => {
              const conversion = s.overlapUnit === 'in' ? 72 : s.overlapUnit === 'cm' ? 72 / 2.54 : 1;
              const stepAmount = 1;
              const pageWidthPt = s.pageWidth * (72 / 96);
              return renderStepper(Number((s.currentHorizontalMargin / conversion).toFixed(2)), 0, Number(((pageWidthPt - 1) / conversion).toFixed(2)), (val) => {
                s.currentHorizontalMargin = val * conversion;
                actions.updateGridLayout(false);
              }, stepAmount);
            })()
          ]),
          el("div", { class: "control-group v-margin-group" }, [
            el("label", {}, [t("StitchMenu.vertical") || "Vertical"]),
            (() => {
              const conversion = s.overlapUnit === 'in' ? 72 : s.overlapUnit === 'cm' ? 72 / 2.54 : 1;
              const stepAmount = 1;
              const pageHeightPt = s.pageHeight * (72 / 96);
              return renderStepper(Number((s.currentVerticalMargin / conversion).toFixed(2)), 0, Number(((pageHeightPt - 1) / conversion).toFixed(2)), (val) => {
                s.currentVerticalMargin = val * conversion;
                actions.updateGridLayout(false);
              }, stepAmount);
            })()
          ]),
          el("div", { class: "control-group" }, [
            el("label", {}, ["Rotate"]),
            el("button", {
              class: "btn-ghost icon-only",
              onclick: () => {
                s.pageRotation = ((s.pageRotation || 0) + 90) % 360;
                actions.triggerRender();
              }
            }, [
              el("span", { class: "material-symbols-rounded" }, ["rotate_right"])
            ])
          ]),
        ])
      : el("span", {}, []),
  ];
}
