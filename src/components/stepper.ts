import { el } from "@/lib/dom";

/**
 * Reusable Stepper component for numerical inputs.
 */
export function renderStepper(
  value: number,
  min: number | null,
  max: number | null,
  oninput: (val: number) => void,
  stepAmount: number = 1
) {
  const input = el("input", {
    type: "number",
    value: value.toString(),
    class: "stepper-input",
    step: stepAmount.toString()
  }) as HTMLInputElement;
  if (min !== null) input.min = min.toString();
  if (max !== null) input.max = max.toString();

  const update = (val: number, fromInput = false) => {
    if (min !== null && val < min) val = min;
    if (max !== null && val > max) val = max;
    // Fix floating point math precision issues
    val = Math.round(val * 100000) / 100000;
    if (!fromInput) {
      input.value = val.toString();
    }
    oninput(val);
  };

  input.oninput = () => update(parseFloat(input.value) || 0, true);
  input.onblur = () => {
    input.value = (parseFloat(input.value) || 0).toString();
  };

  let holdTimer: number | null = null;
  let holdInterval: number | null = null;

  const stopHold = (e?: PointerEvent) => {
    if (holdTimer) {
      clearTimeout(holdTimer);
      holdTimer = null;
    }
    if (holdInterval) {
      clearInterval(holdInterval);
      holdInterval = null;
    }
    if (e?.target) {
      (e.target as HTMLElement).releasePointerCapture(e.pointerId);
    }
  };

  const startHold = (e: PointerEvent, delta: number) => {
    if (e.button !== 0) return;
    e.preventDefault();
    stopHold();

    (e.target as HTMLElement).setPointerCapture(e.pointerId);

    const step = () => {
      if (!input.isConnected) return stopHold();
      update((parseFloat(input.value) || 0) + delta);
    };

    step();

    holdTimer = window.setTimeout(() => {
      holdInterval = window.setInterval(() => {
        step();
      }, 60);
    }, 250);
  };

  return el("div", { class: "stepper" }, [
    el(
      "button",
      {
        class: "stepper-btn",
        onpointerdown: (e: PointerEvent) => startHold(e, -stepAmount),
        onpointerup: (e: PointerEvent) => stopHold(e),
        onpointercancel: (e: PointerEvent) => stopHold(e),
        oncontextmenu: (e: Event) => e.preventDefault(), // Prevent mobile context menu
      },
      [el("span", { class: "material-symbols-rounded" }, ["remove"])],
    ),
    input,
    el(
      "button",
      {
        class: "stepper-btn",
        onpointerdown: (e: PointerEvent) => startHold(e, stepAmount),
        onpointerup: (e: PointerEvent) => stopHold(e),
        onpointercancel: (e: PointerEvent) => stopHold(e),
        oncontextmenu: (e: Event) => e.preventDefault(),
      },
      [el("span", { class: "material-symbols-rounded" }, ["add"])],
    ),
  ]);
}
