import { state } from "../state";
import { saveFileToIDB, getAllRecentFiles } from "@/lib/storage";
import MupdfWorker from "../mupdf-worker.ts?worker";
import "./load.css";

export async function renderLoadView() {
  const container = document.createElement("div");
  container.className = "view-load";

  // Check what should be visible
  const hasFile = state.currentFileName !== "";
  const isPDF = state.currentFileName.toLowerCase().endsWith(".pdf");
  const isSVG = state.currentFileName.toLowerCase().endsWith(".svg");

  container.innerHTML = `
        ${
          hasFile
            ? `
            <section class="active-project">
                <div id="current-thumbnail" class="thumbnail-preview">
                    ${state.thumbnail ? state.thumbnail : `<span style="font-size: 2rem;">📄</span>`}
                </div>
                <div class="project-details">
                    <h3>${state.currentFileName}</h3>
                    <div class="button-group">
                        ${isPDF ? `<button id="go-prep" class="btn">Edit/Prep PDF</button>` : ""}
                        <button id="go-trace" class="btn">Trace Lines</button>
                        ${isSVG ? `<button id="go-project" class="btn btn-primary">Start Projecting</button>` : ""}
                    </div>
                </div>
            </section>
        `
            : ""
        }

        <section class="drop-zone" id="drop-zone">
            <p>Drag & Drop Pattern (PDF, JPG, PNG, SVG)</p>
            <input type="file" id="file-input" hidden accept=".pdf,.jpg,.jpeg,.png,.svg" />
            <button class="btn-primary">Browse Files</button>
        </section>
        
        <section class="recent-projects">
            <h2>Recently Viewed</h2>
            <div id="recent-list" class="recent-grid">
                <p class="loading">Loading recent projects...</p>
            </div>
        </section>
    `;

  // 1. Setup File Input Listeners
  const fileInput = container.querySelector("#file-input") as HTMLInputElement;
  const browseBtn = container.querySelector(
    ".btn-primary",
  ) as HTMLButtonElement;
  const dropZone = container.querySelector("#drop-zone") as HTMLElement;

  browseBtn.onclick = () => fileInput.click();

  fileInput.onchange = async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (file) await handleFileSelection(file);
  };

  container
    .querySelector("#go-prep")
    ?.addEventListener("click", () => (state.view = "prep"));
  container
    .querySelector("#go-trace")
    ?.addEventListener("click", () => (state.view = "trace"));
  container
    .querySelector("#go-project")
    ?.addEventListener("click", () => (state.view = "project"));

  // 2. Drag & Drop Logic
  dropZone.ondragover = (e) => {
    e.preventDefault();
    dropZone.classList.add("active");
  };
  dropZone.ondragleave = () => dropZone.classList.remove("active");
  dropZone.ondrop = async (e) => {
    e.preventDefault();
    const file = e.dataTransfer?.files[0];
    if (file) await handleFileSelection(file);
  };

  // 3. Render the Recent List
  renderRecentList(container.querySelector("#recent-list")!);

  return container;
}

async function handleFileSelection(file: File) {
  // 1. Generate Thumbnail
  let thumbnail = "";
  if (file.type.includes("pdf")) {
    thumbnail = await getPDFThumbnail(file);
  }

  // 2. Save to IDB
  const savedFile = await saveFileToIDB(file, thumbnail);

  // 3. Update state
  state.pdfData = savedFile.data;
  state.currentFileName = savedFile.name;
  state.thumbnail = savedFile.thumbnail || "";

  // 4. FORCE RE-RENDER
  // Since we are in the 'load' view, we just call the render function again
  const appRoot = document.getElementById("app");
  if (appRoot) {
    appRoot.innerHTML = "";
    appRoot.appendChild(await renderLoadView());
  }
}

async function getPDFThumbnail(file: File): Promise<string> {
  return new Promise((resolve) => {
    const tempWorker = new MupdfWorker();
    tempWorker.onmessage = (e) => {
      if (e.data.type === "THUMBNAIL") resolve(e.data.svg);
      if (e.data.type === "ERROR") resolve("");
      tempWorker.terminate();
    };
    tempWorker.onerror = () => {
      resolve("");
      tempWorker.terminate();
    };

    file
      .arrayBuffer()
      .then((buf) => {
        tempWorker.postMessage({ type: "GET_THUMBNAIL", pdfBuffer: buf });
      })
      .catch(() => resolve(""));
  });
}

async function renderRecentList(listContainer: HTMLElement) {
  const recents = await getAllRecentFiles();

  if (recents.length === 0) {
    listContainer.innerHTML = "<p>No recent patterns found.</p>";
    return;
  }

  listContainer.innerHTML = recents
    .map(
      (file) => `
        <div class="recent-card" data-id="${file.id}">
            <div class="thumbnail">
                ${file.thumbnail ? file.thumbnail : file.type.toUpperCase()}
            </div>
            <div class="info">
                <span class="name">${file.name}</span>
                <span class="date">${new Date(file.lastOpened).toLocaleDateString()}</span>
            </div>
        </div>
    `,
    )
    .join("");

  // Attach click listeners to cards
  listContainer.querySelectorAll(".recent-card").forEach((card) => {
    card.addEventListener("click", async () => {
      const id = card.getAttribute("data-id")!;
      const selected = recents.find((f) => f.id === id);
      if (selected) {
        state.pdfData = selected.data;
        state.currentFileName = selected.name;
        state.thumbnail = selected.thumbnail || "";
        const appRoot = document.getElementById("app");
        if (appRoot) {
          appRoot.innerHTML = "";
          appRoot.appendChild(await renderLoadView());
        }
      }
    });
  });
}
