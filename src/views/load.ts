import { state } from "@/state";
import { getAllRecentFiles, getFileById } from "@/lib/storage";
import { handleFileSelection } from "@/lib/file-utils";
import { t, tNode } from "@/lib/i18n";
import { el } from "@/lib/dom";
import "@/views/load.css";

let cachedRecentList: HTMLElement | null = null;
let isRecentCacheStale = true;
let isFetchingRecents = false;

export function invalidateLoadViewCache() {
  isRecentCacheStale = true;
}

/**
 * Background task to fetch and build the recent projects grid.
 * Updates the container directly once data is ready.
 */
async function loadRecentsLazy(contentArea: HTMLElement) {
  if (isFetchingRecents) return;
  isFetchingRecents = true;

  try {
    const allRecents = await getAllRecentFiles();
    isRecentCacheStale = false;
    const recents = allRecents.slice(0, 12); // Limit for performance
    const nodes: HTMLElement[] = [];

    if (recents.length === 0) {
      nodes.push(el("p", {}, [t("Core.noRecent")]));
    } else {
      recents.forEach((file) => {
        const cardThumb = el("div", { class: "thumbnail" });
        const isImg =
          typeof file.mimeType === "string" &&
          file.mimeType.startsWith("image/") &&
          !file.mimeType.includes("svg");

        if (file.thumbnail && isImg) {
          const img = document.createElement("img");
          img.src = file.thumbnail;
          img.alt = file.name;
          cardThumb.appendChild(img);
        } else if (file.thumbnail) {
          const img = document.createElement("img");
          // Optimization: UTF8 encoding is much faster than base64 (btoa)
          img.src = `data:image/svg+xml;utf8,${encodeURIComponent(file.thumbnail)}`;
          img.alt = file.name;
          cardThumb.appendChild(img);
        } else {
          cardThumb.textContent =
            file.name.split(".").pop()?.toUpperCase() || "???";
        }

        const card = el(
          "div",
          {
            class: "recent-card",
            "data-id": file.id,
            onclick: async () => {
              invalidateLoadViewCache();
              state.isLoading = true;
              state.currentFileName = "";
              state.thumbnail = "";
              state.fileData = null as any;
              state.triggerNotify();

              const fullFile = await getFileById(file.id);
              if (!fullFile || !fullFile.data) {
                state.isLoading = false;
                state.triggerNotify();
                return;
              }

              const fileToProcess = new File([fullFile.data], fullFile.name, {
                type: fullFile.mimeType,
                lastModified: new Date(fullFile.lastOpened).getTime(),
              });

              await handleFileSelection(fileToProcess, () => {
                // Only reset loading once data is populated to avoid ghosting previous file
                if (state.currentFileName) {
                  state.isLoading = false;
                }
                state.triggerNotify();
              });
            },
          },
          [
            cardThumb,
            el("div", { class: "info" }, [
              el("span", { class: "name" }, [file.name]),
              el("span", { class: "date" }, [
                new Date(file.lastOpened).toLocaleDateString(),
              ]),
            ]),
          ],
        );
        nodes.push(card);
      });
    }

    cachedRecentList = el(
      "div",
      { id: "recent-list", class: "recent-grid" },
      nodes,
    );

    // Only update if the user is still on the load view and the contentArea is in the DOM
    if (contentArea.isConnected && state.view === "load") {
      contentArea.replaceChildren(cachedRecentList);
    }
  } finally {
    isFetchingRecents = false;
  }
}

export function renderLoadView() {
  // Check what should be visible
  const hasFile = state.currentFileName !== "";

  const isPDF = state.fileData?.type === "application/pdf";
  const isRaster =
    typeof state.fileData?.type === "string" &&
    state.fileData.type.startsWith("image/") &&
    !state.fileData.type.includes("svg");

  const children: HTMLElement[] = [];

  // Combined Top Section (Active Project or Empty Hint)
  const statusSection = el("section", { class: "project-status-area" });

  // 1. Active Project Section
  if (hasFile || state.isLoading) {
    const thumbContainer = el("div", {
      id: "current-thumbnail",
      class: "thumbnail-preview",
    });

    if (state.isLoading || state.isThumbnailLoading) {
      thumbContainer.append(
        el("div", { class: "thumbnail-loader" }, [
          el("span", { class: "material-symbols-rounded spinning" }, [
            "progress_activity",
          ]),
        ]),
      );
    } else if (state.thumbnail && isRaster) {
      const img = document.createElement("img");
      img.src = state.thumbnail;
      img.alt = state.currentFileName;
      thumbContainer.appendChild(img);
    } else if (state.thumbnail) {
      const img = document.createElement("img");
      img.src = `data:image/svg+xml;utf8,${encodeURIComponent(state.thumbnail)}`;
      img.alt = state.currentFileName;
      thumbContainer.appendChild(img);
    } else {
      thumbContainer.append(
        el(
          "span",
          {
            class: "material-symbols-rounded",
            style: "font-size: 2.5rem; color: #94a3b8;",
          },
          ["description"],
        ),
      );
    }

    const buttonGroup = el(
      "div",
      { class: "button-group" },
      [
        isPDF
          ? el(
              "button",
              {
                id: "go-prep",
                class: "btn-ghost",
                onclick: () => (state.view = "prep"),
              },
              [t("Core.prepPDF")],
            )
          : "",
        el(
          "button",
          {
            id: "go-trace",
            class: "btn-ghost",
            onclick: () => (state.view = "trace"),
          },
          [t("Core.traceLines")],
        ),
        el(
          "button",
          {
            id: "go-project",
            class: "btn-ghost",
            onclick: () => (state.view = "project"),
          },
          [t("Core.startProjecting")],
        ),
      ].filter(Boolean) as HTMLElement[],
    );

    statusSection.classList.add("active-project");
    statusSection.append(
      thumbContainer,
      el("div", { class: "project-details" }, [
        el("h3", {}, [
          state.isLoading ? t("Core.loading") : state.currentFileName,
        ]),
        !state.isLoading ? buttonGroup : "",
      ]),
    );
  } else {
    // 2. Subtle Hint for Empty State
    statusSection.classList.add("empty-state-hint");
    statusSection.append(
      el("p", { style: "font-weight: 500;" }, [t("Core.emptyHint")]),
      el(
        "p",
        { class: "small" },
        tNode("Core.emptyHint2", {
          openPattern: (text) =>
            el(
              "button",
              {
                class: "btn-inline-link",
                onclick: () => {
                  document.getElementById("header-file-input")?.click();
                },
              },
              [text],
            ),
        }),
      ),
    );
  }

  children.push(statusSection);

  // 3. Recent Projects Section (Now Lazy)
  const recentSection = el("section", { class: "recent-projects" }, [
    el("h2", {}, [t("Core.recentlyViewed")]),
  ]);
  const recentGridContainer = el("div", { class: "recent-grid-container" });
  recentSection.appendChild(recentGridContainer);

  if (cachedRecentList && !isRecentCacheStale) {
    recentGridContainer.appendChild(cachedRecentList);
  } else if (cachedRecentList) {
    // Show old list while refreshing in background (No Flash!)
    recentGridContainer.appendChild(cachedRecentList);
    loadRecentsLazy(recentGridContainer);
  } else {
    // Cold start - Show Skeleton cards
    const skeletonGrid = el("div", { class: "recent-grid" }, [
      ...Array.from({ length: 4 }).map(() =>
        el("div", { class: "recent-card skeleton" }),
      ),
    ]);
    recentGridContainer.appendChild(skeletonGrid);
    // Trigger lazy load in the background
    loadRecentsLazy(recentGridContainer);
  }
  children.push(recentSection);

  // 4. Drop Overlay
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

  // 5. Main View Container (Now initialized with ALL children)
  const viewLoad = el(
    "div",
    {
      class: "view-load",
      // Prevent browser from opening file on accidental drop outside overlay
      ondragover: (e: DragEvent) => e.preventDefault(),
      ondrop: (e: DragEvent) => e.preventDefault(),
      ondragenter: (e: DragEvent) => {
        e.preventDefault();
        viewLoad.classList.add("drag-active");
      },
    },
    [...children, dropOverlay],
  );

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
      invalidateLoadViewCache();
      state.isLoading = true;
      state.currentFileName = "";
      state.thumbnail = "";
      state.fileData = null as any;
      state.triggerNotify();
      await handleFileSelection(file, () => {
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
