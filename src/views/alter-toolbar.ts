import { el } from "@/lib/dom";
import type { 
  AlterState, AlterActions, SpreadUnit, SpreadDirection 
} from "@/views/alter-engine";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { renderDropdown } from "@/components/dropdown";
import { renderStepper } from "@/components/stepper";
import { renderToolbar } from "@/components/toolbar";
import { t } from "@/lib/i18n";

export function renderAlterToolbar(
  state: AlterState,
  actions: AlterActions,
) {
  const contentItems: HTMLElement[] = [];
  const globalActions: HTMLElement[] = [];

  if (state.mode === "none") {
    contentItems.push(
      el("div", { style: "display: flex; gap: 8px; padding: 0 1rem 0.5rem;" }, [
        el("button", {
          class: "btn-primary",
          onclick: () => actions.setMode("slash_spread"),
          style: "height: 36px; padding: 0 16px;"
        }, ["Slash & Spread"]),
        el("button", {
          class: "btn-primary",
          onclick: () => actions.setMode("join"),
          style: "height: 36px; padding: 0 16px;"
        }, ["Join Pieces"])
      ])
    );
  } else if (state.mode === "slash_spread") {
    const actionRow = el("div", { style: "display: flex; align-items: center; gap: 8px; padding: 0 1rem 0.75rem; flex-wrap: wrap;" });
    
    actionRow.appendChild(
      el("button", {
        class: "btn-ghost",
        title: "Cancel",
        onclick: () => actions.cancel(),
        style: "height: 36px; width: 36px; padding: 0; display: flex; justify-content: center; align-items: center; color: var(--primary-contrast);",
      }, [el("span", { class: "material-symbols-rounded" }, ["close"])])
    );

    if (state.slashSpreadStep === "select") {
      actionRow.appendChild(
        el("button", {
          class: "btn-primary",
          onclick: () => actions.confirmSelection(),
          style: "height: 36px; padding: 0 16px;",
        }, [
          el("span", { class: "material-symbols-rounded", style: "font-size: 1.1rem; margin-right: 4px;" }, ["visibility_off"]),
          "Isolate Piece"
        ])
      );
    }
    
    if (state.slashSpreadStep === "pivot" || state.slashSpreadStep === "spread" || state.slashSpreadStep === "apply") {
      const typeSelect = renderDropdown(
        [
          { value: "pivot", label: "Pivot Spread" },
          { value: "parallel", label: "Parallel Spread" },
        ],
        state.spreadType,
        (val: string) => actions.setSpreadType(val as any)
      );
      typeSelect.style.marginRight = "8px";
      actionRow.appendChild(typeSelect);
    }

    if (state.slashSpreadStep === "apply") {
      const amountInput = renderStepper(
        state.spreadAmount,
        0,
        null,
        (val: number) => {
          state.spreadAmount = val;
          localStorage.setItem(STORAGE_KEYS.SPREAD_AMOUNT, String(val));
        },
        0.1
      );
      amountInput.id = "spread-amount-input";

      const unitSelect = renderDropdown(
        [
          { value: "cm", label: "cm" },
          { value: "in", label: "in" },
        ],
        state.spreadUnit,
        (val: string) => {
          state.spreadUnit = val as SpreadUnit;
          localStorage.setItem(STORAGE_KEYS.SPREAD_UNIT, val);
        }
      );
      unitSelect.style.width = "64px";

      const dirSelect = renderDropdown(
        [
          { value: "add", label: "Add" },
          { value: "remove", label: "Remove" },
        ],
        state.spreadDirection,
        (val: string) => {
          state.spreadDirection = val as SpreadDirection;
          localStorage.setItem(STORAGE_KEYS.SPREAD_DIRECTION, val);
        }
      );
      dirSelect.style.width = "100px";

      actionRow.appendChild(amountInput);
      actionRow.appendChild(unitSelect);
      actionRow.appendChild(dirSelect);
      
      actionRow.appendChild(
        el("button", {
          class: "btn-ghost",
          title: "Apply Spread",
          style: "height: 36px; width: 36px; padding: 0; display: flex; justify-content: center; align-items: center; color: var(--primary-contrast);",
          onclick: () => actions.applySpread(
            state.spreadAmount || 0,
            state.spreadUnit,
            state.spreadDirection,
          ),
        }, [el("span", { class: "material-symbols-rounded" }, ["check"])])
      );
    }
    
    if (state.slashSpreadStep === "apply") {
       globalActions.push(
          el("button", {
            class: "btn-ghost",
            title: "Export Pattern",
            style: "height: 36px; width: 36px; padding: 0; display: flex; justify-content: center; align-items: center;",
            onclick: () => actions.exportSvg(),
          }, [
            el("span", { class: "material-symbols-rounded" }, ["download"])
          ])
        );
    }
    contentItems.push(actionRow);
  } else if (state.mode === "join") {
    const actionRow = el("div", { style: "display: flex; align-items: center; gap: 8px; padding: 0 1rem 0.75rem; flex-wrap: wrap;" });
    
    actionRow.appendChild(
      el("button", {
        class: "btn-ghost",
        title: "Cancel",
        onclick: () => actions.cancel(),
        style: "height: 36px; width: 36px; padding: 0; display: flex; justify-content: center; align-items: center; color: var(--primary-contrast);",
      }, [el("span", { class: "material-symbols-rounded" }, ["close"])])
    );

    if (state.joinStep === "select1") {
      actionRow.appendChild(
        el("button", {
          class: "btn-primary",
          onclick: () => actions.confirmSelection(),
          style: "height: 36px; padding: 0 16px;",
        }, ["Confirm First Piece"])
      );
    } else if (state.joinStep === "select2") {
      actionRow.appendChild(
        el("button", {
          class: "btn-primary",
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
          class: "btn-ghost",
          title: "Join Pieces",
          onclick: () => actions.applyJoin(),
          style: "height: 36px; width: 36px; padding: 0; display: flex; justify-content: center; align-items: center; color: var(--primary-contrast);",
        }, [el("span", { class: "material-symbols-rounded" }, ["check"])])
      );
      
      globalActions.push(
          el("button", {
            class: "btn-ghost",
            title: "Export Pattern",
            style: "height: 36px; width: 36px; padding: 0; display: flex; justify-content: center; align-items: center;",
            onclick: () => actions.exportSvg(),
          }, [
            el("span", { class: "material-symbols-rounded" }, ["download"])
          ])
        );
    }
    contentItems.push(actionRow);
  }

  let currentInstructions = "";
  if (state.mode === "none") {
    currentInstructions = t("Alter.chooseType");
  } else if (state.mode === "slash_spread") {
    if (state.slashSpreadStep === "select") currentInstructions = t("Alter.SlashSpread.select");
    else if (state.slashSpreadStep === "slash") currentInstructions = t("Alter.SlashSpread.slash");
    else if (state.slashSpreadStep === "pivot") currentInstructions = t("Alter.SlashSpread.pivot");
    else if (state.slashSpreadStep === "spread") currentInstructions = t("Alter.SlashSpread.spread");
    else currentInstructions = t("Alter.SlashSpread.apply");
  } else if (state.mode === "join") {
    if (state.joinStep === "select1") currentInstructions = t("Alter.Join.select1");
    else if (state.joinStep === "select2") currentInstructions = t("Alter.Join.select2");
    else if (state.joinStep === "points1") currentInstructions = t("Alter.Join.points1");
    else if (state.joinStep === "points2") currentInstructions = t("Alter.Join.points2");
    else currentInstructions = t("Alter.Join.apply");
  }

  const floatingBox = currentInstructions ? el("div", {
    class: "alter-steps-container",
    style: "position: fixed; bottom: 2rem; right: 2rem; background: var(--card-bg); padding: 1rem 1.5rem; border-radius: 12px; box-shadow: 0 4px 12px var(--shadow-color); display: flex; align-items: center; gap: 1rem; z-index: 100;"
  }, [
    el("span", { style: "font-weight: 500; color: var(--text-main);" }, [currentInstructions])
  ]) : null;

  const result: any[] = [
    renderToolbar(contentItems, globalActions)
  ];
  if (floatingBox) result.push(floatingBox);

  return el("div", { style: "width: 100%; display: flex; flex-direction: column;" }, result);
}
