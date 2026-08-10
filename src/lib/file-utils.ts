import { state } from "@/state";
import { saveFileToIDB } from "@/lib/storage";
import MupdfWorker from "@/mupdf-worker.ts?worker";
import { preRenderPDF, resetSession } from "@/views/prep-engine";

export function sniffMimeType(buf: ArrayBuffer): string | null {
  const bytes = new Uint8Array(buf.slice(0, 12));
  const sig = Array.from(bytes).map(b => b.toString(16).padStart(2, "0")).join("");
  if (sig.startsWith("25504446")) {
    return "application/pdf";
  } else {
    const textPrefix = new TextDecoder().decode(new Uint8Array(buf.slice(0, 2048)));
    if (textPrefix.includes("%PDF-")) {
      return "application/pdf";
    }
    if (/<svg/i.test(textPrefix)) {
      return "image/svg+xml";
    }
  }
  return null;
}

export async function getPDFThumbnail(file: File): Promise<string> {
  return new Promise((resolve) => {
    const tempWorker = new MupdfWorker();
    let timeoutId: number | null = null;
    
    const cleanup = (result: string) => {
      if (timeoutId) clearTimeout(timeoutId);
      tempWorker.terminate();
      resolve(result);
    };

    timeoutId = window.setTimeout(() => {
      cleanup("");
    }, 10000); // 10 second timeout

    tempWorker.onmessage = (e) => {
      if (e.data.type === "THUMBNAIL") cleanup(e.data.svg);
      else if (e.data.type === "ERROR") cleanup("");
    };
    
    tempWorker.onerror = () => {
      cleanup("");
    };

    file
      .arrayBuffer()
      .then((buf) => {
        tempWorker.postMessage({ type: "GET_THUMBNAIL", pdfBuffer: buf });
      })
      .catch(() => cleanup(""));
  });
}

export async function getImageThumbnail(file: File): Promise<string> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      const MAX_SIZE = 200;
      let width = img.naturalWidth; // also prefer naturalWidth/naturalHeight
      let height = img.naturalHeight;

      if (width > height) {
        if (width > MAX_SIZE) {
          height *= MAX_SIZE / width;
          width = MAX_SIZE;
        }
      } else {
        if (height > MAX_SIZE) {
          width *= MAX_SIZE / height;
          height = MAX_SIZE;
        }
      }

      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      ctx?.drawImage(img, 0, 0, width, height);

      URL.revokeObjectURL(url); // ✅ safe to revoke now — drawing is done
      resolve(canvas.toDataURL("image/webp", 0.7));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve("");
    };
    img.src = url;
  });
}

export async function handleFileSelection(
  file: File,
  reRenderCallback: () => void,
) {
  state.isLoading = true;
  reRenderCallback();

  // Reset the engine's session data for the previous file
  resetSession(file.name);

  // Sniff the actual file type using the first 2048 bytes
  const headerBuf = await file.slice(0, 2048).arrayBuffer();
  const realMimeType = sniffMimeType(headerBuf) || file.type;
  const trueFile = new File([file], file.name, { type: realMimeType, lastModified: file.lastModified });

  // 1. Save to IDB immediately (without waiting for thumbnail)
  const savedFile = await saveFileToIDB(trueFile);

  // 2. Update state so buttons/tools are available right away
  state.fileData = savedFile.data;
  state.currentFileName = savedFile.name;
  state.thumbnail = savedFile.thumbnail || "";
  state.isLoading = false;

  if (state.view === "info") {
    state.view = "load";
  }
  reRenderCallback();

  // 3. Kick off background thumbnail generation if missing
  if (!state.thumbnail) {
    state.isThumbnailLoading = true;
    reRenderCallback();

    let thumbnail = "";
    if (trueFile.type.includes("pdf")) {
      thumbnail = await getPDFThumbnail(trueFile);
    } else if (trueFile.type.includes("svg")) {
      thumbnail = await trueFile.text();
    } else if (trueFile.type.startsWith("image/")) {
      thumbnail = await getImageThumbnail(trueFile);
    }

    // Only update if the user hasn't switched files in the meantime
    if (state.currentFileName === trueFile.name) {
      state.thumbnail = thumbnail;
      state.isThumbnailLoading = false;
      await saveFileToIDB(trueFile, thumbnail);
      reRenderCallback();
    }
  }

  // 4. Trigger background rendering for Prep view if it's a PDF
  if (trueFile.type.includes("pdf")) {
    preRenderPDF(trueFile);
  }
}

import type { ViewMode } from "@/state";

/**
 * Determines whether a given view is supported for a specific file name.
 */
export function isViewSupported(view: ViewMode | "calibrate", fileName?: string, mimeType?: string): boolean {
  if (view === "load" || view === "info") return true;
  
  if (!fileName && !mimeType) return false;
  
  const lowerName = fileName?.toLowerCase() || "";
  const isPDF = mimeType ? mimeType.includes("pdf") : lowerName.endsWith(".pdf");
  const isSVG = mimeType ? mimeType.includes("svg") : lowerName.endsWith(".svg");
  const isImage = mimeType 
    ? (mimeType === "image/png" || mimeType === "image/jpeg" || mimeType === "image/jpg")
    : (lowerName.endsWith(".png") || lowerName.endsWith(".jpg") || lowerName.endsWith(".jpeg"));

  switch (view) {
    case "prep":
    case "arrange":
      return isPDF || isSVG;
    case "alter":
      return isSVG;
    case "trace":
      return isPDF || isImage;
    case "project":
    case "calibrate":
      return isPDF || isSVG || isImage;
    default:
      return false;
  }
}

/**
 * Returns a list of supported file types for a specific view mode.
 */
export function getSupportedFileTypesList(view: ViewMode | "calibrate"): string[] {
  switch (view) {
    case "prep":
    case "arrange":
      return ["PDF", "SVG"];
    case "alter":
      return ["SVG"];
    case "trace":
      return ["PDF", "Image"];
    case "project":
    case "calibrate":
      return ["PDF", "SVG", "Image"];
    default:
      return [];
  }
}

/**
 * Parses an SVG length attribute (e.g., "5in", "29.7cm", "100px", "100%") 
 * into Points (72 DPI). If it's a percentage or unparseable, returns the fallback.
 */
export function parseSvgLengthToPoints(val: string | null | undefined, fallback: number): number {
  if (!val || val.includes("%")) return fallback;
  const num = parseFloat(val);
  if (isNaN(num)) return fallback;
  const lowerVal = val.toLowerCase();
  if (lowerVal.endsWith("in")) return num * 72;
  if (lowerVal.endsWith("cm")) return num * (72 / 2.54);
  if (lowerVal.endsWith("mm")) return num * (72 / 25.4);
  if (lowerVal.endsWith("pt")) return num;
  if (lowerVal.endsWith("pc")) return num * 12;
  // If unit is px or no unit, SVG standard assumes 96 DPI (CSS pixels).
  // Convert from 96 DPI CSS pixels to 72 DPI points:
  return num * (72 / 96);
}
