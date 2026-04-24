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
 */
async function loadRecentsLazy(contentArea: HTMLElement) {
  if (isFetchingRecents || state.isLoading) return;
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
          // Optimization: UTF8 encoding is faster than base64 for large SVG patterns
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
              state.isLoading = true;
              state.triggerNotify();

              const fullFile = await getFileById(file.id);
              if (!fullFile || !fullFile.data) {
                state.isLoading = false;
                state.triggerNotify();
                return;
              }

              state.fileData = fullFile.data;
              state.currentFileName = fullFile.name;
              state.thumbnail = fullFile.thumbnail || "";
              state.isLoading = false;
              state.triggerNotify();

              const fileToProcess = new File([fullFile.data], fullFile.name, {
                type: fullFile.mimeType,
                lastModified: new Date(fullFile.lastOpened).getTime(),
              });

              handleFileSelection(fileToProcess, () => {
                invalidateLoadViewCache();
                state.triggerNotify();
              });
            },
          },
          [
            el("div", { class: "name-area" }, [
              el("span", { class: "name" }, [file.name]),
            ]),
            el("div", { class: "date-area" }, [
              el("span", { class: "date" }, [
                new Date(file.lastOpened).toLocaleDateString(),
              ]),
            ]),
            cardThumb,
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

    if (contentArea.isConnected && state.view === "load") {
      contentArea.replaceChildren(cachedRecentList);
    }
  } finally {
    isFetchingRecents = false;
  }
}

export function renderLoadView() {
  const hasFile = state.currentFileName !== "";

  const isPDF = state.fileData?.type === "application/pdf";
  const isRaster =
    typeof state.fileData?.type === "string" &&
    state.fileData.type.startsWith("image/") &&
    !state.fileData.type.includes("svg");

  const children: HTMLElement[] = [];

  const statusSection = el("section", {
    class: `project-status-area ${hasFile || state.isLoading ? "has-active" : ""}`,
  });

  // Permanent "Open Pattern" Card
  const openCard = el(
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

  statusSection.append(openCard);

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

    statusSection.append(
      el("div", { class: "recent-card active-card" }, [
        el("div", { class: "name-area" }, [
          el("h3", { class: "name", style: "margin: 0; font-size: inherit;" }, [
            state.isLoading ? t("Core.loading") : state.currentFileName,
          ]),
        ]),
        el("div", { class: "date-area" }, [
          !state.isLoading
            ? el(
                "div",
                { class: "button-group" },
                [
                  isPDF
                    ? el(
                        "button",
                        {
                          class: "btn-ghost",
                          onclick: () => (state.view = "prep"),
                        },
                        [t("Core.prepPDF")],
                      )
                    : "",
                  el(
                    "button",
                    {
                      class: "btn-ghost",
                      onclick: () => (state.view = "trace"),
                    },
                    [t("Core.traceLines")],
                  ),
                  el(
                    "button",
                    {
                      class: "btn-ghost",
                      onclick: () => (state.view = "project"),
                    },
                    [t("Core.startProjecting")],
                  ),
                ].filter(Boolean) as HTMLElement[],
              )
            : "",
        ]),
        thumbContainer,
      ]),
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
    // Only refresh if we aren't busy loading a file
    recentGridContainer.appendChild(cachedRecentList);
    if (!state.isLoading) loadRecentsLazy(recentGridContainer);
  } else {
    // Cold start - Show Skeleton cards
    const skeletonGrid = el("div", { class: "recent-grid" }, [
      ...Array.from({ length: 4 }).map(() =>
        el("div", { class: "recent-card skeleton" }),
      ),
    ]);
    recentGridContainer.appendChild(skeletonGrid);
    if (!state.isLoading) loadRecentsLazy(recentGridContainer);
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
