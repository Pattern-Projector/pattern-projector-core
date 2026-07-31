import { el } from "@/lib/dom";

export function renderWarningBanner(message: string, show: boolean, onEditScale: () => void) {
  const bannerStyle = `
    position: absolute;
    top: 0; left: 0; right: 0; bottom: 0;
    pointer-events: none;
    z-index: 100;
    overflow: hidden;
    display: ${show ? 'block' : 'none'};
  `;

  const edgeStyle = `
    position: absolute;
    background-color: var(--primary-contrast);
    color: var(--bg-header);
    font-weight: bold;
    font-size: 1.2rem;
    display: flex;
    align-items: center;
    justify-content: space-around;
    white-space: nowrap;
    overflow: hidden;
  `;

  // Use a long string to ensure it wraps/repeats
  const repeatText = Array(20).fill(message).join(" • ");

  return el("div", { class: "warning-banner-container", style: bannerStyle }, [
    // Top
    el("div", { class: "warning-text", style: `${edgeStyle} padding: 0 8px; box-sizing: border-box; top: 64px; left: 32px; right: 32px; height: 32px;` }, [repeatText]),
    // Bottom
    el("div", { class: "warning-text", style: `${edgeStyle} padding: 0 8px; box-sizing: border-box; bottom: 0; left: 32px; right: 32px; height: 32px;` }, [repeatText]),
    // Left
    el("div", { class: "warning-text", style: `${edgeStyle} padding: 8px 0; box-sizing: border-box; top: 64px; bottom: 0; left: 0; width: 32px; writing-mode: vertical-rl; transform: rotate(180deg);` }, [repeatText]),
    // Right
    el("div", { class: "warning-text", style: `${edgeStyle} padding: 8px 0; box-sizing: border-box; top: 64px; bottom: 0; right: 0; width: 32px; writing-mode: vertical-rl;` }, [repeatText]),
  ]);
}
