import { el } from "@/lib/dom";

/**
 * Reusable Stepper component for numerical inputs.
 */
export function renderStepper(
  value: number,
  min: number | null,
  max: number | null, // Added max parameter
  oninput: (val: number) => void,
) {
  const input = el("input", {
    type: "number",
    value: value.toString(),
    class: "stepper-input",
  }) as HTMLInputElement;
  if (min !== null) input.min = min.toString();
  if (max !== null) input.max = max.toString(); // Set max attribute

  const update = (val: number) => {
    if (min !== null && val < min) val = min;
    if (max !== null && val > max) val = max; // Clamp to max
    input.value = val.toString();
    oninput(val);
  };

  input.oninput = () => update(parseInt(input.value) || 0);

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
    // Ensure any previous hold is stopped before starting a new one
    stopHold();

    (e.target as HTMLElement).setPointerCapture(e.pointerId);

    const step = () => {
      // Check if element is still in DOM to prevent memory leaks/zombie updates
      if (!input.isConnected) return stopHold();
      update((parseInt(input.value) || 0) + delta);
    };

    step();

    // Wait before starting the rapid repeat
    holdTimer = window.setTimeout(() => {
      holdInterval = window.setInterval(() => {
        step();
      }, 60); // Balanced repeat speed for better control
    }, 250); // Standard delay before repeating
  };

  return el("div", { class: "stepper" }, [
    el(
      "button",
      {
        class: "stepper-btn",
        onpointerdown: (e: PointerEvent) => startHold(e, -1),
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
        onpointerdown: (e: PointerEvent) => startHold(e, 1),
        onpointerup: (e: PointerEvent) => stopHold(e),
        onpointercancel: (e: PointerEvent) => stopHold(e),
        oncontextmenu: (e: Event) => e.preventDefault(),
      },
      [el("span", { class: "material-symbols-rounded" }, ["add"])],
    ),
  ]);
}
