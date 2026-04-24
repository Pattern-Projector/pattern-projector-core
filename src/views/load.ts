import { state } from "@/state";
import {
  getAllRecentFiles,
  getFileById,
  deleteFileFromIDB,
} from "@/lib/storage";
import { handleFileSelection } from "@/lib/file-utils";
import { t, tNode } from "@/lib/i18n";
import { el } from "@/lib/dom";
import "@/views/load.css";

let cachedRecentFiles: any[] | null = null;
let isRecentCacheStale = true;
let isFetchingRecents = false;
let loadingRecentId: string | null = null;

export function invalidateLoadViewCache() {
  isRecentCacheStale = true;
}

/**
 * Helper to render a card in the grid.
 */
function renderCard(file: any | "open") {
  if (file === "open") {
    return el(
      "div",
      {
        class: "recent-card open-card",
        onclick: () => document.getElementById("header-file-input")?.click(),
      },
      [
        el("div", { class: "name-area" }, [
          el("span", { class: "name" }, [t("Header.openPDF")]),
        ]),
        el("div", { class: "date-area" }, [
          el("span", { class: "date" }, [t("Core.fileTypes")]),
        ]),
        el("div", { class: "thumbnail" }, [
          el(
            "span",
            {
              class: "material-symbols-rounded",
              style: "font-size: 3rem; color: var(--primary-contrast);",
            },
            ["add_circle"],
          ),
        ]),
      ],
    );
  }

  const isSelected = file.name === state.currentFileName;
  const isFetching = loadingRecentId === file.id;
  const cardThumb = el("div", { class: "thumbnail" });
  const isImg =
    typeof file.mimeType === "string" &&
    file.mimeType.startsWith("image/") &&
    !file.mimeType.includes("svg");

  if (isFetching) {
    cardThumb.append(
      el("div", { class: "thumbnail-loader" }, [
        el("span", { class: "material-symbols-rounded spinning" }, [
          "progress_activity",
        ]),
      ]),
    );
  } else if (file.thumbnail && isImg) {
    const img = document.createElement("img");
    img.src = file.thumbnail;
    img.alt = file.name;
    cardThumb.appendChild(img);
  } else if (file.thumbnail) {
    const img = document.createElement("img");
    img.src = `data:image/svg+xml;utf8,${encodeURIComponent(file.thumbnail)}`;
    img.alt = file.name;
    cardThumb.appendChild(img);
  } else {
    cardThumb.textContent = file.name.split(".").pop()?.toUpperCase() || "???";
  }

  const isPDF = file.name.toLowerCase().endsWith(".pdf");
  const deleteBtn = isSelected
    ? el(
        "button",
        {
          class: "btn-delete-card",
          title: t("Core.deletePattern"),
          onclick: async (e: Event) => {
            e.stopPropagation();
            if (confirm(t("Core.confirmDelete"))) {
              await deleteFileFromIDB(file.id);
              if (state.currentFileName === file.name) {
                state.currentFileName = "";
                state.fileData = null as any;
                state.thumbnail = "";
              }
              invalidateLoadViewCache();
              state.triggerNotify();
            }
          },
        },
        [el("span", { class: "material-symbols-rounded" }, ["delete"])],
      )
    : "";

  const buttons = isSelected
    ? el("div", { class: "button-overlay selected-overlay" }, [
        el("div", { class: "button-group" }, [
          isPDF
            ? el(
                "button",
                { class: "btn-ghost", onclick: () => (state.view = "prep") },
                [t("Core.prepPDF")],
              )
            : "",
          el(
            "button",
            { class: "btn-ghost", onclick: () => (state.view = "trace") },
            [t("Core.traceLines")],
          ),
          el(
            "button",
            { class: "btn-ghost", onclick: () => (state.view = "project") },
            [t("Core.startProjecting")],
          ),
        ]),
      ])
    : "";

  return el(
    "div",
    {
      class: `recent-card ${isSelected ? "active-card" : ""} ${isFetching ? "loading-card" : ""}`,
      "data-id": file.id,
      onclick: async () => {
        if (isSelected) return; // Already active

        loadingRecentId = file.id;
        state.triggerNotify();

        const fullFile = await getFileById(file.id);
        if (!fullFile || !fullFile.data) {
          loadingRecentId = null;
          state.triggerNotify();
          return;
        }

        // Update state atomically to prevent global flashing
        state.fileData = fullFile.data;
        state.currentFileName = fullFile.name;
        state.thumbnail = fullFile.thumbnail || "";
        loadingRecentId = null;

        const fileToProcess = new File([fullFile.data], fullFile.name, {
          type: fullFile.mimeType,
          lastModified: new Date(fullFile.lastOpened).getTime(),
        });

        handleFileSelection(fileToProcess, () => {
          // Note: we don't invalidate cache here to preserve order as requested
          state.triggerNotify();
        });
      },
    },
    [
      el("div", { class: "name-area" }, [
        el("span", { class: "name" }, [file.name]),
        deleteBtn,
      ]),
      el(
        "div",
        { class: "thumbnail" },
        [cardThumb, buttons].filter(Boolean) as (Node | string)[],
      ),
    ].filter(Boolean) as (Node | string)[],
  );
}

/**
 * Background task to fetch and build the recent projects grid.
 */
async function loadRecentsLazy() {
  if (isFetchingRecents || state.isLoading) return;
  isFetchingRecents = true;

  try {
    const allRecents = await getAllRecentFiles();
    isRecentCacheStale = false;
    cachedRecentFiles = allRecents.slice(0, 11);
    state.triggerNotify();
  } finally {
    isFetchingRecents = false;
  }
}

export function renderLoadView() {
  const viewLoad = el(
    "div",
    {
      class: "view-load",
      ondragover: (e: DragEvent) => e.preventDefault(),
      ondrop: (e: DragEvent) => e.preventDefault(),
      ondragenter: (e: DragEvent) => {
        e.preventDefault();
        viewLoad.classList.add("drag-active");
      },
    },
    [],
  );

  const recentGridContainer = el("div", { class: "recent-projects" });

  const buildGrid = (files: any[]) => {
    const nodes = [renderCard("open")];

    // Show a loading spot for new patterns being imported
    const isNewFileLoading = state.isLoading && !state.currentFileName;
    if (isNewFileLoading) {
      nodes.push(el("div", { class: "recent-card skeleton" }));
    }

    // Fill the rest with existing patterns, ensuring we don't exceed 12 total spots
    const filesToRender = isNewFileLoading
      ? files.slice(0, 10)
      : files.slice(0, 11);
    nodes.push(...filesToRender.map((f) => renderCard(f)));

    return el("div", { id: "recent-list", class: "recent-grid" }, nodes);
  };

  if (cachedRecentFiles) {
    recentGridContainer.appendChild(buildGrid(cachedRecentFiles));
    if (isRecentCacheStale) loadRecentsLazy();
  } else {
    const skeletonGrid = el("div", { class: "recent-grid" }, [
      renderCard("open"),
      ...Array.from({ length: 11 }).map(() =>
        el("div", { class: "recent-card skeleton" }),
      ),
    ]);
    recentGridContainer.appendChild(skeletonGrid);
    loadRecentsLazy();
  }

  viewLoad.appendChild(recentGridContainer);

  // Drop Overlay
  const dropOverlay = el("div", { class: "drop-overlay" }, [
    el(
      "span",
      {
        class: "material-symbols-rounded",
        style: "font-size: 4rem; margin-bottom: 1rem;",
      },
      ["upload_file"],
    ),
    el("h2", { style: "margin: 0;" }, [t("Core.dropToOpen")]),
    el("p", {}, [t("Core.fileTypes")]),
  ]);
  viewLoad.appendChild(dropOverlay);
  // Drag Events on the overlay to handle exit and drop
  dropOverlay.ondragover = (e: DragEvent) => e.preventDefault();
  dropOverlay.ondragenter = (e: DragEvent) => e.preventDefault();
  dropOverlay.ondragleave = (e) => {
    e.preventDefault();
    viewLoad.classList.remove("drag-active");
  };
  dropOverlay.ondrop = async (e: DragEvent) => {
    e.preventDefault();
    viewLoad.classList.remove("drag-active");
    const file = e.dataTransfer?.files[0];
    if (file) {
      state.isLoading = true;
      state.currentFileName = "";
      state.thumbnail = "";
      state.fileData = null as any;
      state.triggerNotify();
      await handleFileSelection(file, () => {
        invalidateLoadViewCache();
        // Only reset loading once data is populated to avoid ghosting previous file
        if (state.currentFileName) {
          state.isLoading = false;
        }
        state.triggerNotify();
      });
    }
  };

  return viewLoad;
}
