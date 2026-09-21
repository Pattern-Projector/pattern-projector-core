import { state } from "@/state";
import { deferredInstallPrompt, wasInstalled } from "@/main";
import { handleFileSelection } from "@/lib/file-utils";
import { t } from "@/lib/i18n";
import { el } from "@/lib/dom";
import { renderViewSelector } from "@/components/view-selector";
import { invalidateLoadViewCache } from "@/views/load";
import { toggleSidebar } from "@/components/sidebar";
import { LOGO_SVG } from "@/components/icons";
import { showOpenInstructions } from "@/components/install-prompt";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import "@/components/header.css";



export function renderHeader() {
  const fileInput = el("input", {
    type: "file",
    id: "header-file-input",
    hidden: true,
    accept: ".pdf,.jpg,.jpeg,.png,.svg",
    onchange: async (e: Event) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (file) {
        state.isLoading = true;
        state.currentFileName = "";
        state.thumbnail = "";
        state.fileData = null as any;
        state.triggerNotify();
        await handleFileSelection(file, () => {
          invalidateLoadViewCache();
          // Reset loading only when data is ready to prevent UI flickering
          if (state.currentFileName) {
            state.isLoading = false;
          }
          state.triggerNotify();
        });
      } else {
        state.isLoading = false;
        state.triggerNotify();
      }
      (e.target as HTMLInputElement).value = "";
    },
    oncancel: () => {
      state.isLoading = false;
      state.triggerNotify();
    },
  });

  const logoIcon = el("div", { class: "logo-icon" });
  logoIcon.innerHTML = LOGO_SVG;

  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
  const isAndroid = /Android/.test(navigator.userAgent);
  const isMobile = isIOS || isAndroid;

  const isStandalone = 
    (typeof window.matchMedia === "function" && window.matchMedia("(display-mode: standalone)").matches) ||
    (navigator as any).standalone === true ||
    (isMobile && typeof window.matchMedia === "function" && (window.matchMedia("(display-mode: fullscreen)").matches || window.matchMedia("(display-mode: minimal-ui)").matches));
    
  const isPwaInstalled = localStorage.getItem(STORAGE_KEYS.PWA_INSTALLED) === "true";
  const isChromeAndroid =
    /Chrome/.test(navigator.userAgent) && isAndroid;

  const actions: HTMLElement[] = [fileInput];

  if (state.headerActions) {
    actions.push(...state.headerActions);
  }

  const hasFile = state.currentFileName !== "";
  const fileName = state.currentFileName.toLowerCase();
  const isPDF = fileName.endsWith(".pdf");
  const isSVG = fileName.endsWith(".svg");
  const isImage = /\.(jpg|jpeg|png|webp)$/i.test(fileName);

  const isChromium = /Chrome|Edg/.test(navigator.userAgent);
  
  // Show the install button on all browsers, but warn non-Chromium desktop users.
  const showInstallBtn = true;

  if (
    state.view === "load" &&
    !isStandalone &&
    showInstallBtn
  ) {
    const isInstallable = !!deferredInstallPrompt;
    const looksInstalled = isPwaInstalled && !state.forceShowInstallButton;
    
    const isUnsupportedDesktop = !isMobile && !isChromium;

    const installBtn = el(
      "button",
      {
        id: "btn-install",
        class: "btn-ghost",
        onclick: async () => {
          if (looksInstalled) {
            if (isChromeAndroid) {
              // On Android Chrome, navigating to scope triggers the intent if installed.
              // We set a flag to detect if it fails and just reloads the page.
              sessionStorage.setItem("pwa_open_attempt", "true");
              window.location.href = "/";
            } else {
              showOpenInstructions("open");
            }
          } else {
            if (isUnsupportedDesktop) {
              showOpenInstructions("unsupported");
              return;
            }
            
            if (isInstallable) {
              deferredInstallPrompt.prompt();
              const { outcome } = await deferredInstallPrompt.userChoice;
              if (outcome === "accepted") {
                state.triggerNotify();
              }
            } else {
              // Show instructions on how to manually install the app
              showOpenInstructions("install");
            }
          }
        },
      },
      [
        el("span", { class: "material-symbols-rounded" }, [
          looksInstalled ? "launch" : "install_desktop",
        ]),
        el("span", { class: "btn-text" }, [
          looksInstalled ? t("Core.openInApp") : t("InstallButton.title"),
        ]),
      ],
    );
    actions.push(installBtn);
  }



  actions.push(
    el(
      "button",
      {
        class: "btn-ghost",
        onclick: () => toggleSidebar(),
      },
      [el("span", { class: "material-symbols-rounded" }, ["menu"])],
    ),
  );

  const header = el("header", { class: "app-header", "data-view": state.view }, [
    el("div", { class: "header-content" }, [
      el("div", { class: "header-left" }, [
        renderViewSelector(
          el("div", { class: "logo", id: "logo-home" }, [logoIcon])
        )
      ]),
      el("div", { class: "header-toolbar-container" }, state.headerToolbar ? [state.headerToolbar] : []),
      el("div", { class: "header-right" }, [
        el("div", { class: "header-actions" }, actions)
      ]),
    ]),
  ]);

  setupHeaderAutoWrap(header);

  return header;
}

function setupHeaderAutoWrap(header: HTMLElement) {
  const checkWrap = () => {
    if (!header.isConnected) return;
    const content = header.querySelector(".header-content") as HTMLElement | null;
    const left = header.querySelector(".header-left") as HTMLElement | null;
    const toolbarContainer = header.querySelector(".header-toolbar-container") as HTMLElement | null;
    const right = header.querySelector(".header-right") as HTMLElement | null;

    if (!content || !left || !right) return;

    const toolbarChild = toolbarContainer?.firstElementChild as HTMLElement | null;
    if (!toolbarChild || toolbarContainer?.children.length === 0) {
      header.removeAttribute("data-wrapped");
      return;
    }

    const leftWidth = left.offsetWidth;
    const rightWidth = right.offsetWidth;
    const availableWidth = content.clientWidth;

    const container = (toolbarChild.firstElementChild?.classList.contains("toolbar-tabs"))
      ? (toolbarChild.firstElementChild as HTMLElement)
      : toolbarChild;
    const items = Array.from(container.children) as HTMLElement[];
    const toolbarNaturalWidth = items.length > 0
      ? items.reduce((sum, item) => sum + item.offsetWidth, 0) + Math.max(0, items.length - 1) * 8
      : toolbarChild.scrollWidth;

    const gapSafety = 32;
    if (leftWidth + toolbarNaturalWidth + rightWidth + gapSafety > availableWidth) {
      header.setAttribute("data-wrapped", "true");
    } else {
      header.removeAttribute("data-wrapped");
    }
  };

  if (typeof ResizeObserver !== "undefined") {
    const ro = new ResizeObserver(() => {
      checkWrap();
    });
    ro.observe(header);
    const content = header.querySelector(".header-content");
    if (content) ro.observe(content);
    const toolbarContainer = header.querySelector(".header-toolbar-container");
    if (toolbarContainer) ro.observe(toolbarContainer);
  }

  queueMicrotask(() => checkWrap());
  requestAnimationFrame(() => checkWrap());
}
