import { el } from "@/lib/dom";
import { state } from "@/state";
import * as Engine from "@/views/arrange-engine";
import { renderStepper } from "@/components/stepper";

export interface ArrangeActions {
  refresh: () => void;
}

export function renderArrangeToolbar(actions: ArrangeActions) {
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

  const toolsGroup = el("div", { class: "control-group", style: "display: flex; gap: 0.5rem; align-items: center;" }, [
    el("button", { 
      class: `btn-ghost ${Engine.settings.mode === "move" ? "active" : ""}`,
      title: "Move Tool",
      onclick: () => { Engine.settings.mode = "move"; actions.refresh(); }
    }, [el("span", { class: "material-symbols-rounded" }, ["near_me"])]),
    el("button", { 
      class: `btn-ghost ${Engine.settings.mode === "lasso" ? "active" : ""}`,
      title: "Lasso Cut",
      onclick: () => { Engine.settings.mode = "lasso"; actions.refresh(); }
    }, [el("span", { class: "material-symbols-rounded" }, ["lasso_select"])]),
    el("button", { 
      class: `btn-ghost ${Engine.settings.mode === "grainline" ? "active" : ""}`,
      title: "Draw Grainline",
      onclick: () => { Engine.settings.mode = "grainline"; actions.refresh(); }
    }, [el("span", { class: "material-symbols-rounded" }, ["straighten"])])
  ]);

  const hasSelection = !!Engine.settings.selectedPieceId || !!Engine.settings.selectedOverlayId;

  const transformGroup = el("div", { class: "control-group", style: "display: flex; gap: 0.5rem; align-items: center;" }, [
    el("button", { 
      class: "btn-ghost", 
      disabled: !hasSelection,
      title: "Rotate 90°",
      onclick: () => {
        if (Engine.settings.selectedPieceId) {
          const piece = Engine.settings.cutPieces.find(p => p.id === Engine.settings.selectedPieceId);
          if (piece) piece.transform.r = (piece.transform.r + 90) % 360;
        } else if (Engine.settings.selectedOverlayId) {
          const overlay = Engine.settings.overlays.find(o => o.id === Engine.settings.selectedOverlayId);
          if (overlay) overlay.transform.r = (overlay.transform.r + 90) % 360;
        }
        actions.refresh();
      }
    }, [el("span", { class: "material-symbols-rounded" }, ["rotate_right"])]),
    el("button", { 
      class: "btn-ghost", 
      disabled: !Engine.settings.selectedPieceId,
      title: "Flip Horizontal",
      onclick: () => {
        if (Engine.settings.selectedPieceId) {
          const piece = Engine.settings.cutPieces.find(p => p.id === Engine.settings.selectedPieceId);
          if (piece) piece.transform.scaleX *= -1;
          actions.refresh();
        }
      }
    }, [el("span", { class: "material-symbols-rounded" }, ["flip"])]),
    el("button", { 
      class: "btn-ghost", 
      disabled: !Engine.settings.selectedPieceId,
      title: "Flip Vertical",
      onclick: () => {
        if (Engine.settings.selectedPieceId) {
          const piece = Engine.settings.cutPieces.find(p => p.id === Engine.settings.selectedPieceId);
          if (piece) piece.transform.scaleY *= -1;
          actions.refresh();
        }
      }
    }, [el("span", { class: "material-symbols-rounded", style: "transform: rotate(90deg);" }, ["flip"])])
  ]);

  const fabricGroup = el("div", { class: "control-group", style: "display: flex; gap: 0.5rem; align-items: center;" }, [
    el("label", { style: "font-size: 0.8rem;" }, ["Fabric W:"]),
    el("div", { style: "width: 110px;" }, [
      renderStepper(Engine.settings.fabricDimensions.width, 1, null, (val) => {
        Engine.settings.fabricDimensions.width = val;
        actions.refresh();
      }, 1)
    ]),
    el("label", { style: "font-size: 0.8rem;" }, ["L:"]),
    el("div", { style: "width: 110px;" }, [
      renderStepper(Engine.settings.fabricDimensions.length, 1, null, (val) => {
        Engine.settings.fabricDimensions.length = val;
        actions.refresh();
      }, 1)
    ])
  ]);

  const uploadBtn = el("button", { class: "btn-primary", onclick: () => fileInput.click() }, [
    el("span", { class: "material-symbols-rounded" }, ["add"]),
    "Pattern"
  ]);

  const overlayList = el("div", { class: "overlay-list", style: "display: flex; gap: 0.5rem; overflow-x: auto; padding: 0.5rem; flex: 1;" }, 
    Engine.settings.overlays.map((o) => {
      return el("div", { 
        class: `overlay-chip ${Engine.settings.selectedOverlayId === o.id ? "active" : ""}`,
        style: `display: flex; align-items: center; gap: 0.5rem; padding: 0.25rem 0.5rem; border: 1px solid var(--border); border-radius: var(--radius); cursor: pointer; ${Engine.settings.selectedOverlayId === o.id ? "background: var(--primary); color: white;" : ""}`,
        onclick: () => {
          Engine.settings.selectedOverlayId = Engine.settings.selectedOverlayId === o.id ? null : o.id;
          Engine.settings.selectedPieceId = null;
          actions.refresh();
        }
      }, [
        el("span", { class: "text-sm truncate", style: "max-width: 150px;" }, [o.name]),
        el("button", { class: "btn-icon-sm", onclick: (e: Event) => {
          e.stopPropagation();
          Engine.removeOverlay(o.id);
          actions.refresh();
        }}, [
          el("span", { class: "material-symbols-rounded", style: "font-size: 16px;" }, ["close"])
        ])
      ]);
    })
  );

  return el("div", { class: "arrange-toolbar", style: "display: flex; align-items: center; gap: 1rem; padding: 0.5rem 1rem; border-bottom: 1px solid var(--border);" }, [
    fileInput,
    toolsGroup,
    el("div", { style: "width: 1px; height: 24px; background: var(--border);" }),
    transformGroup,
    el("div", { style: "width: 1px; height: 24px; background: var(--border);" }),
    fabricGroup,
    el("div", { style: "width: 1px; height: 24px; background: var(--border);" }),
    uploadBtn,
    overlayList
  ]);
}
