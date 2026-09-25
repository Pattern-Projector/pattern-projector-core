import { t } from "@/lib/i18n";
import { el } from "@/lib/dom";
import { state } from "@/state";
import { renderDropdown } from "@/components/dropdown";
import { renderStepper } from "@/components/stepper";
import { renderTabbedToolbar, ToolbarTab } from "@/components/toolbar";
import { createModal } from "@/components/modal";
import { showExportModal } from "@/components/export-modal";
import "@/views/prep/toolbar.css";
import "@/components/stepper/index.css";

export interface ToolbarActions {
  triggerRender: () => void;
  updateGridLayout: (autoFit?: boolean) => void;
  fitToScreen: () => void;
  triggerExport: (
    format: "pdf" | "svg",
    stitch: boolean,
    fileName: string,
    loadAfterExport: boolean
  ) => void;
  refreshView: () => void;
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
  pageWidth: number; // Add page dimensions to state
  pageHeight: number;
  pageCount: number; // Add pageCount to state
  pageRotation: number;
  lineOffsets: Record<number, number>; // Maps line index to pt offset
}

/**
 * Orchestrates the rendering of the prep toolbar.
 */
export function renderPrepToolbar(s: ToolbarState, actions: ToolbarActions, activeTab: string, onTabChange: (id: string) => void, layerList: HTMLElement, lineStyleList: HTMLElement) {
  const tabs: ToolbarTab[] = [
    { id: "stitch", label: t("Core.viewStitch"), icon: "grid_on", active: activeTab === "stitch", onclick: () => onTabChange("stitch") },
    { id: "layers", label: t("LayerMenu.title"), icon: "layers", active: activeTab === "layers", onclick: () => onTabChange("layers") },
    { id: "styles", label: "Styles", icon: "line_style", active: activeTab === "styles", onclick: () => onTabChange("styles") },
  ];

  const content = activeTab === "stitch" 
    ? renderStitchMenu(s, actions) 
    : activeTab === "layers" ? [layerList] : [lineStyleList];

  return renderTabbedToolbar(tabs, content, renderGlobalControls(s, actions));
}

export function renderStitchMenu(s: ToolbarState, actions: ToolbarActions) {
  return [
    el("div", { class: "control-group" }, [
      el("label", {}, [t("StitchMenu.pageRange")]),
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
    // Layout Count
    el("div", { class: "control-group" }, [
      el("label", {}, [
        s.currentLineDirection === "column"
          ? t("StitchMenu.columnCount")
          : t("StitchMenu.rowCount"),
      ]),
      renderStepper(s.currentLineCount, 1, s.pageCount, (val) => {
        s.currentLineCount = val;
        actions.updateGridLayout(false);
      }),
    ]),
    // Overlap
    el("div", { style: "display: flex; align-items: flex-start; gap: 0.5rem;" }, [
      el("div", { class: "control-group overlap-group" }, [
        el("label", {}, ["Overlap"]),
        el("div", { style: "display: flex; gap: 0.25rem;" }, [
          (() => {
            const conversion = s.overlapUnit === 'in' ? 72 : s.overlapUnit === 'cm' ? 72 / 2.54 : 1;
            const stepAmount = 1;
            return renderStepper(Number((s.currentOverlap / conversion).toFixed(2)), 0, Number((Math.min(s.pageWidth - 1, s.pageHeight - 1) / conversion).toFixed(2)), (val) => {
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
    // Advanced Toggle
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
    // Advanced Settings
    s.showAdvancedStitch
      ? el("div", { class: "advanced-controls" }, [
          el("div", { class: "control-group" }, [
            el("label", {}, ["Order"]),
            renderDropdown(
              [
                { value: "column", label: t("StitchMenu.columnCount") },
                { value: "row", label: t("StitchMenu.rowCount") },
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
                { value: "top", label: t("StitchMenu.topAlignment") },
                { value: "bottom", label: t("StitchMenu.bottomAlignment") },
              ],
              s.currentVerticalAlignment,
              (val) => {
                s.currentVerticalAlignment = val as any;
                actions.updateGridLayout(false);
                actions.refreshView();
              },
            ),
          ]),
          // Horizontal Overlap
          el("div", { class: "control-group h-margin-group" }, [
            el("label", {}, [t("StitchMenu.horizontal")]),
            (() => {
              const conversion = s.overlapUnit === 'in' ? 72 : s.overlapUnit === 'cm' ? 72 / 2.54 : 1;
              const stepAmount = 1;
              return renderStepper(Number((s.currentHorizontalMargin / conversion).toFixed(2)), 0, Number(((s.pageWidth - 1) / conversion).toFixed(2)), (val) => {
                s.currentHorizontalMargin = val * conversion;
                actions.updateGridLayout(false);
              }, stepAmount);
            })()
          ]),
          // Vertical Overlap
          el("div", { class: "control-group v-margin-group" }, [
            el("label", {}, [t("StitchMenu.vertical")]),
            (() => {
              const conversion = s.overlapUnit === 'in' ? 72 : s.overlapUnit === 'cm' ? 72 / 2.54 : 1;
              const stepAmount = 1;
              return renderStepper(Number((s.currentVerticalMargin / conversion).toFixed(2)), 0, Number(((s.pageHeight - 1) / conversion).toFixed(2)), (val) => {
                s.currentVerticalMargin = val * conversion;
                actions.updateGridLayout(false);
              }, stepAmount);
            })()
          ]),
          // Rotation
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


export function renderGlobalControls(s: ToolbarState, actions: ToolbarActions) {
  return [
    el(
      "button",
      {
        class: "btn-ghost icon-only",
        title: t("Header.recenter"),
        onclick: () => actions.fitToScreen(),
      },
      [el("span", { class: "material-symbols-rounded" }, ["center_focus_strong"])],
    ),
    el(
      "button",
      {
        class: "btn-primary icon-only",
        title: t("SaveMenu.save") || "Export",
        onclick: () => showExportModal({
          formats: ["pdf", "svg"],
          defaultFormat: s.exportFormat,
          defaultNameSuffix: "-prepped",
          extraFields: { stitch: true, loadAfterExport: true },
          onExport: (format, fileName, extraData) => {
            actions.triggerExport(format, extraData.stitch, fileName, extraData.loadAfterExport);
          }
        }),
      },
      [el("span", { class: "material-symbols-rounded" }, ["download"])],
    ),
  ];
}
