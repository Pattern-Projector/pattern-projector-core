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
    } else {
      element.setAttribute(key, value);
    }
  });

  children.forEach((child) => {
    if (!child) return;
    element.append(
      typeof child === "string" ? document.createTextNode(child) : child,
    );
  });
  return element;
}
