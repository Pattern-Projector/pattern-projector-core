import "@/style.css";
import { state, type ViewResult } from "@/state";
import { renderLoadView } from "@/views/load";
import { renderPrepView } from "@/views/prep";
import { renderTraceView } from "@/views/trace";
import { renderHeader } from "@/components/header";
import { renderFooter } from "@/components/footer";
import { openDocs } from "@/components/sidebar";
import { handleFileSelection } from "@/lib/file-utils";
import { getFileById } from "@/lib/storage";
import { renderProjectView } from "@/views/project";
import { renderAlterView } from "@/views/alter";
import { renderArrangeView } from "@/views/arrange";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { initTooltip } from "@/components/tooltip";
import { handleGlobalError } from "@/lib/error-handler";

window.addEventListener("error", (event) => {
  handleGlobalError(event.error || new Error(event.message));
});

window.addEventListener("unhandledrejection", (event) => {
  handleGlobalError(event.reason);
});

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
        
        registration.addEventListener("updatefound", () => {
          const newWorker = registration.installing;
          if (!newWorker) return;
          newWorker.addEventListener("statechange", () => {
            if (newWorker.state === "installed" && !navigator.serviceWorker.controller) {
              if (navigator.webdriver && !window.location.search.includes("test-toast=true")) return;
              
              const toast = document.createElement("div");
              toast.textContent = "App is ready to be used offline.";
              toast.style.cssText = `
                position: fixed;
                bottom: 20px;
                left: 50%;
                transform: translateX(-50%);
                background: var(--text-main, #333);
                color: var(--bg-header, #fff);
                padding: 12px 24px;
                border-radius: 8px;
                font-family: inherit;
                font-weight: 500;
                box-shadow: 0 4px 6px rgba(0,0,0,0.1);
                z-index: 10000;
                opacity: 0;
                transition: opacity 0.3s ease-in-out;
              `;
              document.body.appendChild(toast);
              
              // Fade in
              requestAnimationFrame(() => {
                toast.style.opacity = "1";
              });
              
              // Remove after 3 seconds
              setTimeout(() => {
                toast.style.opacity = "0";
                setTimeout(() => toast.remove(), 300);
              }, 3000);
            }
          });
        });
      })
      .catch((error) => {
        console.error("Service Worker registration failed:", error);
      });
  });
}

async function bootstrap() {
  const appRoot = document.getElementById("app");
  if (!appRoot) return;

  if (sessionStorage.getItem("pwa_open_attempt") === "true") {
    sessionStorage.removeItem("pwa_open_attempt");
    // If the browser tab reloaded instead of opening the standalone app, the intent failed.
    const isStandalone = 
      window.matchMedia("(display-mode: standalone)").matches ||
      window.matchMedia("(display-mode: fullscreen)").matches ||
      window.matchMedia("(display-mode: minimal-ui)").matches ||
      (navigator as any).standalone === true;

    if (!isStandalone) {
      localStorage.removeItem(STORAGE_KEYS.PWA_INSTALLED);
    }
  }

  const savedTheme =
    localStorage.getItem(STORAGE_KEYS.THEME) ||
    (window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light");
  document.documentElement.dataset.theme = savedTheme;

  const savedMenuPos = localStorage.getItem("menuPosition") || "top";
  document.documentElement.dataset.menuPosition = savedMenuPos;
  document.documentElement.dataset.showLabels = state.showButtonLabels ? "true" : "false";

  initTooltip();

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
  let currentActiveView: string = state.view;

  const route = async () => {
    const leavingLoad = currentActiveView === "load" && state.view !== "load";
    currentActiveView = state.view;

    if (leavingLoad && state.autoFullScreen && !document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
      
      import("@/lib/storage-keys").then(({ STORAGE_KEYS }) => {
        if (!localStorage.getItem(STORAGE_KEYS.HAS_SEEN_AUTO_FULLSCREEN_MODAL)) {
          localStorage.setItem(STORAGE_KEYS.HAS_SEEN_AUTO_FULLSCREEN_MODAL, "true");
          import("@/lib/i18n").then(({ t }) => {
            import("@/components/modal").then(({ createModal }) => {
              import("@/lib/dom").then(({ el }) => {
                const { close } = createModal({
                  title: t("Core.autoFullScreenModalTitle") || "Auto Full Screen",
                  body: t("Core.autoFullScreenModalMessage") || "Auto full screen is on by default. You can change this behavior at any time in the sidebar menu.",
                  actions: [
                    el("button", { class: "btn-ghost", onclick: () => {
                      state.autoFullScreen = false;
                      if (document.fullscreenElement) {
                        document.exitFullscreen().catch(() => {});
                      }
                      close();
                    } }, [t("Core.autoFullScreenModalTurnOff") || "Turn Off"]),
                    el("button", { class: "btn-primary", onclick: () => close() }, [t("Core.autoFullScreenModalKeepOn") || "Keep On"])
                  ]
                });
              });
            });
          });
        }
      });
    }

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
      case "arrange":
        viewResult = await renderArrangeView();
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

  const docsParam = urlParams.get("docs");
  if (docsParam) {
    openDocs(docsParam);
  } else if (window.location.hash.startsWith("#docs-")) {
    const section = window.location.hash.replace("#docs-", "");
    openDocs(section);
  }
}

// Start the app
bootstrap();
