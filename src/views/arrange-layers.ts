import { el, setDragImage } from "@/lib/dom";
import { t } from "@/lib/i18n";
import * as Engine from "@/views/arrange-engine";
import { createModal, confirm } from "@/components/modal";
import { renderStepper } from "@/components/stepper";

export interface LayersPanelActions {
  refresh: () => void;
}

export function renderLayersPanel(actions: LayersPanelActions): HTMLElement {
  const fileInput = el("input", {
    type: "file",
    hidden: true,
    accept: ".pdf,.jpg,.jpeg,.png,.svg",
    onchange: async (e: Event) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (file) {
        await Engine.addOverlay(file);
        actions.refresh();
      }
      (e.target as HTMLInputElement).value = "";
    }
  });

  const header = el("div", {
    style: "display: flex; align-items: center; justify-content: space-between; padding: 0.5rem; border-bottom: 1px solid var(--border);"
  }, [
    el("span", { style: "font-weight: 600; font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--text-muted);" }, ["Layers"]),
    el("div", { style: "display: flex; gap: 0.25rem;" }, [
      el("button", {
        class: "btn-icon-sm",
        title: "Add Pattern Layer",
        onclick: () => fileInput.click(),
        style: "width: 24px; height: 24px; display: flex; align-items: center; justify-content: center; border: none; background: none; cursor: pointer; color: var(--text-muted); border-radius: var(--radius);"
      }, [el("span", { class: "material-symbols-rounded", style: "font-size: 18px;" }, ["note_add"])]),
      el("button", {
        class: "btn-icon-sm",
        title: "Add Empty Layer",
        onclick: () => {
          let layerWidth = 45;
          let layerHeight = 100;
          
          const widthInput = el("div", { style: "width: 110px;" }, [
            renderStepper(layerWidth, 1, null, (val) => { layerWidth = val; }, 1)
          ]);
          const heightInput = el("div", { style: "width: 110px;" }, [
            renderStepper(layerHeight, 1, null, (val) => { layerHeight = val; }, 1)
          ]);
          
          const unitSelect = el("select", { class: "technical-input", style: "width: 60px;" }, [
            el("option", { value: "in" }, ["in"]),
            el("option", { value: "cm" }, ["cm"])
          ]);
          const bgInput = el("input", { type: "color", value: "#ffffff", style: "width: 40px; height: 30px; padding: 0; border: none; cursor: pointer; border-radius: var(--radius); overflow: hidden;" });

          const { close } = createModal({
            title: "New Empty Layer",
            body: el("div", { style: "display: flex; flex-direction: column; gap: 1rem;" }, [
              el("div", { style: "display: flex; align-items: center; gap: 0.5rem;" }, [
                el("label", { style: "width: 60px;" }, ["Size:"]), widthInput, el("span", {}, ["×"]), heightInput, unitSelect
              ]),
              el("div", { style: "display: flex; align-items: center; gap: 0.5rem;" }, [
                el("label", { style: "width: 60px;" }, ["Color:"]), bgInput
              ])
            ]),
            actions: [
              el("button", { class: "btn-ghost", onclick: () => close() }, ["Cancel"]),
              el("button", { class: "btn-primary", onclick: () => {
                Engine.addEmptyLayer({
                  width: layerWidth,
                  height: layerHeight,
                  unit: (unitSelect as HTMLSelectElement).value,
                  background: (bgInput as HTMLInputElement).value
                });
                actions.refresh();
                close();
              }}, ["Create Layer"])
            ]
          });
        },
        style: "width: 24px; height: 24px; display: flex; align-items: center; justify-content: center; border: none; background: none; cursor: pointer; color: var(--text-muted); border-radius: var(--radius);"
      }, [el("span", { class: "material-symbols-rounded", style: "font-size: 18px;" }, ["add"])]),
    ])
  ]);

  // Render layers top-to-bottom (last in array = top of stack = first in list)
  const reversedLayers = [...Engine.settings.overlays].reverse();

  let dragSrcIndex: number | null = null;

  const layerRows = reversedLayers.map((overlay) => {
    const isActive = Engine.settings.activeLayerId === overlay.id;
    const arrayIndex = Engine.settings.overlays.indexOf(overlay);

    // Editable name: double-click to rename
    const nameEl = el("span", {
      style: `flex: 1; font-size: 0.75rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; ${!overlay.visible ? "opacity: 0.4;" : ""}`,
      title: "Double-click to rename",
      ondblclick: (e: Event) => {
        e.stopPropagation();
        const span = e.currentTarget as HTMLElement;
        const input = el("input", {
          type: "text",
          value: overlay.name,
          style: "flex: 1; font-size: 0.75rem; border: 1px solid var(--primary); border-radius: 3px; padding: 1px 4px; background: var(--bg-app); color: var(--text); outline: none; min-width: 0; width: 100%;",
          onblur: () => {
            overlay.name = (input as HTMLInputElement).value || overlay.name;
            actions.refresh();
          },
          onkeydown: (ke: KeyboardEvent) => {
            if (ke.key === "Enter") {
              (ke.target as HTMLInputElement).blur();
            } else if (ke.key === "Escape") {
              (input as HTMLInputElement).value = overlay.name;
              (ke.target as HTMLInputElement).blur();
            }
          }
        }) as HTMLInputElement;
        span.replaceWith(input);
        input.focus();
        input.select();
      }
    }, [overlay.name]);

    const row = el("div", {
      class: "layer-row",
      draggable: true,
      "data-layer-index": arrayIndex.toString(),
      style: `
        display: flex; align-items: center; gap: 0.5rem; padding: 0.375rem 0.5rem;
        cursor: pointer; border-radius: var(--radius); margin: 0 0.25rem;
        transition: background 0.15s;
        ${isActive ? "background: color-mix(in srgb, var(--primary) 20%, transparent); outline: 1px solid var(--primary);" : ""}
      `,
      onclick: () => {
        Engine.settings.activeLayerId = overlay.id;
        actions.refresh();
      },
      ondragstart: (e: DragEvent) => {
        dragSrcIndex = arrayIndex;
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", arrayIndex.toString());
        }
        (e.target as HTMLElement).style.opacity = "0.4";
      },
      ondragend: (e: DragEvent) => {
        (e.target as HTMLElement).style.opacity = "1";
        panel.querySelectorAll(".layer-row").forEach(r => {
          (r as HTMLElement).style.borderTop = "";
          (r as HTMLElement).style.borderBottom = "";
        });
        dragSrcIndex = null;
      },
      ondragover: (e: DragEvent) => {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
        const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
        const midY = rect.top + rect.height / 2;
        const el = e.currentTarget as HTMLElement;
        if (e.clientY < midY) {
          el.style.borderTop = "2px solid var(--primary)";
          el.style.borderBottom = "";
        } else {
          el.style.borderTop = "";
          el.style.borderBottom = "2px solid var(--primary)";
        }
      },
      ondragleave: (e: DragEvent) => {
        const el = e.currentTarget as HTMLElement;
        el.style.borderTop = "";
        el.style.borderBottom = "";
      },
      ondrop: (e: DragEvent) => {
        e.preventDefault();
        const el = e.currentTarget as HTMLElement;
        el.style.borderTop = "";
        el.style.borderBottom = "";

        if (dragSrcIndex === null) return;
        const targetArrayIndex = arrayIndex;

        const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
        const midY = rect.top + rect.height / 2;
        let dropIndex = e.clientY < midY ? targetArrayIndex + 1 : targetArrayIndex;

        if (dragSrcIndex < dropIndex) dropIndex--;

        Engine.reorderLayer(dragSrcIndex, dropIndex);
        actions.refresh();
      }
    }, [
      // Drag handle
      el("span", {
        class: "material-symbols-rounded",
        style: "font-size: 14px; color: var(--text-muted); cursor: grab; flex-shrink: 0;"
      }, ["drag_indicator"]),

      // Thumbnail
      renderLayerThumbnail(overlay),

      // Editable name
      nameEl,

      // Visibility toggle
      el("button", {
        style: "width: 22px; height: 22px; display: flex; align-items: center; justify-content: center; border: none; background: none; cursor: pointer; color: var(--text-muted); border-radius: var(--radius); flex-shrink: 0;",
        title: overlay.visible ? "Hide Layer" : "Show Layer",
        onclick: (e: Event) => {
          e.stopPropagation();
          Engine.toggleLayerVisibility(overlay.id);
          actions.refresh();
        }
      }, [
        el("span", {
          class: "material-symbols-rounded",
          style: `font-size: 16px; ${!overlay.visible ? "opacity: 0.3;" : ""}`
        }, [overlay.visible ? "visibility" : "visibility_off"])
      ]),

      // Delete button (not for main layer)
      overlay.id !== "main"
        ? el("button", {
            style: "width: 22px; height: 22px; display: flex; align-items: center; justify-content: center; border: none; background: none; cursor: pointer; color: var(--text-muted); border-radius: var(--radius); flex-shrink: 0;",
            title: "Remove Layer",
            onclick: async (e: Event) => {
              e.stopPropagation();
              const result = await confirm(t("Core.confirmDeleteLayer") || "Are you sure you want to delete this layer?", t("Core.deleteLayer") || "Delete Layer");
              if (result) {
                Engine.removeOverlay(overlay.id);
                actions.refresh();
              }
            }
          }, [el("span", { class: "material-symbols-rounded", style: "font-size: 16px;" }, ["close"])])
        : null as any
    ].filter(Boolean));

    return row;
  });

  const panel = el("div", {
    class: "arrange-layers-panel",
    style: `
      width: 200px; flex-shrink: 0;
      background: var(--bg-header); border-right: 1px solid var(--border);
      display: flex; flex-direction: column; z-index: 20;
      user-select: none;
    `
  }, [
    fileInput,
    header,
    el("div", {
      style: "flex: 1; overflow-y: auto; padding: 0.25rem 0; display: flex; flex-direction: column; gap: 2px;"
    }, layerRows)
  ]);

  return panel;
}

function renderLayerThumbnail(overlay: Engine.PatternOverlay): HTMLElement {
  const container = el("div", {
    style: `
      width: 48px; height: 36px; flex-shrink: 0;
      background: var(--bg-app); border: 1px solid var(--border); border-radius: 3px;
      overflow: hidden; display: flex; align-items: center; justify-content: center;
      position: relative;
      ${!overlay.visible ? "opacity: 0.4;" : ""}
    `
  });

  if (overlay.clipSrc) {
    container.appendChild(el("img", {
      src: overlay.clipSrc,
      style: "width: 100%; height: 100%; object-fit: contain;"
    }));
  } else if (overlay.fileData || overlay.id === "main") {
    // Load thumbnail async
    Engine.getOverlayImage(overlay).then(src => {
      if (!src) return;
      if (src.startsWith("<svg")) {
        // Parse SVG to get its viewBox/dimensions for proper scaling
        const parser = new DOMParser();
        const doc = parser.parseFromString(src, "image/svg+xml");
        const svgEl = doc.querySelector("svg");
        if (svgEl) {
          // Ensure the SVG has a viewBox for proper scaling
          if (!svgEl.getAttribute("viewBox")) {
            const w = svgEl.getAttribute("width") || "100";
            const h = svgEl.getAttribute("height") || "100";
            svgEl.setAttribute("viewBox", `0 0 ${parseFloat(w)} ${parseFloat(h)}`);
          }
          svgEl.setAttribute("width", "100%");
          svgEl.setAttribute("height", "100%");
          svgEl.style.display = "block";
          container.innerHTML = "";
          container.appendChild(svgEl);
        }
      } else {
        container.innerHTML = "";
        container.appendChild(el("img", {
          src,
          style: "width: 100%; height: 100%; object-fit: contain;"
        }));
      }
    });
  } else {
    // Empty layer
    container.appendChild(
      el("span", {
        class: "material-symbols-rounded",
        style: "font-size: 16px; color: var(--text-muted);"
      }, ["layers"])
    );
  }

  return container;
}
