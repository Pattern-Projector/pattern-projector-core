import { state } from "../state";
import { saveFileToIDB, getAllRecentFiles } from "@/lib/storage";

export async function renderLoadView() {
  const container = document.createElement("div");
  container.className = "view-load";

  container.innerHTML = `
        <section class="drop-zone" id="drop-zone">
            <p>Drag & Drop Pattern (PDF, JPG, PNG, SVG)</p>
            <input type="file" id="file-input" hidden accept=".pdf,.jpg,.jpeg,.png" />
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
  // 1. Save to IndexedDB
  const savedFile = await saveFileToIDB(file);

  // 2. Update Global State without changing the view yet
  state.pdfData = savedFile.data;
  state.currentFileName = savedFile.name;

  // 3. Re-render the load view to show "Current Project" options
  // instead of jumping straight to prep
  const appRoot = document.getElementById("app")!;
  appRoot.innerHTML = "";
  appRoot.appendChild(await renderLoadView());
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
