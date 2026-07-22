import "@/style.css";
import { state } from "@/state";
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

export let deferredInstallPrompt: any = null;
export let wasInstalled = false;

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  localStorage.removeItem("pwa-installed");
  state.triggerNotify(); // Re-render to show install button
});

(window as any).state = state;


window.addEventListener("appinstalled", () => {
  deferredInstallPrompt = null;
  wasInstalled = true;
  localStorage.setItem("pwa-installed", "true");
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
    localStorage.getItem("theme") ||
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

  const route = async () => {
    let viewNode: Node | string;
    let showFooter = false;

    switch (state.view) {
      case "load":
        viewNode = await renderLoadView();
        showFooter = true;
        break;
      case "prep":
        viewNode = await renderPrepView();
        break;
      case "trace":
        viewNode = await renderTraceView();
        break;
      case "project":
        viewNode = await renderProjectView();
        break;
      case "alter":
        viewNode = await renderAlterView();
        break;
      default:
        viewNode = await renderLoadView();
        showFooter = true;
    }

    // replaceChildren is an atomic way to update content and prevent layout flickering.
    headerContainer.replaceChildren(renderHeader());

    const nodes: (Node | string)[] = [];
    
    if (typeof viewNode === "string") {
      const temp = document.createElement("div");
      temp.innerHTML = viewNode;
      nodes.push(...Array.from(temp.childNodes));
    } else {
      nodes.push(viewNode);
    }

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
