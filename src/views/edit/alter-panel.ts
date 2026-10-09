import { el } from "@/lib/dom";
import { t } from "@/lib/i18n";
import { renderStepper } from "@/components/stepper";

export type AlterWizardMode = "none" | "slash_spread" | "join";

export interface AlterPanelCallbacks {
  onClose: () => void;
  onApply: () => void;
  onStepChange?: (step: string) => void;
}

export function createAlterPanel(
  mode: AlterWizardMode,
  callbacks: AlterPanelCallbacks
): HTMLElement {
  let stepIndex = 0;
  let spreadAmount = 1;
  let spreadUnit: "in" | "cm" = "in";
  let spreadDirection: "add" | "remove" = "add";

  const panel = el("div", {
    class: "alter-floating-panel",
    style: "position: absolute; bottom: 20px; right: 20px; width: 320px; background: var(--bg-panel); border: 2px solid var(--primary-contrast); border-radius: 12px; box-shadow: 0 8px 32px rgba(0,0,0,0.35); padding: 1rem; z-index: 100; display: flex; flex-direction: column; gap: 0.75rem;",
  });

  const slashSteps = [
    { title: "Select Group", desc: "Click on the pattern group you want to alter." },
    { title: "Draw Slash Line", desc: "Click and drag to draw a line across where you want to split or spread." },
    { title: "Set Spread Amount", desc: "Adjust the amount of spread to add or remove." },
  ];

  const joinSteps = [
    { title: "Select First Group", desc: "Click on the first pattern group." },
    { title: "Select Second Group", desc: "Click on the group you want to join to the first." },
    { title: "Align Seam Points", desc: "Click seam alignment points to snap the groups together." },
  ];

  function renderContent() {
    panel.innerHTML = "";
    const steps = mode === "slash_spread" ? slashSteps : joinSteps;
    const currentStep = steps[stepIndex] || steps[0];

    const header = el("div", {
      style: "display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid var(--border-color); padding-bottom: 0.5rem;",
    }, [
      el("div", { style: "display: flex; align-items: center; gap: 0.5rem;" }, [
        el("span", { class: "material-symbols-rounded", style: "color: var(--primary-contrast);" }, [
          mode === "slash_spread" ? "call_split" : "join",
        ]),
        el("strong", {}, [mode === "slash_spread" ? "Slash & Spread" : "Join Groups"]),
      ]),
      el("button", {
        class: "btn-ghost icon-only",
        style: "padding: 2px;",
        onclick: callbacks.onClose,
      }, [el("span", { class: "material-symbols-rounded" }, ["close"])]),
    ]);

    const progress = el("div", {
      style: "font-size: 0.75rem; color: var(--text-muted); font-weight: 600;",
    }, [`Step ${stepIndex + 1} of ${steps.length}: ${currentStep.title}`]);

    const desc = el("p", {
      style: "margin: 0; font-size: 0.85rem; color: var(--text-main); line-height: 1.4;",
    }, [currentStep.desc]);

    const controlsContainer = el("div", { style: "display: flex; flex-direction: column; gap: 0.5rem;" });

    if (mode === "slash_spread" && stepIndex === 2) {
      const stepper = renderStepper(spreadAmount, 0.1, 50, (val) => {
        spreadAmount = val;
      }, 0.25);

      const unitSelect = el("select", {
        class: "input-field",
        style: "width: 70px;",
        onchange: (e: Event) => {
          spreadUnit = (e.target as HTMLSelectElement).value as any;
        },
      }, [
        el("option", { value: "in" }, ["in"]),
        el("option", { value: "cm" }, ["cm"]),
      ]);

      const dirSelect = el("select", {
        class: "input-field",
        onchange: (e: Event) => {
          spreadDirection = (e.target as HTMLSelectElement).value as any;
        },
      }, [
        el("option", { value: "add" }, ["Add (Spread)"]),
        el("option", { value: "remove" }, ["Remove (Overlap)"]),
      ]);

      controlsContainer.appendChild(el("div", { style: "display: flex; gap: 0.5rem; align-items: center;" }, [
        stepper,
        unitSelect,
      ]));
      controlsContainer.appendChild(dirSelect);
    }

    const isLast = stepIndex === steps.length - 1;

    const footer = el("div", {
      style: "display: flex; justify-content: space-between; align-items: center; margin-top: 0.25rem; pt: 0.5rem; border-top: 1px solid var(--border-color);",
    }, [
      el("button", {
        class: "btn-ghost",
        disabled: stepIndex === 0,
        style: stepIndex === 0 ? "visibility: hidden;" : "",
        onclick: () => {
          if (stepIndex > 0) {
            stepIndex--;
            renderContent();
            callbacks.onStepChange?.(`step-${stepIndex}`);
          }
        },
      }, ["Back"]),
      isLast
        ? el("button", {
            class: "btn-primary",
            onclick: () => {
              callbacks.onApply();
              callbacks.onClose();
            },
          }, ["Apply Alteration"])
        : el("button", {
            class: "btn-primary",
            onclick: () => {
              stepIndex++;
              renderContent();
              callbacks.onStepChange?.(`step-${stepIndex}`);
            },
          }, ["Next →"]),
    ]);

    panel.appendChild(header);
    panel.appendChild(progress);
    panel.appendChild(desc);
    if (controlsContainer.children.length > 0) {
      panel.appendChild(controlsContainer);
    }
    panel.appendChild(footer);
  }

  renderContent();
  return panel;
}
