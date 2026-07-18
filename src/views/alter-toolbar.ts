import { el } from "@/lib/dom";

export type AlterationMode = "none" | "slash_spread" | "join";
export type SlashSpreadStep = "select" | "slash" | "pivot" | "spread" | "apply";
export type JoinStep = "select1" | "select2" | "line1" | "line2" | "apply";

export type SpreadUnit = "cm" | "in";
export type SpreadDirection = "add" | "remove";

export interface AlterState {
  mode: AlterationMode;
  slashSpreadStep: SlashSpreadStep;
  joinStep: JoinStep;
  spreadAmount: number;
  spreadUnit: SpreadUnit;
  spreadDirection: SpreadDirection;
}

export interface AlterActions {
  setMode: (mode: AlterationMode) => void;
  cancel: () => void;
  confirmSelection: () => void;
  applySpread: (amount: number, unit: SpreadUnit, direction: SpreadDirection) => void;
  applyJoin: () => void;
  exportSvg: () => void;
  done: () => void;
}

export function renderAlterToolbar(
  state: AlterState,
  actions: AlterActions,
) {
  const contentItems: HTMLElement[] = [];

  if (state.mode === "none") {
    contentItems.push(
      el("div", { class: "tool-instructions", style: "padding: 0.5rem 1rem; color: var(--text-secondary); font-weight: 500;" }, ["Choose an alteration type:"]),
      el("div", { style: "display: flex; gap: 8px; padding: 0 1rem 0.5rem;" }, [
        el("button", {
          class: "md-btn primary",
          onclick: () => actions.setMode("slash_spread"),
          style: "height: 36px; padding: 0 16px;"
        }, ["Slash & Spread"]),
        el("button", {
          class: "md-btn primary",
          onclick: () => actions.setMode("join"),
          style: "height: 36px; padding: 0 16px;"
        }, ["Join Pieces"])
      ])
    );
  } else if (state.mode === "slash_spread") {
    let instructions = "";
    if (state.slashSpreadStep === "select") instructions = "Step 1: Draw a loop around lines to isolate a pattern piece.";
    else if (state.slashSpreadStep === "slash") instructions = "Step 2: Draw a line across the isolated piece to slash it.";
    else if (state.slashSpreadStep === "pivot") instructions = "Step 3: Click anywhere on the slash line to set the pivot point.";
    else if (state.slashSpreadStep === "spread") instructions = "Step 4: Click elsewhere on the slash line to set the spread point.";
    else instructions = "Step 5: Enter an amount and click Apply.";

    contentItems.push(
      el("div", { class: "tool-instructions", style: "padding: 0.5rem 1rem; color: var(--text-secondary);" }, [instructions])
    );

    const actionRow = el("div", { style: "display: flex; align-items: center; gap: 8px; padding: 0 1rem 0.75rem; flex-wrap: wrap;" });
    
    actionRow.appendChild(
      el("button", {
        class: "md-btn",
        onclick: () => actions.cancel(),
        style: "height: 36px; padding: 0 16px;",
      }, ["Cancel"])
    );

    if (state.slashSpreadStep === "select") {
      actionRow.appendChild(
        el("button", {
          class: "md-btn primary",
          onclick: () => actions.confirmSelection(),
          style: "height: 36px; padding: 0 16px;",
        }, [
          el("span", { class: "material-symbols-rounded", style: "font-size: 1.1rem; margin-right: 4px;" }, ["visibility_off"]),
          "Isolate Piece"
        ])
      );
    } else if (state.slashSpreadStep === "apply") {
      const amountInput = el("input", {
        id: "spread-amount-input",
        type: "number",
        value: String(state.spreadAmount),
        min: "0",
        step: "0.1",
        class: "technical-input toolbar-input",
        style: "width: 70px;",
        oninput: (e: Event) => {
          const val = parseFloat((e.target as HTMLInputElement).value) || 0;
          state.spreadAmount = val;
          localStorage.setItem("spreadAmount", String(val));
        }
      }, []) as HTMLInputElement;

      const unitSelect = el("select", {
        class: "technical-input toolbar-input",
        style: "width: 64px;",
        onchange: (e: Event) => {
          const val = (e.target as HTMLSelectElement).value as SpreadUnit;
          state.spreadUnit = val;
          localStorage.setItem("spreadUnit", val);
        }
      }, [
        el("option", { value: "cm", ...(state.spreadUnit === "cm" ? { selected: true } : {}) }, ["cm"]),
        el("option", { value: "in", ...(state.spreadUnit === "in" ? { selected: true } : {}) }, ["in"]),
      ]) as HTMLSelectElement;

      const dirSelect = el("select", {
        class: "technical-input toolbar-input",
        style: "width: 100px;",
        onchange: (e: Event) => {
          const val = (e.target as HTMLSelectElement).value as SpreadDirection;
          state.spreadDirection = val;
          localStorage.setItem("spreadDirection", val);
        }
      }, [
        el("option", { value: "add", ...(state.spreadDirection === "add" ? { selected: true } : {}) }, ["Add"]),
        el("option", { value: "remove", ...(state.spreadDirection === "remove" ? { selected: true } : {}) }, ["Remove"]),
      ]) as HTMLSelectElement;

      actionRow.appendChild(amountInput);
      actionRow.appendChild(unitSelect);
      actionRow.appendChild(dirSelect);
      
      actionRow.appendChild(
        el("button", {
          class: "md-btn primary",
          style: "height: 36px; padding: 0 16px;",
          onclick: () => actions.applySpread(
            parseFloat(amountInput.value) || 0,
            unitSelect.value as SpreadUnit,
            dirSelect.value as SpreadDirection,
          ),
        }, ["Apply"])
      );
    }
    
    if (state.slashSpreadStep === "apply") {
       actionRow.appendChild(
          el("button", {
            class: "md-btn",
            style: "height: 36px; padding: 0 16px; gap: 6px; margin-left: auto;",
            onclick: () => actions.exportSvg(),
          }, [
            el("span", { class: "material-symbols-rounded", style: "font-size: 1.1rem;" }, ["download"]),
            "Export SVG",
          ])
        );
    }
    contentItems.push(actionRow);
  } else if (state.mode === "join") {
    let instructions = "";
    if (state.joinStep === "select1") instructions = "Step 1: Draw a loop around the FIRST piece you want to join.";
    else if (state.joinStep === "select2") instructions = "Step 2: Draw a loop around the SECOND piece you want to join.";
    else if (state.joinStep === "line1") instructions = "Step 3: Draw a line on the FIRST piece along the edge to join (Start to End).";
    else if (state.joinStep === "line2") instructions = "Step 4: Draw a matching line on the SECOND piece (Start to End).";
    else instructions = "Step 5: Click Join Pieces to align them.";

    contentItems.push(
      el("div", { class: "tool-instructions", style: "padding: 0.5rem 1rem; color: var(--text-secondary);" }, [instructions])
    );

    const actionRow = el("div", { style: "display: flex; align-items: center; gap: 8px; padding: 0 1rem 0.75rem; flex-wrap: wrap;" });
    
    actionRow.appendChild(
      el("button", {
        class: "md-btn",
        onclick: () => actions.cancel(),
        style: "height: 36px; padding: 0 16px;",
      }, ["Cancel"])
    );

    if (state.joinStep === "select1") {
      actionRow.appendChild(
        el("button", {
          class: "md-btn primary",
          onclick: () => actions.confirmSelection(),
          style: "height: 36px; padding: 0 16px;",
        }, ["Confirm First Piece"])
      );
    } else if (state.joinStep === "select2") {
      actionRow.appendChild(
        el("button", {
          class: "md-btn primary",
          onclick: () => actions.confirmSelection(),
          style: "height: 36px; padding: 0 16px;",
        }, [
          el("span", { class: "material-symbols-rounded", style: "font-size: 1.1rem; margin-right: 4px;" }, ["visibility_off"]),
          "Isolate Pieces"
        ])
      );
    } else if (state.joinStep === "apply") {
      actionRow.appendChild(
        el("button", {
          class: "md-btn primary",
          onclick: () => actions.applyJoin(),
          style: "height: 36px; padding: 0 16px;",
        }, ["Join Pieces"])
      );
      
      actionRow.appendChild(
          el("button", {
            class: "md-btn",
            style: "height: 36px; padding: 0 16px; gap: 6px; margin-left: auto;",
            onclick: () => actions.exportSvg(),
          }, [
            el("span", { class: "material-symbols-rounded", style: "font-size: 1.1rem;" }, ["download"]),
            "Export SVG",
          ])
        );
    }
    contentItems.push(actionRow);
  }

  return el("div", { class: "app-toolbar" }, [
    el("div", { class: "toolbar-section" }, [
      el("div", { class: "toolbar-menu-content" }, contentItems)
    ])
  ]);
}
