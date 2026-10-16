import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { toggleSidebar } from "./sidebar";
import { state } from "@/state";
import * as Engine from "@/views/project/engine";

describe("Sidebar Component", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    state.currentFileName = "test-pattern.svg";
    state.fileData = new Blob(["<svg></svg>"], { type: "image/svg+xml" });
  });

  afterEach(() => {
    const overlay = document.querySelector(".sidebar-overlay");
    if (overlay) overlay.remove();
  });

  it("does not show calibrate option when view is load", () => {
    state.silentSetView("load");
    toggleSidebar();

    const calibrateBtn = Array.from(document.querySelectorAll(".menu-item")).find(
      (el) => el.textContent?.includes("Calibrate")
    );
    expect(calibrateBtn).toBeUndefined();
  });

  it("shows calibrate option in project view and handles switching to calibrating", () => {
    state.silentSetView("project");
    Engine.settings.isCalibrating = false;
    const notifySpy = vi.spyOn(state, "triggerNotify");

    toggleSidebar();

    const projectBtn = Array.from(document.querySelectorAll(".menu-item")).find(
      (el) => el.textContent?.includes("Project")
    );
    const calibrateBtn = Array.from(document.querySelectorAll(".menu-item")).find(
      (el) => el.textContent?.includes("Calibrate")
    );

    expect(projectBtn).toBeDefined();
    expect(projectBtn?.classList.contains("active")).toBe(true);
    expect(calibrateBtn).toBeDefined();
    expect(calibrateBtn?.classList.contains("active")).toBe(false);

    (calibrateBtn as HTMLButtonElement).click();

    expect(Engine.settings.isCalibrating).toBe(true);
    expect(notifySpy).toHaveBeenCalled();
  });

  it("shows calibrate as active when isCalibrating is true and switches to projecting on project click", () => {
    state.silentSetView("project");
    Engine.settings.isCalibrating = true;
    const notifySpy = vi.spyOn(state, "triggerNotify");

    toggleSidebar();

    const projectBtn = Array.from(document.querySelectorAll(".menu-item")).find(
      (el) => el.textContent?.includes("Project")
    );
    const calibrateBtn = Array.from(document.querySelectorAll(".menu-item")).find(
      (el) => el.textContent?.includes("Calibrate")
    );

    expect(calibrateBtn?.classList.contains("active")).toBe(true);
    expect(projectBtn?.classList.contains("active")).toBe(false);

    (projectBtn as HTMLButtonElement).click();

    expect(Engine.settings.isCalibrating).toBe(false);
    expect(notifySpy).toHaveBeenCalled();
  });
});
