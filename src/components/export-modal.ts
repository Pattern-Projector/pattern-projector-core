import { t } from "@/lib/i18n";
import { el } from "@/lib/dom";
import { state } from "@/state";
import { createModal } from "@/components/modal";
import { renderDropdown } from "@/components/dropdown";

export type ExportFormat = "pdf" | "svg";

export interface ExportModalOptions {
  formats: ExportFormat[];
  defaultFormat?: ExportFormat;
  defaultNameSuffix?: string;
  extraFields?: {
    stitch?: boolean;
    loadAfterExport?: boolean;
  };
  onExport: (format: ExportFormat, fileName: string, extraData: { stitch: boolean, loadAfterExport: boolean }) => void;
}

export function showExportModal(options: ExportModalOptions) {
  const baseName = state.currentFileName.replace(/\.[^/.]+$/, "");
  let exportName = baseName + (options.defaultNameSuffix || "-export");
  let localFormat = options.defaultFormat || options.formats[0];
  
  let localStitch = options.extraFields?.stitch ?? false;
  let loadAfterExport = options.extraFields?.loadAfterExport ?? false;

  const container = el("div", { style: "display: flex; flex-direction: column; gap: 1.5rem;" });
  let modal: { close: () => void };

  const renderContent = () => {
    const children: HTMLElement[] = [
      el("div", { class: "control-group" }, [
        el("label", {}, ["Filename"]),
        el("input", {
          type: "text",
          value: exportName,
          class: "technical-input",
          style: "width: 100%;",
          oninput: (e: any) => (exportName = e.target.value),
        }),
      ]),
      options.formats.length > 1 
        ? el("div", { class: "control-group" }, [
            el("label", {}, ["Format"]),
            renderDropdown(
              options.formats.map(f => ({ value: f, label: f.toUpperCase() })),
              localFormat,
              (val) => {
                localFormat = val as any;
                renderContent();
              },
            ),
          ])
        : el("div", { class: "control-group" }, [
            el("label", {}, ["Format"]),
            el("span", { style: "color: var(--text-muted); font-size: 0.875rem;" }, [localFormat.toUpperCase()])
          ])
    ];

    if (options.extraFields?.stitch !== undefined) {
      children.push(
        el("label", { class: "checkbox-label" }, [
          el("input", {
            type: "checkbox",
            checked: localStitch,
            onchange: (e: any) => (localStitch = e.target.checked),
          }),
          t("SaveMenu.exportStitches") || "Export Stitches",
        ])
      );
    }

    children.push(
      el("label", { class: "checkbox-label" }, [
        el("input", {
          type: "checkbox",
          checked: loadAfterExport,
          onchange: (e: any) => (loadAfterExport = e.target.checked),
        }),
        "Load after export",
      ])
    );

    container.replaceChildren(...children);
  };

  renderContent();
  
  modal = createModal({
    title: t("SaveMenu.save") || "Export",
    body: container,
    actions: [
      el("button", { class: "btn-ghost", onclick: () => modal.close() }, [
        t("General.close") || "Close",
      ]),
      el(
        "button",
        {
          class: "btn-primary",
          onclick: () => {
            console.log("EXPORT MODAL TRIGGERED:", { localFormat, exportName, localStitch, loadAfterExport });
            options.onExport(localFormat, exportName, {
              stitch: localStitch,
              loadAfterExport: loadAfterExport
            });
            modal.close();
          },
        },
        [t("SaveMenu.save") || "Export"],
      ),
    ]
  });
}
