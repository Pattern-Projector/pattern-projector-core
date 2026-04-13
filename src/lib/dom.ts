/**
 * Lightweight helper to create DOM elements with attributes
 */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, any> = {},
  children: (Node | string)[] = [],
): HTMLElementTagNameMap[K] {
  const isSvg = ["svg", "path", "g", "rect", "circle", "line"].includes(tag);
  const element = isSvg
    ? (document.createElementNS(
        "http://www.w3.org/2000/svg",
        tag,
      ) as unknown as HTMLElementTagNameMap[K])
    : document.createElement(tag);

  Object.entries(attrs).forEach(([key, value]) => {
    if (key.startsWith("on") && typeof value === "function") {
      // Handle event listeners: onclick -> click
      element.addEventListener(key.toLowerCase().substring(2), value);
    } else if (key === "className" || key === "class") {
      element.className = value;
    } else {
      element.setAttribute(key, value);
    }
  });

  children.forEach((child) => {
    element.append(
      typeof child === "string" ? document.createTextNode(child) : child,
    );
  });
  return element;
}
