import { state } from "@/state";
import { t } from "@/lib/i18n";
import { el } from "@/lib/dom";

export function renderViewSelector() {
  const hasFile = state.currentFileName !== "";
  const fileName = state.currentFileName.toLowerCase();
  const isPDF = fileName.endsWith(".pdf");
  const isSVG = fileName.endsWith(".svg");

  const views: { value: string; label: string; disabled: boolean }[] = [
    { value: "load", label: t("Core.viewLoad"), disabled: false },
    {
      value: "prep",
      label: t("Core.viewStitch"),
      disabled: !isPDF || !hasFile,
    },
    {
      value: "trace",
      label: t("Core.viewTrace"),
      disabled: !hasFile,
    },
    {
      value: "project",
      label: t("Core.viewProject"),
      disabled: !hasFile && !isSVG,
    },
  ];

  // Ensure the current view is in the list, if it's special (like info)
  if (!views.find((v) => v.value === state.view)) {
    views.unshift({
      value: state.view,
      label: state.view.toUpperCase(),
      disabled: false,
    });
  }

  const currentViewLabel =
    views.find((v) => v.value === state.view)?.label ||
    state.view.toUpperCase();

  let dropdown: HTMLElement;

  const closeHandler = (e: MouseEvent) => {
    if (!dropdown.contains(e.target as Node)) {
      dropdown.classList.remove("open");
      document.removeEventListener("click", closeHandler);
    }
  };

  dropdown = el("div", { class: "custom-dropdown" }, [
    el(
      "div",
      {
        class: "dropdown-trigger",
        onclick: (e: Event) => {
          e.stopPropagation();
          const isOpen = dropdown.classList.toggle("open");
          if (isOpen) {
            document.addEventListener("click", closeHandler);
          } else {
            document.removeEventListener("click", closeHandler);
          }
        },
      },
      [
        el("span", {}, [currentViewLabel]),
        el("span", { class: "material-symbols-rounded" }, ["expand_more"]),
      ],
    ),
    el(
      "div",
      { class: "dropdown-menu" },
      views.map((v) => {
        const isActive = state.view === v.value;
        return el(
          "div",
          {
            class: `dropdown-item ${isActive ? "active" : ""} ${v.disabled ? "disabled" : ""}`,
            title: v.disabled ? t("Core.noFileTooltip") : "",
            onclick: (e: Event) => {
              e.stopPropagation();
              if (v.disabled) return;
              state.view = v.value as any;
              state.triggerNotify();
            },
          },
          [v.label],
        );
      }),
    ),
  ]);

  return dropdown;
}
