import { state } from "@/state";
import {
  t,
  getLanguage,
  setLanguage,
  SUPPORTED_LANGS,
  getLanguageName,
} from "@/lib/i18n";
import { el, isFullscreen, requestFullscreen, exitFullscreen } from "@/lib/dom";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import * as Engine from "@/views/project/engine";
import { isViewSupported } from "@/lib/file-utils";

import docsSections from "@/docs.md";

type SidebarSection = "main" | "language" | "settings" | "support" | "about" | "overlays" | "scale" | "docs";
let currentSidebarSection: SidebarSection = "main";

export function openDocs(section?: string) {
  const existing = document.querySelector(".sidebar-overlay");
  if (existing) {
    existing.remove();
  }
  toggleSidebar("docs");
  if (section) {
    setTimeout(() => {
      const el = document.getElementById(`docs-${section}`);
      if (el) {
        if (el.tagName === 'DETAILS') {
          (el as HTMLDetailsElement).open = true;
        }
        el.scrollIntoView({ behavior: 'smooth' });
      }
    }, 100);
  }
}

export function toggleSidebar(initialSection: SidebarSection = "main") {
  const existing = document.querySelector(".sidebar-overlay");
  if (existing) {
    existing.remove();
    return;
  }

  currentSidebarSection = initialSection;
  const container = document.body;

  const updateSidebar = () => {
    const existingSidebar = document.querySelector(".sidebar-overlay");
    if (existingSidebar) {
      existingSidebar.replaceWith(renderSidebar());
    }
  };

  const renderSectionContent = (): Node[] => {
    switch (currentSidebarSection) {
      case "main": {
        const fileName = state.currentFileName;
        const mimeType = state.fileData?.type;

        // Navigation section
        const navItems = [];
        navItems.push(
          el("button", {
            class: `menu-item ${state.view === "load" ? "active" : ""}`,
            onclick: () => { toggleSidebar(); state.view = "load"; }
          }, [
            el("span", { class: "material-symbols-rounded" }, ["home"]),
            t("Core.viewLoad") || "Home"
          ])
        );

        
        const canEdit = isViewSupported("edit", fileName, mimeType);
        if (canEdit) {
          navItems.push(
            el("button", {
              class: `menu-item ${state.view === "edit" ? "active" : ""}`,
              onclick: () => { toggleSidebar(); state.view = "edit"; }
            }, [
              el("span", { class: "material-symbols-rounded" }, ["edit"]),
              t("Core.viewEdit") || "Edit"
            ])
          );
        }

        const canProject = isViewSupported("project", fileName, mimeType);
        if (canProject) {
          navItems.push(
            el("button", {
              class: `menu-item ${state.view === "project" && !Engine.settings.isCalibrating ? "active" : ""}`,
              onclick: () => {
                toggleSidebar();
                if (state.view === "project") {
                  if (Engine.settings.isCalibrating) {
                    Engine.settings.isCalibrating = false;
                    state.triggerNotify();
                  }
                } else {
                  state.view = "project";
                }
              }
            }, [
              el("span", { class: "material-symbols-rounded" }, ["videocam"]),
              t("Header.project") || "Project"
            ])
          );
        }

        if (state.view === "project") {
          navItems.push(
            el("button", {
              class: `menu-item ${Engine.settings.isCalibrating ? "active" : ""}`,
              onclick: () => {
                toggleSidebar();
                if (!Engine.settings.isCalibrating) {
                  Engine.settings.isCalibrating = true;
                  state.triggerNotify();
                }
              }
            }, [
              el("span", { class: "material-symbols-rounded" }, ["square_foot"]),
              t("Core.viewCalibrate") || "Calibrate"
            ])
          );
        }

        const navSection = [
          ...navItems,
          el("hr", { class: "menu-divider" })
        ];

        const themes = ["light", "dark", "green"] as const;
        const currentTheme =
          (document.documentElement.dataset.theme as (typeof themes)[number]) ||
          "light";

        const themeIcons: Record<(typeof themes)[number], string> = {
          light: "light_mode",
          dark: "dark_mode",
          green: "invert_colors",
        };

        const themeTitles: Record<(typeof themes)[number], string> = {
          light: t("Header.themeLight"),
          dark: t("Header.themeDark"),
          green: t("Header.themeGreen"),
        };

        const themeButton = el("button", {
          class: "menu-item btn-theme-toggle",
          title: themeTitles[currentTheme],
          onclick: () => {
            const nextTheme =
              themes[(themes.indexOf(currentTheme as any) + 1) % themes.length];
            document.documentElement.dataset.theme = nextTheme;
            localStorage.setItem(STORAGE_KEYS.THEME, nextTheme);
            state.triggerNotify();
            updateSidebar();
          }
        }, [
          el("span", { class: "material-symbols-rounded" }, [themeIcons[currentTheme]]),
          themeTitles[currentTheme],
          el("span", { class: "material-symbols-rounded", style: "margin-left: auto; opacity: 0.5;" }, ["sync"]),
        ]);

        const syncRoles: import("@/lib/sync").SyncRole[] = ["standalone", "controller", "projector"];
        const syncIcons: Record<import("@/lib/sync").SyncRole, string> = {
          standalone: "desktop_windows",
          controller: "cast",
          projector: "cast_connected",
        };
        const syncTitles: Record<import("@/lib/sync").SyncRole, string> = {
          standalone: "Sync: Standalone (Off)",
          controller: "Sync: Controller (Sending)",
          projector: "Sync: Projector (Receiving)",
        };

        const syncButton = el("button", {
          class: "menu-item btn-sync-toggle",
          title: syncTitles[state.syncRole],
          onclick: () => {
            const nextRole = syncRoles[(syncRoles.indexOf(state.syncRole) + 1) % syncRoles.length];
            state.syncRole = nextRole;
            state.triggerNotify();
            updateSidebar();
          }
        }, [
          el("span", { class: "material-symbols-rounded" }, [syncIcons[state.syncRole]]),
          syncTitles[state.syncRole],
          el("span", { class: "material-symbols-rounded", style: "margin-left: auto; opacity: 0.5;" }, ["sync"]),
        ]);

        const isAutoFullScreen = state.autoFullScreen;
        const autoFullScreenButton = el("button", { 
          class: `menu-item ${isAutoFullScreen ? "active" : ""}`,
          onclick: () => {
            state.autoFullScreen = !state.autoFullScreen;
            if (state.autoFullScreen && !isFullscreen()) {
              requestFullscreen();
            } else if (!state.autoFullScreen && isFullscreen()) {
              exitFullscreen();
            }
            updateSidebar();
          }
        }, [
          el("span", { class: "material-symbols-rounded" }, [isAutoFullScreen ? "fullscreen" : "fullscreen_exit"]),
          t(`Header.autoFullScreen`) || "Auto Fullscreen",
          el("span", { 
            class: "material-symbols-rounded", 
            style: "margin-left: auto;" 
          }, [isAutoFullScreen ? "toggle_on" : "toggle_off"]),
        ]);

        return [
          ...navSection,
          themeButton,
          syncButton,
          autoFullScreenButton,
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
          menuItem("description", "docs", () => {
            currentSidebarSection = "docs";
            updateSidebar();
          }),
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
      }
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
        const isMenuBottom = state.menuPosition === "bottom";
        const isShowLabels = state.showButtonLabels;
        return [
          el("button", { 
            class: `menu-item ${isMenuBottom ? "active" : ""}`,
            onclick: () => {
              state.menuPosition = isMenuBottom ? "top" : "bottom";
              updateSidebar();
            }
          }, [
            el("span", { class: "material-symbols-rounded" }, [isMenuBottom ? "vertical_align_top" : "vertical_align_bottom"]),
            t(`Header.${isMenuBottom ? "menuPositionTop" : "menuPositionBottom"}`),
            el("span", { 
              class: "material-symbols-rounded", 
              style: "margin-left: auto;" 
            }, [isMenuBottom ? "toggle_on" : "toggle_off"]),
          ]),
          el("button", {
            class: `menu-item ${isShowLabels ? "active" : ""}`,
            onclick: () => {
              state.showButtonLabels = !state.showButtonLabels;
              updateSidebar();
            }
          }, [
            el("span", { class: "material-symbols-rounded" }, ["label"]),
            t("Header.showButtonLabels") || "Show Button Labels",
            el("span", { 
              class: "material-symbols-rounded", 
              style: "margin-left: auto;" 
            }, [isShowLabels ? "toggle_on" : "toggle_off"]),
          ])
        ];
      }
      case "docs": {
        const docElements = docsSections.map((section: { title: string, id: string, html: string }) => {
          return el("details", { id: `docs-${section.id}`, class: "docs-section", style: "background: var(--bg-alt); padding: 0.5rem; border-radius: var(--radius); border: 1px solid var(--border);" }, [
            el("summary", { style: "font-weight: 600; color: var(--primary); cursor: pointer; user-select: none; padding: 0.25rem;" }, [section.title]),
            el("div", { class: "docs-inner-content", style: "padding: 0.75rem 0.5rem; line-height: 1.5; font-size: 0.95rem; color: var(--text-main);", innerHTML: section.html })
          ]);
        });
        
        return [
          el("div", { class: "docs-content", style: "padding: 1.5rem; display: flex; flex-direction: column; gap: 0.75rem;" }, docElements)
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
