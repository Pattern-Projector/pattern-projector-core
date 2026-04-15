import { state } from "@/state";
import { getAllRecentFiles } from "@/lib/storage";
import { handleFileSelection } from "@/lib/file-utils";
import { t, tNode } from "@/lib/i18n";
import { el } from "@/lib/dom";
import "@/views/load.css";

export async function renderLoadView() {
  // Check what should be visible
  const hasFile = state.currentFileName !== "";
  const isPDF = state.currentFileName.toLowerCase().endsWith(".pdf");
  const isSVG = state.currentFileName.toLowerCase().endsWith(".svg");

  if (state.isLoading) {
    return el("div", { class: "view-load" }, [
      el("div", { class: "loading-overlay" }, [t("General.loading")]),
    ]);
  }

  const children: HTMLElement[] = [];

  // 1. Active Project Section
  if (hasFile) {
    const thumbContainer = el("div", {
      id: "current-thumbnail",
      class: "thumbnail-preview",
    });

    if (state.thumbnail) {
      thumbContainer.innerHTML = state.thumbnail;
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
                class: "btn",
                onclick: () => (state.view = "prep"),
              },
              [t("Core.prepPDF")],
            )
          : "",
        el(
          "button",
          {
            id: "go-trace",
            class: "btn",
            onclick: () => (state.view = "trace"),
          },
          [t("Core.traceLines")],
        ),
        isSVG
          ? el(
              "button",
              {
                id: "go-project",
                class: "btn btn-primary",
                onclick: () => (state.view = "project"),
              },
              [t("Core.startProjecting")],
            )
          : "",
      ].filter(Boolean) as HTMLElement[],
    );

    children.push(
      el("section", { class: "active-project" }, [
        thumbContainer,
        el("div", { class: "project-details" }, [
          el("h3", {}, [state.currentFileName]),
          buttonGroup,
        ]),
      ]),
    );
  }

  // 2. Subtle Hint for Empty State
  if (!hasFile) {
    children.push(
      el("section", { class: "empty-state-hint" }, [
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
                  onclick: () =>
                    document.getElementById("header-file-input")?.click(),
                },
                [text],
              ),
          }),
        ),
      ]),
    );
  }

  // 3. Recent Projects Section
  const recentList = el("div", { id: "recent-list", class: "recent-grid" }, [
    el("p", { class: "loading" }, [t("Core.loadingRecent")]),
  ]);

  children.push(
    el("section", { class: "recent-projects" }, [
      el("h2", {}, [t("Core.recentlyViewed")]),
      recentList,
    ]),
  );

  // 4. Modern Drop Overlay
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
      await handleFileSelection(file, () => state.triggerNotify());
    }
  };

  // Render the list asynchronously
  getAllRecentFiles().then((recents) => {
    recentList.innerHTML = ""; // Clear loader
    if (recents.length === 0) {
      recentList.append(el("p", {}, [t("Core.noRecent")]));
    } else {
      recents.forEach((file) => {
        const cardThumb = el("div", { class: "thumbnail" });
        if (file.thumbnail) {
          cardThumb.innerHTML = file.thumbnail;
        } else {
          cardThumb.textContent = file.type.toUpperCase();
        }

        const card = el(
          "div",
          {
            class: "recent-card",
            "data-id": file.id,
            onclick: async () => {
              state.pdfData = file.data;
              state.currentFileName = file.name;
              state.thumbnail = file.thumbnail || "";
              state.triggerNotify();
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
        recentList.append(card);
      });
    }
  });

  return viewLoad;
}
