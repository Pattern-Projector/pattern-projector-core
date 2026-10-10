import { el } from "@/lib/dom";
import { t } from "@/lib/i18n";
import * as Engine from "@/views/edit/engine";
import { createModal, confirm } from "@/components/modal";
import { renderStepper } from "@/components/stepper";
import { state } from "@/state";

export interface GroupsPanelActions {
  toggleCollapse?: () => void;
  isCollapsed?: boolean;
  refresh: () => void;
}

export function renderGroupsPanel(actions: GroupsPanelActions): HTMLElement {
  const fileInput = el("input", {
    type: "file",
    hidden: true,
    accept: ".svg",
    onchange: async (e: Event) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (file) {
        await Engine.addGroup(file);
        actions.refresh();
      }
      (e.target as HTMLInputElement).value = "";
    }
  });

const header = el("div", {
    style: `display: flex; align-items: center; justify-content: space-between; padding: 0.5rem; border-bottom: 1px solid var(--border); ${actions.isCollapsed ? 'flex-direction: column; gap: 1rem;' : ''}`
  }, [
    el("div", { style: "display: flex; align-items: center; gap: 0.5rem;" }, [
      el("button", {
        class: "btn-icon-sm",
        onclick: () => actions.toggleCollapse?.(),
        style: "display: flex; align-items: center; justify-content: center; border: none; background: none; cursor: pointer; color: var(--text-muted);"
      }, [el("span", { class: "material-symbols-rounded", style: "font-size: 18px;" }, [actions.isCollapsed ? "chevron_right" : "chevron_left"])]),
      ...(actions.isCollapsed ? [] : [el("span", { style: "font-weight: 600; font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--text-muted);" }, ["Groups"])])
    ]),
    ...(actions.isCollapsed ? [] : [el("div", { style: "display: flex; gap: 0.25rem;" }, [
      el("button", {
        class: "btn-icon-sm",
        title: "Import Group",
        onclick: () => fileInput.click(),
        style: "width: 24px; height: 24px; display: flex; align-items: center; justify-content: center; border: none; background: none; cursor: pointer; color: var(--text-muted); border-radius: var(--radius);"
      }, [el("span", { class: "material-symbols-rounded", style: "font-size: 18px;" }, ["file_upload"])]),
      el("button", {
        class: "btn-icon-sm",
        title: "Add Empty Group",
        onclick: () => {
          let groupWidth = 45;
          let groupHeight = 100;
          
          const widthInput = el("div", { style: "width: 110px;" }, [
            renderStepper(groupWidth, 1, null, (val) => { groupWidth = val; }, 1)
          ]);
          const heightInput = el("div", { style: "width: 110px;" }, [
            renderStepper(groupHeight, 1, null, (val) => { groupHeight = val; }, 1)
          ]);
          
          const unitSelect = el("select", { class: "technical-input", style: "width: 60px;" }, [
            el("option", { value: "in" }, ["in"]),
            el("option", { value: "cm" }, ["cm"])
          ]);
          const bgInput = el("input", { type: "color", value: "#ffffff", style: "width: 40px; height: 30px; padding: 0; border: none; cursor: pointer; border-radius: var(--radius); overflow: hidden;" });

          const { close } = createModal({
            title: "New Empty Group",
            body: el("div", { style: "display: flex; flex-direction: column; gap: 1rem;" }, [
              el("div", { style: "display: flex; align-items: center; gap: 0.5rem;" }, [
                el("label", { style: "width: 60px;" }, ["Size:"]), widthInput, el("span", {}, ["×"]), heightInput, unitSelect
              ]),
              el("div", { style: "display: flex; align-items: center; gap: 0.5rem;" }, [
                el("label", { style: "width: 60px;" }, ["Color:"]), bgInput
              ])
            ]),
            actions: [
              el("button", { class: "btn-ghost", onclick: () => close() }, ["Cancel"]),
              el("button", { class: "btn-primary", onclick: () => {
                Engine.addEmptyGroup({
                  width: groupWidth,
                  height: groupHeight,
                  unit: (unitSelect as HTMLSelectElement).value,
                  background: (bgInput as HTMLInputElement).value
                });
                actions.refresh();
                close();
              }}, ["Create Group"])
            ]
          });
        },
        style: "width: 24px; height: 24px; display: flex; align-items: center; justify-content: center; border: none; background: none; cursor: pointer; color: var(--text-muted); border-radius: var(--radius);"
      }, [el("span", { class: "material-symbols-rounded", style: "font-size: 18px;" }, ["add"])]),
    ])])
  ]);
  
  if (actions.isCollapsed) return el("div", { style: "display: flex; flex-direction: column; width: 100%; height: 100%; overflow: hidden;" }, [header]);

  const reversedGroups = [...Engine.settings.groups].reverse();

  let dragSrcIndex: number | null = null;

  const groupRows = reversedGroups.map((overlay) => {
    const isActive = Engine.settings.activeGroupId === overlay.id;
    const arrayIndex = Engine.settings.groups.indexOf(overlay);

    let wasLongPress = false;
    const triggerRename = () => {
      wasLongPress = true;
      const input = el("input", {
        type: "text",
        value: overlay.name,
        style: "flex: 1; font-size: 0.75rem; border: 1px solid var(--primary); border-radius: 3px; padding: 1px 4px; background: var(--bg-app); color: var(--text); outline: none; min-width: 0; width: 100%;",
        onblur: () => {
          overlay.name = (input as HTMLInputElement).value || overlay.name;
          actions.refresh();
        },
        onkeydown: (ke: KeyboardEvent) => {
          if (ke.key === "Enter") {
            (ke.target as HTMLInputElement).blur();
          } else if (ke.key === "Escape") {
            (input as HTMLInputElement).value = overlay.name;
            (ke.target as HTMLInputElement).blur();
          }
        }
      }) as HTMLInputElement;
      nameEl.replaceWith(input);
      input.focus();
      input.select();
    };

    const nameEl = el("span", {
      style: `flex: 1; font-size: 0.75rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; ${!overlay.visible ? "opacity: 0.4;" : ""}`,
      title: "Double-click to rename"
    }, [overlay.name]);

    let longPressTimer: ReturnType<typeof setTimeout>;
    const startLongPress = (e: TouchEvent | MouseEvent) => {
      if ((e.target as HTMLElement).closest('button')) return;
      wasLongPress = false;
      longPressTimer = setTimeout(() => {
        triggerRename();
      }, 500);
    };
    const cancelLongPress = () => {
      clearTimeout(longPressTimer);
    };

    const row = el("div", {
      class: "group-row",
      draggable: true,
      "data-group-index": arrayIndex.toString(),
      style: `
        display: flex; align-items: center; gap: 0.5rem; padding: 0.375rem 0.5rem;
        cursor: pointer; border-radius: var(--radius); margin: 0 0.25rem;
        transition: background 0.15s;
        ${isActive ? "background: color-mix(in srgb, var(--primary) 20%, transparent); outline: 1px solid var(--primary);" : ""}
      `,
      onclick: (e: Event) => {
        if ((e.target as HTMLElement).closest('button')) return;
        if (wasLongPress) {
          wasLongPress = false;
          return;
        }
        if (Engine.settings.activeGroupId !== overlay.id) {
          Engine.settings.activeGroupId = overlay.id;
          actions.refresh();
        }
      },
      ondblclick: (e: Event) => {
        if ((e.target as HTMLElement).closest('button')) return;
        e.preventDefault();
        e.stopPropagation();
        triggerRename();
      },
      ontouchstart: startLongPress,
      onmousedown: startLongPress,
      ontouchend: cancelLongPress,
      onmouseup: cancelLongPress,
      onmouseleave: cancelLongPress,
      ontouchmove: cancelLongPress,
      ondragstart: (e: DragEvent) => {
        cancelLongPress();
        dragSrcIndex = arrayIndex;
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", arrayIndex.toString());
        }
        (e.target as HTMLElement).style.opacity = "0.4";
      },
      ondragend: (e: DragEvent) => {
        (e.target as HTMLElement).style.opacity = "1";
        panel.querySelectorAll(".group-row").forEach(r => {
          (r as HTMLElement).style.borderTop = "";
          (r as HTMLElement).style.borderBottom = "";
        });
        dragSrcIndex = null;
      },
      ondragover: (e: DragEvent) => {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
        const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
        const midY = rect.top + rect.height / 2;
        const elem = e.currentTarget as HTMLElement;
        if (e.clientY < midY) {
          elem.style.borderTop = "2px solid var(--primary)";
          elem.style.borderBottom = "";
        } else {
          elem.style.borderTop = "";
          elem.style.borderBottom = "2px solid var(--primary)";
        }
      },
      ondragleave: (e: DragEvent) => {
        const elem = e.currentTarget as HTMLElement;
        elem.style.borderTop = "";
        elem.style.borderBottom = "";
      },
      ondrop: (e: DragEvent) => {
        e.preventDefault();
        const elem = e.currentTarget as HTMLElement;
        elem.style.borderTop = "";
        elem.style.borderBottom = "";

        if (dragSrcIndex === null) return;
        const targetArrayIndex = arrayIndex;

        const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
        const midY = rect.top + rect.height / 2;
        let dropIndex = e.clientY < midY ? targetArrayIndex + 1 : targetArrayIndex;

        if (dragSrcIndex < dropIndex) dropIndex--;

        Engine.reorderGroup(dragSrcIndex, dropIndex);
        actions.refresh();
      }
    }, [
      el("span", {
        class: "material-symbols-rounded",
        style: "font-size: 14px; color: var(--text-muted); cursor: grab; flex-shrink: 0;"
      }, ["drag_indicator"]),

      renderGroupThumbnail(overlay),
      nameEl,

      el("button", {
        style: "width: 22px; height: 22px; display: flex; align-items: center; justify-content: center; border: none; background: none; cursor: pointer; color: var(--text-muted); border-radius: var(--radius); flex-shrink: 0;",
        title: overlay.visible ? "Hide Group" : "Show Group",
        onclick: (e: Event) => {
          e.stopPropagation();
          Engine.toggleGroupVisibility(overlay.id);
          actions.refresh();
        }
      }, [
        el("span", {
          class: "material-symbols-rounded",
          style: `font-size: 16px; ${!overlay.visible ? "opacity: 0.3;" : ""}`
        }, [overlay.visible ? "visibility" : "visibility_off"])
      ]),

      overlay.id !== "main"
        ? el("button", {
            style: "width: 22px; height: 22px; display: flex; align-items: center; justify-content: center; border: none; background: none; cursor: pointer; color: var(--text-muted); border-radius: var(--radius); flex-shrink: 0;",
            title: "Remove Group",
            onclick: async (e: Event) => {
              e.stopPropagation();
              const result = await confirm(t("Core.confirmDeleteGroup") || "Are you sure you want to delete this group?", t("Core.deleteGroup") || "Delete Group");
              if (result) {
                Engine.removeGroup(overlay.id);
                actions.refresh();
              }
            }
          }, [el("span", { class: "material-symbols-rounded", style: "font-size: 16px;" }, ["close"])])
        : null as any
    ].filter(Boolean));

    return row;
  });

  const panel = el("div", {
    class: "arrange-groups-panel",
    style: `
      width: 100%; flex-shrink: 0;
      background: var(--bg-panel); border-right: 1px solid var(--border);
      display: flex; flex-direction: column; z-index: 20;
      user-select: none;
      height: 100%;
    `
  }, [
    fileInput,
    header,
    el("div", {
      style: "flex: 1; overflow-y: auto; padding: 0.25rem 0; display: flex; flex-direction: column; gap: 2px;"
    }, groupRows)
  ]);

  return panel;
}

function renderGroupThumbnail(overlay: Engine.PatternGroup): HTMLElement {
  const container = el("div", {
    style: `
      width: 48px; height: 36px; flex-shrink: 0;
      background: var(--bg-app); border: 1px solid var(--border); border-radius: 3px;
      overflow: hidden; display: flex; align-items: center; justify-content: center;
      position: relative;
      ${!overlay.visible ? "opacity: 0.4;" : ""}
    `
  });

  if (overlay.clipSrc) {
    container.appendChild(el("img", {
      src: overlay.clipSrc,
      style: "width: 100%; height: 100%; object-fit: contain;"
    }));
  } else if (overlay.fileData || overlay.id === "main") {
    Engine.getOverlayImage(overlay).then(src => {
      if (!src) return;
      if (src.startsWith("<svg")) {
        const parser = new DOMParser();
        const doc = parser.parseFromString(src, "image/svg+xml");
        const svgEl = doc.querySelector("svg");
        if (svgEl) {
          if (!svgEl.getAttribute("viewBox")) {
            const w = svgEl.getAttribute("width") || "100";
            const h = svgEl.getAttribute("height") || "100";
            svgEl.setAttribute("viewBox", `0 0 ${parseFloat(w)} ${parseFloat(h)}`);
          }
          svgEl.setAttribute("width", "100%");
          svgEl.setAttribute("height", "100%");
          svgEl.style.display = "block";
          container.innerHTML = "";
          container.appendChild(svgEl);
        }
      } else {
        container.innerHTML = "";
        container.appendChild(el("img", {
          src,
          style: "width: 100%; height: 100%; object-fit: contain;"
        }));
      }
    });
  } else {
    // Empty group - draw paths if they exist
    if (overlay.lines && overlay.lines.length > 0) {
      let vbW = 100, vbH = 100;
      let pathsSvg = "";
      overlay.lines.forEach((l) => {
        if (l.cx1 !== undefined && l.cy1 !== undefined && l.cx2 !== undefined && l.cy2 !== undefined) {
          pathsSvg += `<path d="M ${l.x1} ${l.y1} C ${l.cx1} ${l.cy1} ${l.cx2} ${l.cy2} ${l.x2} ${l.y2}" stroke="var(--highlight)" stroke-width="2" fill="none" />`;
        } else if (l.points && l.points.length >= 2) {
            const pointsStr = l.points.map((p: any) => `${p.x},${p.y}`).join(" ");
            pathsSvg += `<polyline points="${pointsStr}" stroke="var(--highlight)" stroke-width="2" fill="none" />`;
        } else if (l.x1 !== undefined && l.y1 !== undefined) {
          pathsSvg += `<line x1="${l.x1}" y1="${l.y1}" x2="${l.x2}" y2="${l.y2}" stroke="var(--highlight)" stroke-width="2" />`;
        }
      });
      container.innerHTML = `<svg viewBox="0 0 ${vbW} ${vbH}" style="width: 100%; height: 100%; display: block;">${pathsSvg}</svg>`;
    } else {
      container.appendChild(
        el("span", {
          class: "material-symbols-rounded",
          style: "font-size: 16px; color: var(--text-muted);"
        }, ["groups"])
      );
    }
  }

  return container;
}
