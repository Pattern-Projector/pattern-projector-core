import { t } from "@/lib/i18n";
import { el } from "@/lib/dom";
import { createModal } from "@/components/modal";

export function showOpenInstructions(reason: "open" | "install" | "unsupported" = "open") {
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
  const isSafari = /^((?!chrome|android).)*safari/i.test(navigator.userAgent);

  const title = reason === "open" ? t("Core.appInstalled") : t("Core.installInstructions");
  
  let message = "";
  if (reason === "unsupported") {
    message = t("Core.installUnsupported");
  } else if (reason === "install") {
    message = t("Core.installManual");
  } else {
    message = isIOS || isSafari ? t("Core.openIOS") : t("Core.openDesktop");
  }

  const { close } = createModal({
    title: title || "",
    body: message || "",
    actions: [
      el(
        "button",
        {
          class: "btn-primary",
          onclick: () => close(),
        },
        [t("Core.gotIt")]
      ),
    ]
  });
}
