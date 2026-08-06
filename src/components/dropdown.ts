import { el } from "@/lib/dom";

export interface DropdownOption {
  value: string;
  label: string;
  disabled?: boolean;
  title?: string;
}

/**
 * Shared Dropdown component used for view selection and tool configuration.
 */
export function renderDropdown(
  options: DropdownOption[],
  currentValue: string,
  onchange: (val: string) => void,
  triggerPrefix?: HTMLElement,
) {
  const currentLabel =
    options.find((o) => o.value === currentValue)?.label || currentValue;
  let dropdownNode: HTMLElement;

  const closeHandler = (e: MouseEvent) => {
    if (!dropdownNode.contains(e.target as Node)) {
      dropdownNode.classList.remove("open");
      document.removeEventListener("click", closeHandler);
    }
  };

  dropdownNode = el("div", { class: "custom-dropdown" }, [
    el(
      "div",
      {
        class: "dropdown-trigger",
        onclick: (e) => {
          e.stopPropagation();
          const isOpen = dropdownNode.classList.toggle("open");
          if (isOpen) {
            document.addEventListener("click", closeHandler);
          } else {
            document.removeEventListener("click", closeHandler);
          }
        },
      },
      [
        ...(triggerPrefix ? [triggerPrefix] : []),
        el("span", { class: "dropdown-label" }, [currentLabel]),
        el("span", { class: "material-symbols-rounded" }, ["expand_more"]),
      ],
    ),
    el(
      "div",
      { class: "dropdown-menu" },
      options.map((o) => {
        const isActive = o.value === currentValue;
        return el(
          "div",
          {
            class: `dropdown-item ${isActive ? "active" : ""} ${o.disabled ? "disabled" : ""}`,
            title: o.title || "",
            onclick: (e: Event) => {
              e.stopPropagation();
              if (o.disabled) return;
              onchange(o.value);
              dropdownNode.classList.remove("open");
              document.removeEventListener("click", closeHandler);
            },
          },
          [o.label],
        );
      }),
    ),
  ]);

  return dropdownNode;
}
