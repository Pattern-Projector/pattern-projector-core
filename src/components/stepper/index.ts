import { el } from "@/lib/dom";

/**
 * Reusable Stepper component for numerical inputs.
 * @param vertical - When true, rotates the decrease button icon 90° (for height dimensions).
 */
export function renderStepper(
  value: number,
  min: number | null,
  max: number | null,
  oninput: (val: number) => void,
  stepAmount: number = 1,
  vertical: boolean = false
) {
  const input = el("input", {
    type: "text",
    inputmode: "decimal",
    value: value.toString(),
    class: "stepper-input"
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

  const evaluateInput = () => {
    try {
      const sanitized = input.value.replace(/[^0-9\.+\-*\/() ]/g, '');
      if (!sanitized) return update(1, false);
      const evaluated = new Function(`return ${sanitized}`)();
      if (typeof evaluated === 'number' && !isNaN(evaluated) && isFinite(evaluated)) {
        update(evaluated, false);
      } else {
        update(parseFloat(input.value) || 1, false);
      }
    } catch {
      update(parseFloat(input.value) || 1, false);
    }
  };

  input.oninput = () => {
    const raw = input.value;
    // Allow the user to clear the field or start typing a negative number
    if (raw === '' || raw === '-') return;
    update(parseFloat(raw) || 1, true);
  };
  input.onblur = () => evaluateInput();
  input.onkeydown = (e: KeyboardEvent) => {
    if (e.key === "Enter") {
      evaluateInput();
      input.blur();
    }
  };

  let holdTimer: number | null = null;
  let holdInterval: number | null = null;
  let activePointerId: number | null = null;
  let cleanupDocListeners: (() => void) | null = null;

  const stopHold = () => {
    activePointerId = null;
    cleanupDocListeners?.();
    cleanupDocListeners = null;
    if (holdTimer !== null) {
      clearTimeout(holdTimer);
      holdTimer = null;
    }
    if (holdInterval !== null) {
      clearInterval(holdInterval);
      holdInterval = null;
    }
  };

  const startHold = (e: PointerEvent, delta: number) => {
    // Only primary button for mouse; ignore if already holding
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (activePointerId !== null) return;
    e.preventDefault();

    activePointerId = e.pointerId;

    // Listen at document level so we always catch the release,
    // even if the pointer leaves the button or the browser doesn't
    // deliver pointerup/pointercancel to the button itself.
    const onRelease = (ev: PointerEvent) => {
      if (ev.pointerId === activePointerId) stopHold();
    };
    document.addEventListener('pointerup', onRelease);
    document.addEventListener('pointercancel', onRelease);
    cleanupDocListeners = () => {
      document.removeEventListener('pointerup', onRelease);
      document.removeEventListener('pointercancel', onRelease);
    };

    const step = () => {
      if (!input.isConnected) return stopHold();
      update((parseFloat(input.value) || 1) + delta);
    };

    step();

    holdTimer = window.setTimeout(() => {
      holdInterval = window.setInterval(step, 60);
    }, 250);
  };

  const decreaseIconStyle = vertical ? "transform: rotate(90deg); display: inline-block;" : "";

  return el("div", { class: "stepper" }, [
    el(
      "button",
      {
        class: "stepper-btn",
        onpointerdown: (e: PointerEvent) => startHold(e, -stepAmount),
        oncontextmenu: (e: Event) => e.preventDefault(),
      },
      [el("span", { class: "material-symbols-rounded", style: decreaseIconStyle }, ["remove"])],
    ),
    input,
    el(
      "button",
      {
        class: "stepper-btn",
        onpointerdown: (e: PointerEvent) => startHold(e, stepAmount),
        oncontextmenu: (e: Event) => e.preventDefault(),
      },
      [el("span", { class: "material-symbols-rounded" }, ["add"])],
    ),
  ]);
}
