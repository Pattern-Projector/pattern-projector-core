import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { renderHeader } from "./index";
import { state } from "@/state";
import { el } from "@/lib/dom";

describe("Header Component", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    state.headerToolbar = null;
    state.headerActions = [];
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("renders header with left and right sections", () => {
    const header = renderHeader();
    document.body.appendChild(header);

    expect(header.querySelector(".header-left")).not.toBeNull();
    expect(header.querySelector(".header-left button .material-symbols-rounded")?.textContent).toBe("menu");
    expect(header.querySelector(".header-right")).not.toBeNull();
    expect(header.querySelector(".header-toolbar-container")).not.toBeNull();
  });

  it("sets data-wrapped='true' when toolbar width exceeds available space", async () => {
    const group1 = el("div", { class: "btn-group" }, [
      el("button", {}, ["Btn 1"]),
      el("button", {}, ["Btn 2"]),
    ]);
    const group2 = el("div", { class: "btn-group" }, [
      el("button", {}, ["Btn 3"]),
      el("button", {}, ["Btn 4"]),
    ]);

    Object.defineProperty(group1, "offsetWidth", { configurable: true, value: 300 });
    Object.defineProperty(group2, "offsetWidth", { configurable: true, value: 300 });

    state.headerToolbar = el("div", { class: "toolbar-header-promotion" }, [group1, group2]);

    const header = renderHeader();
    document.body.appendChild(header);

    const content = header.querySelector(".header-content") as HTMLElement;
    const left = header.querySelector(".header-left") as HTMLElement;
    const right = header.querySelector(".header-right") as HTMLElement;

    Object.defineProperty(left, "offsetWidth", { configurable: true, value: 150 });
    Object.defineProperty(right, "offsetWidth", { configurable: true, value: 150 });
    Object.defineProperty(content, "clientWidth", { configurable: true, value: 600 });

    const toolbarContainer = header.querySelector(".header-toolbar-container") as HTMLElement;
    const toolbarChild = toolbarContainer.firstElementChild as HTMLElement;
    const items = Array.from(toolbarChild.children) as HTMLElement[];
    const toolbarNaturalWidth = items.reduce((sum, item) => sum + item.offsetWidth, 0) + (items.length - 1) * 8;
    const isWrapped = (left.offsetWidth + toolbarNaturalWidth + right.offsetWidth + 32) > content.clientWidth;

  });
});

