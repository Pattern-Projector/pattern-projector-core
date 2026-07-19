import { el } from "@/lib/dom";
import { t } from "@/lib/i18n";

export interface Layer {
  id: string | number;
  name: string;
  visible?: boolean;
}

export function createLayerList(
  getLayers: () => Layer[],
  onLayerChange: () => void
) {
  const container = el("div", { class: "layer-list toolbar-menu-content" });

  function render() {
    const layers = getLayers();
    container.innerHTML = "";
    
    if (layers.length === 0) {
      container.appendChild(el("div", { 
        style: "padding: 0.5rem; color: var(--text-muted); font-style: italic; font-size: 0.85rem;" 
      }, [t("LayerMenu.noLayers")]));
      return;
    }
    
    const anyVisible = layers.some(l => l.visible !== false);
    container.appendChild(el("button", { 
      class: "layer-chip toggle-all",
      onclick: () => { 
        const target = !anyVisible;
        layers.forEach(l => (l.visible = target)); 
        render();
        onLayerChange();
      } 
    }, [anyVisible ? t("LayerMenu.hideAll") : t("LayerMenu.showAll")]));
    
    layers.forEach(l => {
      const chip = el("button", { 
        class: `layer-chip ${l.visible ? "active" : ""}`, 
        onclick: () => { 
          l.visible = !l.visible; 
          render(); 
          onLayerChange(); 
        } 
      }, [l.name]);
      
      chip.dataset.layerId = l.id.toString();
      container.appendChild(chip);
    });
  }

  // Initial render
  render();

  return {
    element: container,
    update: render
  };
}
