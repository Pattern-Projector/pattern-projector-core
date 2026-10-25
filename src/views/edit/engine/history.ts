import { paperScope, settings } from "./state";
import type paper from "paper";

export interface HistoryEntry {
  stateStr: string;
  label: string;
}

export interface HistoryHooks {
  onPreSnapshot?: () => void;
  onPostRestore?: () => void;
  saveSettings?: () => void;
  isLayerLocked?: (layer: paper.Layer | null | undefined) => boolean;
  isLayerVisible?: (layer: paper.Layer | null | undefined) => boolean;
}

let historyStack: HistoryEntry[] = [];
let historyIndex = -1;
let hooks: HistoryHooks = {};

export function setHistoryHooks(newHooks: HistoryHooks) {
  hooks = { ...hooks, ...newHooks };
}

export function purgeHelperAndBackgroundItems() {
  if (!paperScope || !paperScope.project) return;
  const bgLayers = paperScope.project.layers.filter(l => l.name === 'Background');
  bgLayers.forEach(l => l.remove());
  const staleHelpers = paperScope.project.getItems({
    match: (i: paper.Item) => i.name === 'fabricBoundary' || !!i.data?.isHelper
  });
  staleHelpers.forEach(i => i.remove());
}

export function getDefaultActionLabel(tool: string): string {
  switch (tool) {
    case "select": return "Move Selection";
    case "node": return "Edit Nodes";
    case "trace": return "Pen Line";
    case "rectangle": return "Rectangle";
    case "notch": return "Add Notch";
    case "guideline": return "Guideline";
    case "text": return "Text Label";
    case "stamp": return "Stamp";
    case "seam_allowance": return "Seam Allowance";
    case "duplicate": return "Duplicate Piece";
    case "alter": return "Alteration";
    case "layout": return "Fabric Layout";
    default: return "Edit Action";
  }
}

export function pushHistory(actionLabel?: string) {
  hooks.onPreSnapshot?.();
  if (paperScope && paperScope.project) {
    const activeLayer = paperScope.project.activeLayer;
    if (activeLayer && activeLayer.name !== 'Background') {
      settings.activeLayerName = activeLayer.name;
    }
    const bgLayers = paperScope.project.layers.filter(l => l.name === 'Background');
    bgLayers.forEach(l => l.remove());
    settings.paperJSON = paperScope.project.exportJSON({ asString: true });
    bgLayers.forEach(l => {
      paperScope!.project.insertLayer(0, l);
    });
  }

  const label = actionLabel || getDefaultActionLabel(settings.activeTool);
  const stateStr = JSON.stringify(settings);
  if (historyIndex >= 0 && historyStack[historyIndex] && historyStack[historyIndex].stateStr === stateStr) return;
  historyStack = historyStack.slice(0, historyIndex + 1);
  historyStack.push({ stateStr, label });
  if (historyStack.length > 50) historyStack.shift();
  historyIndex = historyStack.length - 1;

  hooks.onPostRestore?.();
  hooks.saveSettings?.();
}

function restoreFromSnapshot(snapshotStr: string) {
  const snapshot = JSON.parse(snapshotStr);
  Object.assign(settings, snapshot);
  if (settings.paperJSON && paperScope) {
    paperScope.project.clear();
    paperScope.project.importJSON(settings.paperJSON);
    purgeHelperAndBackgroundItems();
    for (const l of paperScope.project.layers) {
      if (hooks.isLayerLocked) l.locked = hooks.isLayerLocked(l);
      if (hooks.isLayerVisible) l.visible = hooks.isLayerVisible(l);
    }
  }
  hooks.onPostRestore?.();
  hooks.saveSettings?.();
}

export function undo(): boolean {
  if (historyIndex > 0) {
    historyIndex--;
    restoreFromSnapshot(historyStack[historyIndex].stateStr);
    return true;
  }
  return false;
}

export function canUndo(): boolean {
  return historyIndex > 0;
}

export function canRedo(): boolean {
  return historyIndex < historyStack.length - 1;
}

export function redo(): boolean {
  if (historyIndex < historyStack.length - 1) {
    historyIndex++;
    restoreFromSnapshot(historyStack[historyIndex].stateStr);
    return true;
  }
  return false;
}

export function goToHistoryIndex(targetIndex: number): boolean {
  if (targetIndex < 0 || targetIndex >= historyStack.length || targetIndex === historyIndex) {
    return false;
  }
  historyIndex = targetIndex;
  restoreFromSnapshot(historyStack[historyIndex].stateStr);
  return true;
}

export function resetHistory(initialLabel = "Initial") {
  historyStack = [{ stateStr: JSON.stringify(settings), label: initialLabel }];
  historyIndex = 0;
}

export function getHistoryList(): { label: string; index: number; isCurrent: boolean }[] {
  return historyStack.map((item, idx) => ({
    label: item.label,
    index: idx,
    isCurrent: idx === historyIndex
  }));
}
