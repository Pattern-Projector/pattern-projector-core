import { state } from "../state";
import { getAllRecentFiles } from "@/lib/storage";
import { handleFileSelection } from "../lib/file-utils";
import { el } from "../lib/dom";
import "./load.css";

export async function renderLoadView() {
  // Check what should be visible
  const hasFile = state.currentFileName !== "";
  const isPDF = state.currentFileName.toLowerCase().endsWith(".pdf");
  const isSVG = state.currentFileName.toLowerCase().endsWith(".svg");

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
      thumbContainer.append(el("span", { style: "font-size: 2rem;" }, ["📄"]));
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
              ["Edit/Prep PDF"],
            )
          : "",
        el(
          "button",
          {
            id: "go-trace",
            class: "btn",
            onclick: () => (state.view = "trace"),
          },
          ["Trace Lines"],
        ),
        isSVG
          ? el(
              "button",
              {
                id: "go-project",
                class: "btn btn-primary",
                onclick: () => (state.view = "project"),
              },
              ["Start Projecting"],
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

  // 2. Drop Zone Section
  const dropZone = el(
    "section",
    {
      class: "drop-zone",
      id: "drop-zone",
      ondragover: (e: DragEvent) => {
        e.preventDefault();
        dropZone.classList.add("active");
      },
      ondragleave: () => dropZone.classList.remove("active"),
      ondrop: async (e: DragEvent) => {
        e.preventDefault();
        const file = e.dataTransfer?.files[0];
        if (file) {
          await handleFileSelection(file, async () => {
            const viewContainer = document.getElementById("view-container");
            if (viewContainer) {
              viewContainer.innerHTML = "";
              viewContainer.appendChild(await renderLoadView());
            }
          });
        }
      },
    },
    [
      el("p", {}, ["Drag & Drop Pattern (PDF, JPG, PNG, SVG)"]),
      el("p", { class: "small" }, ["or use the Open button above"]),
    ],
  );
  children.push(dropZone);

  // 3. Recent Projects Section
  const recentList = el("div", { id: "recent-list", class: "recent-grid" }, [
    el("p", { class: "loading" }, ["Loading recent projects..."]),
  ]);
  children.push(
    el("section", { class: "recent-projects" }, [
      el("h2", {}, ["Recently Viewed"]),
      recentList,
    ]),
  );

  // Render the list asynchronously
  getAllRecentFiles().then((recents) => {
    recentList.innerHTML = ""; // Clear loader
    if (recents.length === 0) {
      recentList.append(el("p", {}, ["No recent patterns found."]));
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
              const viewContainer = document.getElementById("view-container");
              if (viewContainer) {
                viewContainer.innerHTML = "";
                viewContainer.appendChild(await renderLoadView());
              }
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

  return el("div", { class: "view-load" }, children);
}
