import { el } from "@/lib/dom";
import { t } from "@/lib/i18n";
import * as Engine from "@/views/trace-engine";
import { getPieceBounds, getUnfoldedPieceBounds, getMirroredElements } from "@/views/trace-math";
import { confirm } from "@/components/modal";

export interface TracePiecesActions {
  refresh: () => void;
}

export function renderPiecesPanel(actions: TracePiecesActions): HTMLElement {
  const activePiece = Engine.getActivePiece();
  const activeHasGrainline = activePiece && activePiece.lines.some((l) => l.isGrainline);
  const isSelectingFold = Engine.settings.isSelectingFoldLine;
  const isUnfolded = activePiece && !!activePiece.foldLine;

  const header = el(
    "div",
    {
      style: "display: flex; flex-direction: column; padding: 0.5rem; border-bottom: 1px solid var(--border); gap: 0.35rem;",
    },
    [
      el("div", { style: "display: flex; align-items: center; justify-content: space-between;" }, [
        el("span", { style: "font-weight: 600; font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--text-muted);" }, ["Pieces"]),
        el(
          "button",
          {
            class: "btn-icon-sm",
            title: "Add Piece",
            onclick: () => {
              Engine.addPiece();
              actions.refresh();
            },
            style: "width: 24px; height: 24px; display: flex; align-items: center; justify-content: center; border: none; background: none; cursor: pointer; color: var(--text-muted); border-radius: var(--radius);",
          },
          [el("span", { class: "material-symbols-rounded", style: "font-size: 18px;" }, ["add"])]
        ),
      ]),
      el("div", { style: "display: flex; gap: 0.25rem; align-items: center;" }, [
        // Rotate Piece
        el(
          "button",
          {
            class: "btn-icon-sm",
            title: "Rotate Active Piece 90°",
            disabled: !activePiece,
            onclick: () => {
              if (activePiece) {
                Engine.rotatePiece(activePiece.id, 90);
                actions.refresh();
              }
            },
            style: `width: 24px; height: 24px; display: flex; align-items: center; justify-content: center; border: none; background: none; cursor: pointer; color: var(--text-muted); border-radius: var(--radius); ${!activePiece ? "opacity: 0.3; cursor: default;" : ""}`,
          },
          [el("span", { class: "material-symbols-rounded", style: "font-size: 16px;" }, ["rotate_right"])]
        ),

        // Flip Piece
        el(
          "button",
          {
            class: "btn-icon-sm",
            title: "Flip Active Piece Horizontally",
            disabled: !activePiece,
            onclick: () => {
              if (activePiece) {
                Engine.mirrorPiece(activePiece.id, "horizontal");
                actions.refresh();
              }
            },
            style: `width: 24px; height: 24px; display: flex; align-items: center; justify-content: center; border: none; background: none; cursor: pointer; color: var(--text-muted); border-radius: var(--radius); ${!activePiece ? "opacity: 0.3; cursor: default;" : ""}`,
          },
          [el("span", { class: "material-symbols-rounded", style: "font-size: 16px;" }, ["flip"])]
        ),

        // Mirror (Duplicate & Flip) Piece
        el(
          "button",
          {
            class: "btn-icon-sm",
            title: "Mirror Active Piece (Duplicate & Flip)",
            disabled: !activePiece,
            onclick: () => {
              if (activePiece) {
                Engine.duplicatePiece(activePiece.id, true);
                actions.refresh();
              }
            },
            style: `width: 24px; height: 24px; display: flex; align-items: center; justify-content: center; border: none; background: none; cursor: pointer; color: var(--text-muted); border-radius: var(--radius); ${!activePiece ? "opacity: 0.3; cursor: default;" : ""}`,
          },
          [el("span", { class: "material-symbols-rounded", style: "font-size: 16px;" }, ["flip_to_front"])]
        ),

        // Unfold / Fold Line
        el(
          "button",
          {
            class: "btn-icon-sm",
            title: isUnfolded
              ? "Unfold Active (Click to Remove Fold Line)"
              : "Unfold (Click to Select Fold Line)",
            disabled: !activePiece,
            onclick: () => {
              if (activePiece) {
                Engine.togglePieceUnfold(activePiece.id);
                actions.refresh();
              }
            },
            style: `width: 24px; height: 24px; display: flex; align-items: center; justify-content: center; border: none; background: none; cursor: pointer; color: ${isUnfolded ? "var(--primary)" : isSelectingFold ? "var(--primary)" : "var(--text-muted)"}; border-radius: var(--radius);`,
          },
          [el("span", { class: "material-symbols-rounded", style: "font-size: 16px;" }, ["splitscreen"])]
        ),

        // Align to Grainline
        el(
          "button",
          {
            class: "btn-icon-sm",
            title: activeHasGrainline ? "Align Active Piece to Grainline" : "No Grainline on Active Piece",
            disabled: !activeHasGrainline,
            onclick: () => {
              if (activePiece && activeHasGrainline) {
                Engine.alignPieceToGrainline(activePiece.id);
                actions.refresh();
              }
            },
            style: `width: 24px; height: 24px; display: flex; align-items: center; justify-content: center; border: none; background: none; cursor: pointer; color: var(--text-muted); border-radius: var(--radius); ${!activeHasGrainline ? "opacity: 0.3; cursor: default;" : ""}`,
          },
          [el("span", { class: "material-symbols-rounded", style: "font-size: 16px;" }, ["straighten"])]
        ),

        // Stamp Piece Name
        el(
          "button",
          {
            class: "btn-icon-sm",
            title: "Stamp Active Piece Name",
            disabled: !activePiece,
            onclick: () => {
              if (activePiece) {
                Engine.settings.currentText = activePiece.name;
                Engine.settings.activeTool = "text";
                actions.refresh();
              }
            },
            style: `width: 24px; height: 24px; display: flex; align-items: center; justify-content: center; border: none; background: none; cursor: pointer; color: var(--text-muted); border-radius: var(--radius); ${!activePiece ? "opacity: 0.3; cursor: default;" : ""}`,
          },
          [el("span", { class: "material-symbols-rounded", style: "font-size: 16px;" }, ["label"])]
        ),
      ]),
    ]
  );

  const reversedPieces = [...Engine.settings.pieces].reverse();
  let dragSrcIndex: number | null = null;

  const pieceRows = reversedPieces.map((piece) => {
    const isActive = Engine.settings.activePieceId === piece.id;
    const arrayIndex = Engine.settings.pieces.indexOf(piece);
    const hasGrainline = piece.lines.some((l) => l.isGrainline);

    // Editable name
    const startRenaming = () => {
      row.draggable = false;
      const input = el("input", {
        type: "text",
        value: piece.name,
        style: "flex: 1; font-size: 0.75rem; border: 1px solid var(--primary); border-radius: 3px; padding: 1px 4px; background: var(--bg-app); color: var(--text); outline: none; min-width: 0; width: 100%;",
        onclick: (e: Event) => e.stopPropagation(),
        onpointerdown: (e: Event) => e.stopPropagation(),
        onblur: () => {
          row.draggable = true;
          const val = (input as HTMLInputElement).value.trim();
          if (val && val !== piece.name) {
            Engine.recordSnapshot();
            piece.name = val;
            Engine.saveSettings();
          }
          actions.refresh();
        },
        onkeydown: (ke: KeyboardEvent) => {
          if (ke.key === "Enter") {
            (ke.target as HTMLInputElement).blur();
          } else if (ke.key === "Escape") {
            (input as HTMLInputElement).value = piece.name;
            (ke.target as HTMLInputElement).blur();
          }
        },
      }) as HTMLInputElement;

      nameContainer.replaceChildren(input);
      input.focus();
      input.select();
    };

    const nameSpan = el(
      "span",
      {
        style: `flex: 1; font-size: 0.75rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; ${!piece.visible ? "opacity: 0.4;" : ""}`,
        title: "Double-click to rename",
      },
      [piece.name]
    );

    const editBtn = el(
      "button",
      {
        style: "width: 16px; height: 16px; display: flex; align-items: center; justify-content: center; border: none; background: none; cursor: pointer; color: var(--text-muted); border-radius: var(--radius); flex-shrink: 0; opacity: 0.5;",
        title: "Rename Piece",
        onclick: (e: Event) => {
          e.stopPropagation();
          startRenaming();
        },
      },
      [el("span", { class: "material-symbols-rounded", style: "font-size: 13px;" }, ["edit"])]
    );

    const nameContainer = el(
      "div",
      {
        style: "flex: 1; min-width: 0; display: flex; align-items: center; gap: 0.25rem;",
        ondblclick: (e: Event) => {
          e.stopPropagation();
          startRenaming();
        },
      },
      [nameSpan, editBtn]
    );

    const row: HTMLElement = el(
      "div",
      {
        class: "piece-row",
        draggable: true,
        "data-piece-index": arrayIndex.toString(),
        style: `
          display: flex; align-items: center; gap: 0.35rem; padding: 0.375rem 0.5rem;
          cursor: pointer; border-radius: var(--radius); margin: 0 0.25rem;
          transition: background 0.15s;
          ${isActive ? "background: color-mix(in srgb, var(--primary) 20%, transparent); outline: 1px solid var(--primary);" : ""}
        `,
        onclick: () => {
          Engine.setActivePiece(piece.id);
          actions.refresh();
        },
        ondragstart: (e: DragEvent) => {
          dragSrcIndex = arrayIndex;
          if (e.dataTransfer) {
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData("text/plain", arrayIndex.toString());
          }
          (e.target as HTMLElement).style.opacity = "0.4";
        },
        ondragend: (e: DragEvent) => {
          (e.target as HTMLElement).style.opacity = "1";
          panel.querySelectorAll(".piece-row").forEach((r) => {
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
          const targetEl = e.currentTarget as HTMLElement;
          if (e.clientY < midY) {
            targetEl.style.borderTop = "2px solid var(--primary)";
            targetEl.style.borderBottom = "";
          } else {
            targetEl.style.borderTop = "";
            targetEl.style.borderBottom = "2px solid var(--primary)";
          }
        },
        ondragleave: (e: DragEvent) => {
          const targetEl = e.currentTarget as HTMLElement;
          targetEl.style.borderTop = "";
          targetEl.style.borderBottom = "";
        },
        ondrop: (e: DragEvent) => {
          e.preventDefault();
          const targetEl = e.currentTarget as HTMLElement;
          targetEl.style.borderTop = "";
          targetEl.style.borderBottom = "";

          if (dragSrcIndex === null) return;
          const targetArrayIndex = arrayIndex;

          const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
          const midY = rect.top + rect.height / 2;
          let dropIndex = e.clientY < midY ? targetArrayIndex + 1 : targetArrayIndex;

          if (dragSrcIndex < dropIndex) dropIndex--;

          Engine.reorderPiece(dragSrcIndex, dropIndex);
          actions.refresh();
        },
      },
      [
        // Drag handle
        el(
          "span",
          {
            class: "material-symbols-rounded",
            style: "font-size: 14px; color: var(--text-muted); cursor: grab; flex-shrink: 0;",
          },
          ["drag_indicator"]
        ),

        // Thumbnail
        renderPieceThumbnail(piece),

        // Editable name
        nameContainer,

        // Visibility toggle
        el(
          "button",
          {
            style: "width: 20px; height: 20px; display: flex; align-items: center; justify-content: center; border: none; background: none; cursor: pointer; color: var(--text-muted); border-radius: var(--radius); flex-shrink: 0;",
            title: piece.visible ? "Hide Piece" : "Show Piece",
            onclick: (e: Event) => {
              e.stopPropagation();
              Engine.togglePieceVisibility(piece.id);
              actions.refresh();
            },
          },
          [
            el(
              "span",
              {
                class: "material-symbols-rounded",
                style: `font-size: 15px; ${!piece.visible ? "opacity: 0.3;" : ""}`,
              },
              [piece.visible ? "visibility" : "visibility_off"]
            ),
          ]
        ),

        // Delete button
        el(
          "button",
          {
            style: "width: 20px; height: 20px; display: flex; align-items: center; justify-content: center; border: none; background: none; cursor: pointer; color: var(--text-muted); border-radius: var(--radius); flex-shrink: 0;",
            title: "Delete Piece",
            onclick: async (e: Event) => {
              e.stopPropagation();
              if (piece.lines.length > 0 || piece.texts.length > 0 || piece.stamps.length > 0) {
                const confirmed = await confirm("Are you sure you want to delete this piece?", "Delete Piece");
                if (!confirmed) return;
              }
              Engine.removePiece(piece.id);
              actions.refresh();
            },
          },
          [el("span", { class: "material-symbols-rounded", style: "font-size: 15px;" }, ["close"])]
        ),
      ].filter(Boolean)
    );

    return row;
  });

  const panel = el(
    "div",
    {
      class: "trace-pieces-panel",
      style: `
        width: 240px; flex-shrink: 0;
        background: var(--bg-header); border-right: 1px solid var(--border);
        display: flex; flex-direction: column; z-index: 20;
        user-select: none;
      `,
    },
    [
      header,
      el(
        "div",
        {
          style: "flex: 1; overflow-y: auto; padding: 0.25rem 0; display: flex; flex-direction: column; gap: 2px;",
        },
        pieceRows
      ),
    ]
  );

  return panel;
}

function renderPieceThumbnail(piece: Engine.TracePiece): HTMLElement {
  const container = el("div", {
    style: `
      width: 36px; height: 28px; flex-shrink: 0;
      background: var(--bg-app); border: 1px solid var(--border); border-radius: 3px;
      overflow: hidden; display: flex; align-items: center; justify-content: center;
      position: relative;
      ${!piece.visible ? "opacity: 0.4;" : ""}
    `,
  });

  if (piece.lines.length === 0 && piece.texts.length === 0 && piece.stamps.length === 0) {
    container.appendChild(
      el(
        "span",
        {
          class: "material-symbols-rounded",
          style: "font-size: 14px; color: var(--text-muted);",
        },
        ["gesture"]
      )
    );
    return container;
  }

  const foldLine = Engine.getPieceFoldLine(piece);
  const bounds = foldLine ? getUnfoldedPieceBounds({ ...piece, foldLine }) : getPieceBounds(piece);
  const pad = Math.max(10, Math.max(bounds.width, bounds.height) * 0.1);
  const vbX = bounds.minX - pad;
  const vbY = bounds.minY - pad;
  const vbW = Math.max(1, bounds.width + pad * 2);
  const vbH = Math.max(1, bounds.height + pad * 2);

  let pathsSvg = "";
  piece.lines.forEach((l) => {
    if (l.cx1 !== undefined && l.cy1 !== undefined && l.cx2 !== undefined && l.cy2 !== undefined) {
      pathsSvg += `<path d="M ${l.x1} ${l.y1} C ${l.cx1} ${l.cy1} ${l.cx2} ${l.cy2} ${l.x2} ${l.y2}" stroke="var(--highlight)" stroke-width="${Math.max(1, vbW / 30)}" fill="none" />`;
    } else {
      pathsSvg += `<line x1="${l.x1}" y1="${l.y1}" x2="${l.x2}" y2="${l.y2}" stroke="var(--highlight)" stroke-width="${Math.max(1, vbW / 30)}" />`;
    }
  });

  if (foldLine) {
    const mirrored = getMirroredElements(piece, foldLine);
    mirrored.lines.forEach((l) => {
      if (l.cx1 !== undefined && l.cy1 !== undefined && l.cx2 !== undefined && l.cy2 !== undefined) {
        pathsSvg += `<path d="M ${l.x1} ${l.y1} C ${l.cx1} ${l.cy1} ${l.cx2} ${l.cy2} ${l.x2} ${l.y2}" stroke="var(--highlight)" stroke-width="${Math.max(1, vbW / 30)}" stroke-dasharray="2 2" fill="none" />`;
      } else {
        pathsSvg += `<line x1="${l.x1}" y1="${l.y1}" x2="${l.x2}" y2="${l.y2}" stroke="var(--highlight)" stroke-width="${Math.max(1, vbW / 30)}" stroke-dasharray="2 2" />`;
      }
    });
  }

  container.innerHTML = `<svg viewBox="${vbX} ${vbY} ${vbW} ${vbH}" style="width: 100%; height: 100%; display: block;">${pathsSvg}</svg>`;
  return container;
}
