import { el } from "@/lib/dom";
import { LineStyle, StyleListCallbacks } from "./style-list";

// Track the previous popup's cleanup function to prevent listener leaks
let activePopupCleanup: (() => void) | null = null;

export function openSettingsPopup(
  s: LineStyle,
  triggerBtn: HTMLElement,
  callbacks: StyleListCallbacks,
  onStyleChangeInternal: () => void
) {
  // Clean up previous popup's listener before removing DOM
  if (activePopupCleanup) {
    activePopupCleanup();
    activePopupCleanup = null;
  }
  document.querySelectorAll(".style-chip-popup").forEach(p => p.remove());

  const isText = s.type === "text";
  const currentValue = isText 
    ? (s.fontSizeOverride !== undefined ? s.fontSizeOverride : (s.fontSize || 12)) 
    : (s.strokeWidthOverride !== undefined ? s.strokeWidthOverride : (s.width || 2));
  const minVal = isText ? 4 : 0.5;
  const maxVal = isText ? 72 : 15;
  const stepVal = isText ? 1 : 0.5;
  const labelText = isText ? "Font Size" : "Line Thickness";
  const unitText = "px";

  const valueDisplay = el("span", { class: "popup-value-display" }, [`${currentValue}${unitText}`]);
  const slider = el("input", {
    type: "range",
    min: minVal.toString(),
    max: maxVal.toString(),
    step: stepVal.toString(),
    value: currentValue.toString(),
    class: "popup-slider"
  }) as HTMLInputElement;

  const triggerLiveUpdate = () => {
    const val = parseFloat(slider.value);
    if (isText) {
      s.fontSizeOverride = val;
    } else {
      s.strokeWidthOverride = val;
    }
    
    const styleGroupId = s.id.split(":::")[0].replace("#", "");
    callbacks.onLiveUpdateStyle(styleGroupId, isText, val);

    // Update sample icon on the chip
    const sampleDiv = triggerBtn.closest(".element-style-chip")?.querySelector(".line-sample") as HTMLElement;
    if (sampleDiv) {
      if (isText) {
        let displaySize = "0.7rem";
        if (val > 24) displaySize = "1.2rem";
        else if (val > 14) displaySize = "0.9rem";
        const color = s.fill === 'currentColor' ? 'black' : s.fill;
        sampleDiv.innerHTML = `<span style="font-size: ${displaySize}; font-weight: 800; color: ${color};">ABC</span>`;
      } else {
        sampleDiv.innerHTML = `<svg width="30" height="20"><line x1="0" y1="10" x2="30" y2="10" stroke="${s.stroke}" stroke-width="${val}" stroke-dasharray="${s.dash}" /></svg>`;
      }
    }
  };

  const resetBtn = el("button", {
    class: "popup-reset-btn",
    onclick: () => {
      const defaultValue = isText ? (s.fontSize || 12) : (s.width || 2);
      slider.value = defaultValue.toString();
      valueDisplay.textContent = `${defaultValue}${unitText}`;
      if (isText) {
        s.fontSizeOverride = undefined;
      } else {
        s.strokeWidthOverride = undefined;
      }
      triggerLiveUpdate();
      onStyleChangeInternal();
    }
  }, ["Reset"]);

  const popupContent = el("div", { class: "style-chip-popup-content" }, [
    el("div", { class: "popup-header" }, [
      el("span", { class: "popup-label" }, [labelText]),
      valueDisplay
    ]),
    el("div", { class: "popup-slider-container" }, [
      slider,
      resetBtn
    ])
  ]);

  const popup = el("div", { class: "style-chip-popup" }, [popupContent]);
  document.body.appendChild(popup);
  triggerBtn.classList.add("popup-open");

  // Position the popup
  const rect = triggerBtn.getBoundingClientRect();
  popup.style.top = `${rect.bottom + window.scrollY + 8}px`;
  popup.style.left = `${Math.max(10, rect.left + window.scrollX - 80)}px`;

  slider.oninput = () => {
    valueDisplay.textContent = `${slider.value}${unitText}`;
    triggerLiveUpdate();
  };

  slider.onchange = () => {
    onStyleChangeInternal();
  };

  // Close handler
  const closePopup = (e: MouseEvent) => {
    if (!popup.contains(e.target as Node) && !triggerBtn.contains(e.target as Node)) {
      popup.remove();
      triggerBtn.classList.remove("popup-open");
      document.removeEventListener("mousedown", closePopup);
      activePopupCleanup = null;
    }
  };
  activePopupCleanup = () => {
    document.removeEventListener("mousedown", closePopup);
    triggerBtn.classList.remove("popup-open");
  };
  setTimeout(() => document.addEventListener("mousedown", closePopup), 10);
}
