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
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as any).standalone === true ||
    (isMobile && (window.matchMedia("(display-mode: fullscreen)").matches || window.matchMedia("(display-mode: minimal-ui)").matches));
    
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
        title: looksInstalled ? t("Core.openInApp") : t("InstallButton.title"),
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

  const themes = ["light", "dark", "green"] as const;
  const currentTheme =
    (document.documentElement.dataset.theme as (typeof themes)[number]) ||
    "light";

  const themeIcons: Record<(typeof themes)[number], string> = {
    light: "light_mode",
    dark: "dark_mode",
    green: "invert_colors",
  };

  const themeTitles: Record<(typeof themes)[number], string> = {
    light: t("Header.themeLight"),
    dark: t("Header.themeDark"),
    green: t("Header.themeGreen"),
  };

  actions.push(
    el(
      "button",
      {
        class: "btn-ghost btn-theme-toggle",
        title: themeTitles[currentTheme],
        onclick: () => {
          const nextTheme =
            themes[(themes.indexOf(currentTheme as any) + 1) % themes.length];
          document.documentElement.dataset.theme = nextTheme;
          localStorage.setItem("theme", nextTheme);
          state.triggerNotify();
        },
      },
      [
        el("span", { class: "material-symbols-rounded" }, [
          themeIcons[currentTheme],
        ]),
      ],
    ),
  );

  const syncRoles: import("@/lib/sync").SyncRole[] = ["standalone", "controller", "projector"];
  const syncIcons: Record<import("@/lib/sync").SyncRole, string> = {
    standalone: "desktop_windows",
    controller: "cast",
    projector: "cast_connected",
  };
  const syncTitles: Record<import("@/lib/sync").SyncRole, string> = {
    standalone: "Sync: Standalone (Off)",
    controller: "Sync: Controller (Sending)",
    projector: "Sync: Projector (Receiving)",
  };

  actions.push(
    el(
      "button",
      {
        class: "btn-ghost btn-sync-toggle",
        title: syncTitles[state.syncRole],
        onclick: () => {
          const nextRole = syncRoles[(syncRoles.indexOf(state.syncRole) + 1) % syncRoles.length];
          state.syncRole = nextRole;
          state.triggerNotify();
        },
      },
      [
        el("span", { class: "material-symbols-rounded" }, [
          syncIcons[state.syncRole],
        ]),
      ],
    ),
  );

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

  const header = el("header", { class: "app-header" }, [
    el("div", { class: "header-content" }, [
      el("div", { class: "header-left" }, [
        renderViewSelector(
          el("div", { class: "logo", id: "logo-home" }, [logoIcon])
        )
      ]),
      el("div", { class: "header-toolbar-container" }, [state.headerToolbar || ""]),
      el("div", { class: "header-right" }, [
        el("div", { class: "header-actions" }, actions)
      ]),
    ]),
  ]);

  return header;
}
