import { el } from "@/lib/dom";

/**
 * Reusable Stepper component for numerical inputs.
 */
export function renderStepper(
  value: number,
  min: number | null,
  oninput: (val: number) => void,
) {
  const input = el("input", {
    type: "number",
    value: value.toString(),
    class: "stepper-input",
  }) as HTMLInputElement;
  if (min !== null) input.min = min.toString();

  const update = (val: number) => {
    if (min !== null && val < min) val = min;
    input.value = val.toString();
    oninput(val);
  };

  input.oninput = () => update(parseInt(input.value) || 0);

  return el("div", { class: "stepper" }, [
    el(
      "button",
      {
        class: "stepper-btn",
        onclick: () => update(parseInt(input.value) - 1),
      },
      [el("span", { class: "material-symbols-rounded" }, ["remove"])],
    ),
    input,
    el(
      "button",
      {
        class: "stepper-btn",
        onclick: () => update(parseInt(input.value) + 1),
      },
      [el("span", { class: "material-symbols-rounded" }, ["add"])],
    ),
  ]);
}
