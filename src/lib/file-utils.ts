import { state } from "@/state";
import { saveFileToIDB } from "@/lib/storage";
import MupdfWorker from "@/mupdf-worker.ts?worker";

export async function getPDFThumbnail(file: File): Promise<string> {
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

export async function handleFileSelection(
  file: File,
  reRenderCallback: () => void,
) {
  state.isLoading = true;
  reRenderCallback();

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

  // 4. Update view if not already on a project-ready view
  if (state.view === "info") {
    state.view = "load";
  }

  // 5. Trigger UI update
  state.isLoading = false;
  reRenderCallback();
}
