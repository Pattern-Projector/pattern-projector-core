/**
 * Lightweight helper to create DOM elements with attributes
 */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs?: Partial<HTMLElementTagNameMap[K]> | Record<string, any>,
  children?: (Node | string | null | undefined | false)[],
): HTMLElementTagNameMap[K];
export function el<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs?: Partial<SVGElementTagNameMap[K]> | Record<string, any>,
  children?: (Node | string | null | undefined | false)[],
): SVGElementTagNameMap[K];
export function el(
  tag: string,
  attrs: Record<string, any> = {},
  children: (Node | string | null | undefined | false)[] = [],
): any {
  const isSvg = ["svg", "path", "g", "rect", "circle", "line"].includes(tag);
  // SVGs require a different namespace to render correctly in the browser
  const element = isSvg
    ? document.createElementNS(
        "http://www.w3.org/2000/svg",
        tag,
      )
    : document.createElement(tag);

  Object.entries(attrs).forEach(([key, value]) => {
    if (key.startsWith("on") && typeof value === "function") {
      // Efficiently map "onclick" to addEventListener("click", ...)
      element.addEventListener(key.toLowerCase().substring(2), value);
    } else if (key === "className" || key === "class") {
      element.setAttribute("class", value);
    } else if (
      key === "value" ||
      key === "selected" ||
      key === "checked" ||
      key === "disabled" ||
      key === "innerHTML"
    ) {
      // Set as property instead of attribute for form states and innerHTML
      (element as any)[key] = value;
      if (key === "value") {
        element.setAttribute(key, value);
      }
    } else if (key === "title") {
      element.setAttribute("title", value);
      element.setAttribute("data-tooltip", value);
    } else {
      element.setAttribute(key, value);
    }
  });

  let hasTextNode = false;
  children.forEach((child) => {
    if (!child) return;
    if (typeof child === "string") {
      if (child.trim().length > 0) {
        hasTextNode = true;
      }
      element.append(document.createTextNode(child));
    } else {
      element.append(child);
    }
  });

  if (tag === "button" && !hasTextNode && (attrs.title || attrs["data-tooltip"])) {
    element.setAttribute("data-icon-only", "true");
  }

  return element;
}

/**
 * Enables pointer drag-to-reposition for floating elements within viewport boundaries.
 */
export function makeDraggable(
  element: HTMLElement,
  handle: HTMLElement,
  options?: {
    onDragStart?: () => void;
    onDragEnd?: () => void;
    draggingClass?: string;
  }
): () => void {
  let isDragging = false;
  let dragStartPointer = { x: 0, y: 0 };
  let dragStartOffset = { left: 0, top: 0 };
  const draggingClass = options?.draggingClass || "is-dragging";

  const onPointerDown = (e: PointerEvent) => {
    isDragging = true;
    dragStartPointer = { x: e.clientX, y: e.clientY };
    const rect = element.getBoundingClientRect();
    dragStartOffset = { left: rect.left, top: rect.top };

    element.style.right = "auto";
    element.style.bottom = "auto";
    element.style.transform = "none";
    element.style.left = `${dragStartOffset.left}px`;
    element.style.top = `${dragStartOffset.top}px`;

    try {
      handle.setPointerCapture(e.pointerId);
    } catch {}
    element.classList.add(draggingClass);
    options?.onDragStart?.();
    e.preventDefault();
    e.stopPropagation();
  };

  const onPointerMove = (e: PointerEvent) => {
    if (!isDragging) return;
    const dx = e.clientX - dragStartPointer.x;
    const dy = e.clientY - dragStartPointer.y;
    let newLeft = dragStartOffset.left + dx;
    let newTop = dragStartOffset.top + dy;

    const elW = element.offsetWidth || 150;
    const elH = element.offsetHeight || 150;
    newLeft = Math.max(0, Math.min(window.innerWidth - elW, newLeft));
    newTop = Math.max(0, Math.min(window.innerHeight - elH, newTop));

    element.style.left = `${newLeft}px`;
    element.style.top = `${newTop}px`;
  };

  const onPointerUp = (e: PointerEvent) => {
    if (isDragging) {
      isDragging = false;
      element.classList.remove(draggingClass);
      try {
        if (handle.hasPointerCapture(e.pointerId)) {
          handle.releasePointerCapture(e.pointerId);
        }
      } catch {}
      options?.onDragEnd?.();
    }
  };

  handle.addEventListener("pointerdown", onPointerDown);
  handle.addEventListener("pointermove", onPointerMove);
  handle.addEventListener("pointerup", onPointerUp);
  handle.addEventListener("pointercancel", onPointerUp);
  handle.addEventListener("lostpointercapture", onPointerUp);

  return () => {
    handle.removeEventListener("pointerdown", onPointerDown);
    handle.removeEventListener("pointermove", onPointerMove);
    handle.removeEventListener("pointerup", onPointerUp);
    handle.removeEventListener("pointercancel", onPointerUp);
    handle.removeEventListener("lostpointercapture", onPointerUp);
  };
}
