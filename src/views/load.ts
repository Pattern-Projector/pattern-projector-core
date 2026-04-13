import { state } from "../state";
import { saveFileToIDB, getAllRecentFiles } from "@/lib/storage";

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
            <section class="active-project" style="margin-bottom: 2rem; padding: 1rem; background: #e2e8f0; border-radius: 8px;">
                <h3>Selected: ${state.currentFileName}</h3>
                <div class="button-group">
                    ${isPDF ? `<button id="go-prep" class="btn">Edit/Prep PDF</button>` : ""}
                    <button id="go-trace" class="btn">Trace Lines</button>
                    ${isSVG ? `<button id="go-project" class="btn btn-primary">Start Projecting</button>` : ""}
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
  // 1. Save to IDB
  const savedFile = await saveFileToIDB(file);

  // 2. Update state
  state.pdfData = savedFile.data;
  state.currentFileName = savedFile.name;

  // 3. FORCE RE-RENDER
  // Since we are in the 'load' view, we just call the render function again
  const appRoot = document.getElementById("app");
  if (appRoot) {
    appRoot.innerHTML = "";
    appRoot.appendChild(await renderLoadView());
  }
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
            <div class="thumbnail">${file.type.toUpperCase()}</div>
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
      // Logic to pull from IDB and set state.view
    });
  });
}
