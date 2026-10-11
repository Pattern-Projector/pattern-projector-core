import { el } from "@/lib/dom";
import * as Engine from "@/views/edit/engine";
import { confirm } from "@/components/modal";

export function renderGroupsPanel(): HTMLElement {
  const actions = {
    refresh: () => {
      panel.replaceWith(renderGroupsPanel());
    }
  };

  const fileInput = el("input", {
    type: "file",
    accept: ".svg,.pdf",
    style: "display: none",
    onchange: async (e: Event) => {
      const input = e.target as HTMLInputElement;
      if (!input.files || input.files.length === 0) return;
      const file = input.files[0];
      
      const svgText = await file.text();
      if (Engine.paperScope && Engine.paperScope.project) {
        import("@/worker/svg-processor").then(({ inlineStyles }) => {
          const processedSvg = inlineStyles(svgText);
          Engine.pushHistory();
          Engine.paperScope!.project.importSVG(processedSvg, {
            onLoad: (item: any) => {
              item.name = file.name;
              item.getItems({ class: Engine.paperScope!.Path }).forEach((p: paper.Path) => {
                if (!p.strokeColor && !p.fillColor) {
                  p.strokeColor = new Engine.paperScope!.Color('black');
                  p.strokeWidth = 1;
                }
              });
              item.position = new Engine.paperScope!.Point(
                (Engine.settings.fabricDimensions.width * 96) / 2,
                (Engine.settings.fabricDimensions.length * 96) / 2
              );
              Engine.settings.activeLayerName = item.name;
              Engine.saveSettings();
              actions.refresh();
            }
          });
        });
      }
    }
  });

  const header = el("div", {
    style: `display: flex; align-items: center; justify-content: space-between; padding: 0.5rem; border-bottom: 1px solid var(--border);`
  }, [
    el("div", { style: "display: flex; align-items: center; gap: 0.5rem;" }, [
      el("span", { style: "font-weight: 600; font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--text-muted);" }, ["Layers"])
    ]),
    el("div", { style: "display: flex; gap: 0.25rem;" }, [
      el("button", {
        class: "btn-icon-sm",
        title: "Import SVG",
        onclick: () => fileInput.click(),
        style: "width: 24px; height: 24px; display: flex; align-items: center; justify-content: center; border: none; background: none; cursor: pointer; color: var(--text-muted); border-radius: var(--radius);"
      }, [el("span", { class: "material-symbols-rounded", style: "font-size: 18px;" }, ["file_upload"])]),
      el("button", {
        class: "btn-icon-sm",
        title: "Add Empty Layer",
        onclick: () => {
          if (Engine.paperScope && Engine.paperScope.project) {
            Engine.pushHistory();
            const layer = new Engine.paperScope.Layer();
            layer.name = "Layer " + Engine.paperScope.project.layers.length;
            Engine.settings.activeLayerName = layer.name;
            Engine.saveSettings();
            actions.refresh();
          }
        },
        style: "width: 24px; height: 24px; display: flex; align-items: center; justify-content: center; border: none; background: none; cursor: pointer; color: var(--text-muted); border-radius: var(--radius);"
      }, [el("span", { class: "material-symbols-rounded", style: "font-size: 18px;" }, ["add"])]),
    ])
  ]);

  let groupRows: HTMLElement[] = [];
  
  if (Engine.paperScope && Engine.paperScope.project) {
    const layers = Engine.paperScope.project.layers;
    const reversedLayers = [...layers].reverse(); // display top-down

    groupRows = reversedLayers.map((layer, idx) => {
      const isActive = layer.name === Engine.settings.activeLayerName || (layer === Engine.paperScope!.project.activeLayer);
      
      const row = el("div", {
        class: "group-row",
        style: `
          display: flex; align-items: center; gap: 0.5rem; padding: 0.375rem 0.5rem;
          cursor: pointer; border-radius: var(--radius); margin: 0 0.25rem;
          transition: background 0.15s;
          ${isActive ? "background: color-mix(in srgb, var(--primary) 20%, transparent); outline: 1px solid var(--primary);" : ""}
        `,
        onclick: () => {
          Engine.pushHistory();
          layer.activate();
          Engine.settings.activeLayerName = layer.name;
          Engine.saveSettings();
          actions.refresh();
        }
      }, [
        el("span", {
          style: `flex: 1; font-size: 0.75rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; ${!layer.visible ? "opacity: 0.4;" : ""}`
        }, [layer.name || `Layer ${layers.length - 1 - idx}`]),
        
        el("button", {
          style: "width: 22px; height: 22px; display: flex; align-items: center; justify-content: center; border: none; background: none; cursor: pointer; color: var(--text-muted);",
          title: "Toggle Visibility",
          onclick: (e: Event) => {
            e.stopPropagation();
            Engine.pushHistory();
            layer.visible = !layer.visible;
            Engine.saveSettings();
            actions.refresh();
          }
        }, [el("span", { class: "material-symbols-rounded", style: "font-size: 16px;" }, [layer.visible ? "visibility" : "visibility_off"])]),
        
        el("button", {
          style: "width: 22px; height: 22px; display: flex; align-items: center; justify-content: center; border: none; background: none; cursor: pointer; color: var(--text-muted);",
          title: "Delete Layer",
          onclick: async (e: Event) => {
            e.stopPropagation();
            if (await confirm("Delete this layer?")) {
              Engine.pushHistory();
              layer.remove();
              Engine.saveSettings();
              actions.refresh();
            }
          }
        }, [el("span", { class: "material-symbols-rounded", style: "font-size: 16px;" }, ["close"])])
      ]);
      
      return row;
    });
  }

  const panel = el("div", {
    class: "arrange-groups-panel",
    style: `
      width: 100%; flex-shrink: 0;
      background: var(--bg-panel); border-right: 1px solid var(--border);
      display: flex; flex-direction: column; z-index: 20;
      user-select: none;
      height: 100%;
    `
  }, [
    fileInput,
    header,
    el("div", {
      style: "flex: 1; overflow-y: auto; padding: 0.25rem 0; display: flex; flex-direction: column; gap: 2px;"
    }, groupRows)
  ]);

  return panel;
}
