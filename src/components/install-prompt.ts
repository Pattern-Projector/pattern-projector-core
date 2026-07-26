import { t } from "@/lib/i18n";
import { el } from "@/lib/dom";

export function showOpenInstructions() {
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
  const isSafari = /^((?!chrome|android).)*safari/i.test(navigator.userAgent);

  const overlay = el(
    "div",
    {
      class: "open-instructions-overlay",
      onclick: (e: Event) => {
        if (e.target === overlay) overlay.remove();
      },
    },
    [
      el("div", { class: "open-instructions-modal" }, [
        el("h2", {}, [t("Core.appInstalled")]),
        el("p", {}, [
          isIOS || isSafari ? t("Core.openIOS") : t("Core.openDesktop"),
        ]),
        el(
          "button",
          {
            class: "btn-primary",
            style: "margin-top: 1rem; width: 100%;",
            onclick: () => overlay.remove(),
          },
          [t("Core.gotIt")],
        ),
      ]),
    ],
  );

  document.body.appendChild(overlay);
}
