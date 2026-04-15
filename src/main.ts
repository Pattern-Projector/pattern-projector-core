import "@/style.css";
import { state } from "@/state";
import { renderLoadView } from "@/views/load";
import { renderHeader } from "@/components/header";
import { renderFooter } from "@/components/footer";
import { handleFileSelection } from "@/lib/file-utils";
import { getAllRecentFiles } from "@/lib/storage";

/** Global state to handle PWA installation prompt */
export let deferredInstallPrompt: any = null;
/** Flag to track if the app was installed during this session */
export let wasInstalled = false;

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  // If the browser offers the install prompt, the app is not currently installed
  localStorage.removeItem("pwa-installed");
  state.triggerNotify(); // Re-render to show install button
});

window.addEventListener("appinstalled", () => {
  deferredInstallPrompt = null;
  wasInstalled = true;
  localStorage.setItem("pwa-installed", "true");
  state.triggerNotify(); // Re-render to update or hide button
});

// Register Service Worker for Offline & PWA features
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

  // Initialize history state for the first load so we can return to it later.
  if (!history.state) {
    history.replaceState({ view: state.view }, "", "");
  }

  // Create containers for persistent and dynamic components
  const headerContainer = document.createElement("div");
  headerContainer.id = "header-container";
  appRoot.appendChild(headerContainer);

  const viewContainer = document.createElement("div");
  viewContainer.id = "view-container";
  appRoot.appendChild(viewContainer);

  // The Router: Swaps views based on state.view
  const route = async () => {
    // Update the header (now reactive to install prompts)
    headerContainer.innerHTML = "";
    headerContainer.appendChild(renderHeader());

    // Clear only the dynamic view content, keeping the header intact
    viewContainer.innerHTML = "";

    switch (state.view) {
      case "load":
        viewContainer.appendChild(await renderLoadView());
        viewContainer.appendChild(renderFooter());
        break;
      case "prep":
        viewContainer.innerHTML = "<h1>Prep View</h1>";
        break;
      case "trace":
        viewContainer.innerHTML = "<h1>Trace View</h1>";
        break;
      case "project":
        viewContainer.innerHTML = "<h1>Calibration & Projection</h1>";
        break;
      default:
        state.view = "load";
    }
  };

  // Handle Browser Back/Forward buttons
  window.addEventListener("popstate", (event) => {
    // Default to 'load' if we returned to the initial entry without state
    const targetView = (event.state && event.state.view) || "load";
    // Update the internal state; this triggers state.onViewChange -> route()
    state.silentSetView(targetView);
  });

  // Listen for state changes (view swaps, file loads, etc.)
  state.onViewChange(() => {
    route();
  });

  // Initial Route
  route();

  // Check for shared file from Share Target
  const urlParams = new URLSearchParams(window.location.search);
  const shareId = urlParams.get("shareId");
  if (shareId) {
    const recents = await getAllRecentFiles();
    const shared = recents.find((f) => f.id === shareId);
    if (shared && shared.data instanceof File) {
      // Use existing logic to process the shared file (generates thumbnails, etc.)
      await handleFileSelection(shared.data, () => state.triggerNotify());
      window.history.replaceState({}, "", "/");
    }
  }
}

// Start the app
bootstrap();
