import "@/style.css";
import { state, type ViewResult } from "@/state";
import { renderLoadView } from "@/views/load";
import { renderPrepView } from "@/views/prep";
import { renderTraceView } from "@/views/trace";
import { renderHeader } from "@/components/header";
import { renderFooter } from "@/components/footer";
import { handleFileSelection } from "@/lib/file-utils";
import { getAllRecentFiles, getFileById } from "@/lib/storage";
import { renderProjectView } from "@/views/project";
import { renderAlterView } from "@/views/alter";
import * as Engine from "@/views/project-engine";
import { STORAGE_KEYS } from "@/lib/storage-keys";

export let deferredInstallPrompt: any = null;
export let wasInstalled = false;

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  localStorage.removeItem(STORAGE_KEYS.PWA_INSTALLED);
  state.triggerNotify(); // Re-render to show install button
});

(window as any).state = state;


window.addEventListener("appinstalled", () => {
  deferredInstallPrompt = null;
  wasInstalled = true;
  localStorage.setItem(STORAGE_KEYS.PWA_INSTALLED, "true");
  state.triggerNotify(); // Re-render to update or hide button
});

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("DOMContentLoaded", () => {
    navigator.serviceWorker
      .register("/sw.js")
      .then((registration) => {
        console.log(
          "Service Worker registered with scope:",
          registration.scope,
        );
      })
      .catch((error) => {
        console.error("Service Worker registration failed:", error);
      });
  });
}

async function bootstrap() {
  const appRoot = document.getElementById("app");
  if (!appRoot) return;

  const savedTheme =
    localStorage.getItem(STORAGE_KEYS.THEME) ||
    (window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light");
  document.documentElement.dataset.theme = savedTheme;

  if (!history.state) {
    history.replaceState({ view: state.view }, "", "");
  }

  const headerContainer = document.createElement("div");
  headerContainer.id = "header-container";

  const viewContainer = document.createElement("div");
  viewContainer.id = "view-container";

  // Atomic update of app structure to prevent duplication if bootstrap runs multiple times
  appRoot.replaceChildren(headerContainer, viewContainer);

  let activeViewDestroy: (() => void) | null = null;

  const route = async () => {
    // Destroy the previous view before rendering the new one
    if (activeViewDestroy) {
      activeViewDestroy();
      activeViewDestroy = null;
    }

    let viewResult: HTMLElement | ViewResult;
    let showFooter = false;

    switch (state.view) {
      case "load":
        viewResult = await renderLoadView();
        showFooter = true;
        break;
      case "prep":
        viewResult = await renderPrepView();
        break;
      case "trace":
        viewResult = await renderTraceView();
        break;
      case "project":
        viewResult = await renderProjectView();
        break;
      case "alter":
        viewResult = await renderAlterView();
        break;
      default:
        viewResult = await renderLoadView();
        showFooter = true;
    }

    // Extract element and destroy from ViewResult, or treat as plain element
    let viewNode: HTMLElement;
    if (viewResult && typeof viewResult === "object" && "destroy" in viewResult) {
      viewNode = viewResult.element;
      activeViewDestroy = viewResult.destroy;
    } else {
      viewNode = viewResult as HTMLElement;
    }

    // replaceChildren is an atomic way to update content and prevent layout flickering.
    headerContainer.replaceChildren(renderHeader());

    const nodes: (Node | string)[] = [viewNode];

    if (showFooter) {
      nodes.push(renderFooter());
    }
    
    // Clearing and updating in one step prevents footers or views from stacking if route() overlaps
    viewContainer.replaceChildren(...nodes);
  };

  window.addEventListener("popstate", (event) => {
    const targetView = (event.state && event.state.view) || "load";
    state.silentSetView(targetView);
  });

  state.onViewChange(() => {
    route();
  });

  // Initial Route
  route();

  const urlParams = new URLSearchParams(window.location.search);
  const shareId = urlParams.get("shareId");
  if (shareId) {
    const shared = await getFileById(shareId);
    if (shared && shared.data instanceof File) {
      // Use existing logic to process the shared file (generates thumbnails, etc.)
      await handleFileSelection(shared.data, () => state.triggerNotify());
      window.history.replaceState({}, "", "/");
    }
  }
}

// Start the app
bootstrap();
