import { state } from "@/state";
import {
  t,
  getLanguage,
  setLanguage,
  SUPPORTED_LANGS,
  getLanguageName,
} from "@/lib/i18n";
import { el } from "@/lib/dom";
import * as Engine from "@/views/project-engine";

type SidebarSection = "main" | "language" | "settings" | "support" | "about" | "overlays" | "scale";
let currentSidebarSection: SidebarSection = "main";

export function toggleSidebar() {
  const existing = document.querySelector(".sidebar-overlay");
  if (existing) {
    existing.remove();
    return;
  }

  currentSidebarSection = "main";
  const container = document.body;

  const updateSidebar = () => {
    const existingSidebar = document.querySelector(".sidebar-overlay");
    if (existingSidebar) {
      existingSidebar.replaceWith(renderSidebar());
    }
  };

  const renderSectionContent = (): Node[] => {
    switch (currentSidebarSection) {
      case "main":
        return [
          menuItem("language", "language", () => {
            currentSidebarSection = "language";
            updateSidebar();
          }),
          menuItem("grid_on", "overlays", () => {
            currentSidebarSection = "overlays";
            updateSidebar();
          }),
          menuItem("aspect_ratio", "scale", () => {
            currentSidebarSection = "scale";
            updateSidebar();
          }),
          menuItem("description", "docs", () =>
            window.open(
              "https://github.com/Pattern-Projector/pattern-projector-core",
              "_blank",
            ),
          ),
          menuItem("settings", "settings", () => {
            currentSidebarSection = "settings";
            updateSidebar();
          }),
          menuItem("favorite", "support", () => {
            currentSidebarSection = "support";
            updateSidebar();
          }),
          menuItem("info", "about", () => {
            currentSidebarSection = "about";
            updateSidebar();
          }),
        ];
      case "language":
        return SUPPORTED_LANGS.map((lang) => {
          const isSelected = getLanguage() === lang;
          return el(
            "button",
            {
              class: `menu-item ${isSelected ? "active" : ""}`,
              style: isSelected
                ? "background: rgba(126, 34, 206, 0.15); font-weight: 600; color: var(--primary);"
                : "",
              onclick: () => {
                setLanguage(lang);
                state.triggerNotify();
                // Optionally return to main or stay here. Closing for now.
                const overlay = document.querySelector(".sidebar-overlay");
                if (overlay) overlay.remove();
              },
            },
            [
              getLanguageName(lang),
              isSelected
                ? el(
                    "span",
                    {
                      class: "material-symbols-rounded",
                      style: "margin-left: auto; font-size: 1.2rem;",
                    },
                    ["check"],
                  )
                : "",
            ].filter(Boolean) as (Node | string)[],
          );
        });
      case "overlays":
        const overlayToggle = (key: keyof Engine.ProjectSettings, icon: string, label: string) => {
          const isActive = !!Engine.settings[key];
          return el("button", { 
            class: `menu-item ${isActive ? "active" : ""}`,
            onclick: () => {
              (Engine.settings as any)[key] = !isActive;
              Engine.saveSettings();
              state.triggerNotify();
              updateSidebar();
            }
          }, [
            el("span", { class: "material-symbols-rounded" }, [icon]),
            t(`Header.${label}`),
            el("span", { 
              class: "material-symbols-rounded", 
              style: "margin-left: auto;" 
            }, [isActive ? "toggle_on" : "toggle_off"]),
          ]);
        };

        return [
          overlayToggle("showGrid", "grid_on", "overlayOptionGrid"),
          overlayToggle("showBorder", "frame_inspect", "overlayOptionBorder"),
          overlayToggle("showPaper", "description", "overlayOptionPaper"),
          overlayToggle("showFlipLines", "Center_Focus_Strong", "overlayOptionFliplines"),
          overlayToggle("showWrongSide", "texture", "overlayOptionFlippedPattern"),
        ];
      case "scale":
        return [
          el("button", { 
            class: "menu-item", 
            onclick: () => {
              Engine.settings.showScaleMenu = true;
              Engine.settings.showLineSettings = false; // Hide others
              Engine.settings.showGuideline = false;
              state.triggerNotify();
              document.querySelector(".sidebar-overlay")?.remove();
            } 
          }, [
            el("span", { class: "material-symbols-rounded" }, ["edit"]),
            t("Core.editScale")
          ]),
          el("button", { 
            class: "menu-item", 
            onclick: () => {
              Engine.session.isScaleWarningDismissed = true;
              state.triggerNotify();
              document.querySelector(".sidebar-overlay")?.remove();
            } 
          }, [
            el("span", { class: "material-symbols-rounded" }, ["notifications_off"]),
            t("Core.hideScaleWarning")
          ])
        ];
      case "settings": {
        const isMenuBottom = document.documentElement.dataset.menuPosition === "bottom";
        return [
          el("button", { 
            class: `menu-item ${isMenuBottom ? "active" : ""}`,
            onclick: () => {
              const newPos = isMenuBottom ? "top" : "bottom";
              document.documentElement.dataset.menuPosition = newPos;
              localStorage.setItem("menuPosition", newPos);
              state.triggerNotify();
              updateSidebar();
            }
          }, [
            el("span", { class: "material-symbols-rounded" }, [isMenuBottom ? "vertical_align_top" : "vertical_align_bottom"]),
            t(`Header.${isMenuBottom ? "menuPositionTop" : "menuPositionBottom"}`),
            el("span", { 
              class: "material-symbols-rounded", 
              style: "margin-left: auto;" 
            }, [isMenuBottom ? "toggle_on" : "toggle_off"]),
          ])
        ];
      }
      default:
        return [
          el("div", { style: "padding: 1.5rem; color: #64748b;" }, [
            "Coming soon...",
          ]),
        ];
    }
  };

  const menuItem = (icon: string, labelKey: string, onclick: () => void) =>
    el("button", { class: "menu-item", onclick }, [
      el("span", { class: "material-symbols-rounded" }, [icon]),
      t(`Core.${labelKey}`),
      el(
        "span",
        {
          class: "material-symbols-rounded",
          style: "margin-left: auto; font-size: 1.2rem; opacity: 0.5;",
        },
        ["chevron_right"],
      ),
    ]);

  const renderSidebar = () => {
    const sidebarOverlay = el(
      "div",
      {
        class: "sidebar-overlay",
        onclick: (e: Event) => {
          if (e.target === sidebarOverlay) sidebarOverlay.remove();
        },
      },
      [
        el("div", { class: "sidebar-drawer" }, [
          el(
            "div",
            { class: "sidebar-header" },
            [
              currentSidebarSection !== "main"
                ? el(
                    "button",
                    {
                      class: "btn-ghost",
                      style: "padding: 0 0.5rem; height: 32px;",
                      onclick: (e: Event) => {
                        e.stopPropagation();
                        currentSidebarSection = "main";
                        updateSidebar();
                      },
                    },
                    [
                      el("span", { class: "material-symbols-rounded" }, [
                        "arrow_back",
                      ]),
                    ],
                  )
                : null,
              el("h2", { style: "margin: 0; font-size: 1.25rem;" }, [
                t(
                  `Core.${currentSidebarSection === "main" ? "menu" : currentSidebarSection}`,
                ),
              ]),
              el(
                "button",
                {
                  class: "btn-ghost",
                  style:
                    "padding: 0 0.5rem; height: 32px; margin-left: auto; color: var(--text-main) !important;",
                  title: t("General.close"),
                  onclick: (e: Event) => {
                    e.stopPropagation();
                    document.querySelector(".sidebar-overlay")?.remove();
                  },
                },
                [el("span", { class: "material-symbols-rounded" }, ["close"])],
              ),
            ].filter(Boolean) as Node[],
          ),
          el("div", { class: "sidebar-content" }, renderSectionContent()),
        ]),
      ],
    );
    return sidebarOverlay;
  };

  container.appendChild(renderSidebar());
}
