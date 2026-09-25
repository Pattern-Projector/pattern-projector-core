
import { state } from "@/state";
import * as Engine from "@/views/trace-engine";
import type { TraceActions } from "@/views/trace-toolbar";
import type { TraceContext } from "./trace-types";
import { refreshInternal } from "./trace-rendering";

export function initTraceEvents(ctx: TraceContext, actions: TraceActions, toggleMode: () => void) {
  const { dom, vs } = ctx;
  const handleKeyDown = (e: KeyboardEvent) => {
    const active = document.activeElement;
    if (active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || (active as HTMLElement).isContentEditable)) return;

    if (e.metaKey || e.ctrlKey) {
      if (e.key === "z" || e.key === "Z") {
        e.preventDefault();
        if (e.shiftKey) {
          actions.redo();
        } else {
          actions.undo();
        }
        return;
      }
      if (e.key === "y" || e.key === "Y") {
        e.preventDefault();
        actions.redo();
        return;
      }
      return;
    }

    const key = e.key.toLowerCase();

    if (key === "r") {
      actions.rotate();
      return;
    }
    if (key === "c") {
      actions.fitToScreen();
      return;
    }

    if (vs.activeTab === "trace") {
      if (key === "v" || key === "s" || key === "1") {
        Engine.settings.activeTool = "select";
        Engine.settings.isAddingPoint = false;
        Engine.settings.currentTracePoints = [];
        refreshInternal(ctx, actions, toggleMode);
        return;
      }
      if (key === "p" || key === "2") {
        Engine.settings.activeTool = "trace";
        Engine.settings.isAddingPoint = false;
        Engine.settings.currentTracePoints = [];
        refreshInternal(ctx, actions, toggleMode);
        return;
      }
      if (key === "n" || key === "3") {
        Engine.settings.activeTool = "notch";
        Engine.settings.isAddingPoint = false;
        Engine.settings.currentTracePoints = [];
        refreshInternal(ctx, actions, toggleMode);
        return;
      }
      if (key === "g" || key === "4") {
        Engine.settings.activeTool = "grainline";
        Engine.settings.isAddingPoint = false;
        Engine.settings.currentTracePoints = [];
        refreshInternal(ctx, actions, toggleMode);
        return;
      }
      if (key === "t" || key === "5") {
        Engine.settings.activeTool = "text";
        Engine.settings.isAddingPoint = false;
        Engine.settings.currentTracePoints = [];
        refreshInternal(ctx, actions, toggleMode);
        return;
      }
      if (key === "m" || key === "6") {
        Engine.settings.activeTool = "stamp";
        Engine.settings.isAddingPoint = false;
        Engine.settings.currentTracePoints = [];
        refreshInternal(ctx, actions, toggleMode);
        return;
      }
      if (key === "a" || key === "7") {
        Engine.settings.activeTool = "seam_allowance";
        Engine.settings.isAddingPoint = false;
        Engine.settings.currentTracePoints = [];
        refreshInternal(ctx, actions, toggleMode);
        return;
      }

      if (key === "+" || key === "=") {
        if (Engine.settings.activeTool === "trace" && Engine.settings.lines.length > 0) {
          Engine.settings.isAddingPoint = !Engine.settings.isAddingPoint;
          Engine.saveSettings();
          refreshInternal(ctx, actions, toggleMode);
          return;
        } else if (Engine.settings.activeTool === "select" && Engine.settings.selectedLineIndex >= 0) {
          Engine.settings.isAddingPoint = !Engine.settings.isAddingPoint;
          Engine.saveSettings();
          refreshInternal(ctx, actions, toggleMode);
          return;
        }
      }
    }

    if (e.key === "Delete" || e.key === "Backspace") {
      let changed = false;
      if (Engine.settings.selectedLineIndex >= 0 || Engine.settings.selectedPathId) {
        Engine.recordSnapshot();
        const pathId = Engine.settings.selectedPathId || (Engine.settings.selectedLineIndex >= 0 ? Engine.settings.lines[Engine.settings.selectedLineIndex]?.pathId : null);
        if (pathId) {
          Engine.settings.lines = Engine.settings.lines.filter(l => l.pathId !== pathId);
        } else if (Engine.settings.selectedLineIndex >= 0) {
          Engine.settings.lines.splice(Engine.settings.selectedLineIndex, 1);
        }
        Engine.settings.selectedLineIndex = -1;
        Engine.settings.selectedPathId = null;
        changed = true;
      } else if (Engine.settings.selectedTextIndex >= 0) {
        Engine.recordSnapshot();
        Engine.settings.texts.splice(Engine.settings.selectedTextIndex, 1);
        Engine.settings.selectedTextIndex = -1;
        changed = true;
      } else if (Engine.settings.selectedStampIndex >= 0) {
        Engine.recordSnapshot();
        Engine.settings.stamps.splice(Engine.settings.selectedStampIndex, 1);
        Engine.settings.selectedStampIndex = -1;
        changed = true;
      }
      if (changed) {
        Engine.saveSettings();
        refreshInternal(ctx, actions, toggleMode);
      }
    }
  };

  window.addEventListener("keydown", handleKeyDown);
  return () => window.removeEventListener("keydown", handleKeyDown);
}
