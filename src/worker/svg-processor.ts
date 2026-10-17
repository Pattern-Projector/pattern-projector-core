/**
 * Converts class-based styles from MuPDF into inline attributes.
 * This is necessary because MuPDF uses generic class names (like .s0)
 * which collide when multiple SVGs are stitched into the same preview.
 */
export function inlineStyles(svg: string): string {
  const styleMatch = svg.match(/<style[^>]*>([\s\S]*?)<\/style>/);
  if (!styleMatch) return svg;

  const styleMap = new Map<string, string>();
  const css = styleMatch[1];
  const ruleRegex = /\.([a-z0-9_-]+)\s*\{([^}]+)\}/gi;
  let match;
  while ((match = ruleRegex.exec(css)) !== null) {
    styleMap.set(match[1], match[2].trim());
  }

  return svg.replace(/class="([^"]+)"/g, (fullMatch, className) => {
    const classes = className.split(/\s+/);
    const inlined = classes.map((cls: string) => {
      const styles = styleMap.get(cls);
      if (!styles) return "";
      return styles.split(";").map(s => {
        const parts = s.split(":");
        if (parts.length < 2) return "";
        const key = parts[0].trim();
        const val = parts.slice(1).join(":").trim();
        return `${key}="${val}"`;
      }).join(" ");
    }).filter(Boolean).join(" ");

    return inlined ? inlined : fullMatch;
  });
}

/**
 * Standardizes strings used in style keys to prevent mismatches from varied PDF outputs.
 * (e.g., standardizing #000 to #000000 or 1.0 to 1).
 */
export function normalizeKeyPart(type: "color" | "float" | "dash", val: string | undefined): string {
  if (!val) return type === "color" ? "none" : type === "float" ? "1" : "none";
  const trimmed = val.trim().toLowerCase();
  if (type === "color") {
    // Convert RGB to Hex for consistent grouping
    if (trimmed.startsWith("rgb")) {
      const m = trimmed.match(/\d+/g);
      if (m && m.length >= 3) {
        const r = parseInt(m[0]).toString(16).padStart(2, "0");
        const g = parseInt(m[1]).toString(16).padStart(2, "0");
        const b = parseInt(m[2]).toString(16).padStart(2, "0");
        return `${r}${g}${b}`;
      }
    }
    if (trimmed.startsWith("#") && trimmed.length === 4) {
      return trimmed[1] + trimmed[1] + trimmed[2] + trimmed[2] + trimmed[3] + trimmed[3];
    }
    if (trimmed.startsWith("#")) {
      return trimmed.slice(1);
    }
    return trimmed;
  }
  if (type === "float") {
    const n = parseFloat(trimmed);
    return isNaN(n) ? "0" : (Math.round(n * 10) / 10).toString();
  }
  if (type === "dash") {
    // Standardize dash array separators
    const parts = trimmed
      .replace(/,/g, " ")
      .split(/\s+/)
      .filter(Boolean)
      .map(parseFloat)
      .filter((v) => !isNaN(v) && v > 0);

    if (parts.length === 0) return "none";

    const minVal = Math.min(...parts);
    const ratioKey = parts
      .map((v) => (Math.round((v / minVal) * 2) / 2).toString())
      .join(" ");

    const sumVal = parts.reduce((a, b) => a + b, 0);
    // Group scales in buckets of 3 units of total pattern length to keep sizes separate (e.g. 3 3 vs 6 6)
    const bucketedSum = Math.round(sumVal / 3) * 3;

    return `ratio_${ratioKey}_sum_${bucketedSum}`;
  }
  return trimmed;
}

/**
 * Renames all IDs and their references within an SVG string to prevent collisions.
 * MuPDF generates identical IDs (font_0, mask0) for every page; if they aren't
 * uniquely prefixed, subsequent pages in the stitched view will reference
 * definitions from the first page.
 */
export function makeIdsUnique(svg: string, pageIndex: number): string {
  const prefix = `p${pageIndex}_`;

  // Replace id="..." but NOT data-style-group-id="..."
  // We look for 'id="' preceded by a space or start of tag, ensuring it's the primary 'id' attribute.
  let result = svg.replace(/([\s<])id="([^"]+)"/g, `$1id="${prefix}$2"`);

  // Replace internal references in href, xlink:href
  result = result.replace(/\b(href|xlink:href)="#([^"]+)"/g, (_, attr, id) => `${attr}="#${prefix}${id}"`);

  // Replace internal references in style attributes or other url(#...) usages
  result = result.replace(/url\(#([^)]+)\)/g, (_, id) => `url(#${prefix}${id})`);
  return result;
}

/** Extracts unique line and text styles using a more efficient single-pass attribute extractor.
 * Returns style groups with their variant selectors as a Set.
 */
export function extractElementStyles(svg: string): any[] {
  const styleGroups = new Map<string, any>();
  const elementRegex = /<(path|text|image|use)\s+([^>]*?)>/g;
  let match;

  while ((match = elementRegex.exec(svg)) !== null) {
    const [, type, attrs] = match;

    if (type === "path") {
      const stroke = attrs.match(/stroke="([^"]+)"/)?.[1];
      const fill = attrs.match(/fill="([^"]+)"/)?.[1];
      if ((!stroke || stroke === "none") && (!fill || fill === "none")) continue;

      if (stroke && stroke !== "none") {
        const width = attrs.match(/stroke-width="([^"]+)"/)?.[1] || "1";
        const dash = attrs.match(/stroke-dasharray="([^"]+)"/)?.[1] || "none";
        const opacity = attrs.match(/opacity="([^"]+)"/)?.[1] || "1";
        const strokeOpacity = attrs.match(/stroke-opacity="([^"]+)"/)?.[1] || "1";

        // Use __ as a separator to avoid CSS namespace/pipe issues in selectors
        const key = `path__${normalizeKeyPart("color", stroke)}__${normalizeKeyPart(
          "float",
          width
        )}__${normalizeKeyPart("dash", dash)}__${normalizeKeyPart(
          "float",
          opacity
        )}__${normalizeKeyPart("float", strokeOpacity)}`;

        if (!styleGroups.has(key)) {
          styleGroups.set(key, {
            id: key,
            type: "path",
            stroke,
            width: width,
            dash,
            opacity,
            strokeOpacity,
            visible: true,
            variants: new Set<string>(),
          });
        }

        // Store exact raw selector for precise CSS targeting
        let selector = `path[stroke="${stroke}"][stroke-width="${width}"]`;
        selector +=
          dash === "none"
            ? ":not([stroke-dasharray])"
            : `[stroke-dasharray="${dash}"]`;
        if (opacity !== "1") selector += `[opacity="${opacity}"]`;
        if (strokeOpacity !== "1")
          selector += `[stroke-opacity="${strokeOpacity}"]`;
        styleGroups.get(key).variants.add(selector);
      } else if (fill && fill !== "none") {
        const opacity = attrs.match(/opacity="([^"]+)"/)?.[1] || "1";
        const fillOpacity = attrs.match(/fill-opacity="([^"]+)"/)?.[1] || "1";

        const key = `fill__${normalizeKeyPart("color", fill)}__${normalizeKeyPart(
          "float",
          opacity
        )}__${normalizeKeyPart("float", fillOpacity)}`;

        if (!styleGroups.has(key)) {
          styleGroups.set(key, {
            id: key,
            type: "path",
            fill,
            opacity,
            fillOpacity,
            visible: true,
            variants: new Set<string>(),
          });
        }

        let selector = `path[fill="${fill}"]`;
        if (opacity !== "1") selector += `[opacity="${opacity}"]`;
        if (fillOpacity !== "1") selector += `[fill-opacity="${fillOpacity}"]`;
        styleGroups.get(key).variants.add(selector);
      }
    } else if (type === "text") {
      const fill = attrs.match(/fill="([^"]+)"/)?.[1];
      const fontFamily = attrs.match(/font-family="([^"]+)"/)?.[1] || "sans-serif";
      const rawSize = attrs.match(/font-size="([^"]+)"/)?.[1] || "12";
      const opacity = attrs.match(/opacity="([^"]+)"/)?.[1] || "1";
      const cleanFont = fontFamily.includes("+") ? fontFamily.split("+")[1] : fontFamily;
      const fontSize = Math.round(parseFloat(rawSize) * 10) / 10;

      const key = `text__${normalizeKeyPart(
        "color",
        fill || "currentColor"
      )}__${cleanFont}__${normalizeKeyPart("float", rawSize)}__${normalizeKeyPart(
        "float",
        opacity
      )}`;

      if (!styleGroups.has(key)) {
        styleGroups.set(key, {
          id: key,
          type: "text",
          fill: fill || "currentColor",
          fontFamily: cleanFont,
          fontSize,
          opacity,
          visible: true,
          variants: new Set<string>(),
        });
      }

      let selector = "text";
      selector += fill ? `[fill="${fill}"]` : ":not([fill])";
      selector += `[font-family="${fontFamily}"][font-size="${rawSize}"]`;
      if (opacity !== "1") selector += `[opacity="${opacity}"]`;
      styleGroups.get(key).variants.add(selector);
    } else if (type === "image" || type === "use") {
      const key = "images";
      if (!styleGroups.has(key)) {
        styleGroups.set(key, {
          id: key,
          type: "image",
          visible: true,
          variants: new Set(["image", "use"]),
        });
      } else {
        styleGroups.get(key).variants.add(type);
      }
    }
  }
  return Array.from(styleGroups.values()).map((group) => {
    return {
      ...group,
      variants: Array.from(group.variants).sort(),
    };
  });
}

/** Injects data-style-group-id and data-element-id attributes into SVG elements for interactive highlighting and deletion. */
export function injectStyleIds(svg: string, pageIndex: number = 0): string {
  let elementIndex = 0;
  return svg.replace(/<(path|text|image|use)\s+([^>]*?)>/g, (match, type, attrs) => {
    let key = "";
    if (type === "path") {
      const stroke = attrs.match(/stroke="([^"]+)"/)?.[1];
      const fill = attrs.match(/fill="([^"]+)"/)?.[1];
      if ((!stroke || stroke === "none") && (!fill || fill === "none")) return match;

      if (stroke && stroke !== "none") {
        const width = attrs.match(/stroke-width="([^"]+)"/)?.[1] || "1";
        const dash = attrs.match(/stroke-dasharray="([^"]+)"/)?.[1] || "none";
        const opacity = attrs.match(/opacity="([^"]+)"/)?.[1] || "1";
        const strokeOpacity = attrs.match(/stroke-opacity="([^"]+)"/)?.[1] || "1";
        key = `path__${normalizeKeyPart("color", stroke)}__${normalizeKeyPart(
          "float",
          width
        )}__${normalizeKeyPart("dash", dash)}__${normalizeKeyPart(
          "float",
          opacity
        )}__${normalizeKeyPart("float", strokeOpacity)}`;
      } else if (fill && fill !== "none") {
        const opacity = attrs.match(/opacity="([^"]+)"/)?.[1] || "1";
        const fillOpacity = attrs.match(/fill-opacity="([^"]+)"/)?.[1] || "1";
        key = `fill__${normalizeKeyPart("color", fill)}__${normalizeKeyPart(
          "float",
          opacity
        )}__${normalizeKeyPart("float", fillOpacity)}`;
      }
    } else if (type === "text") {
      const fill = attrs.match(/fill="([^"]+)"/)?.[1];
      const fontFamily = attrs.match(/font-family="([^"]+)"/)?.[1] || "sans-serif";
      const cleanFont = fontFamily.includes("+") ? fontFamily.split("+")[1] : fontFamily;
      const rawSize = attrs.match(/font-size="([^"]+)"/)?.[1] || "12";
      const opacity = attrs.match(/opacity="([^"]+)"/)?.[1] || "1";
      key = `text__${normalizeKeyPart(
        "color",
        fill || "currentColor"
      )}__${cleanFont}__${normalizeKeyPart("float", rawSize)}__${normalizeKeyPart(
        "float",
        opacity
      )}`;
    } else if (type === "image" || type === "use") {
      key = "images";
    }

    if (key || attrs.includes("data-style-group-id=")) {
      const elementId = `p${pageIndex}_e${elementIndex++}`;
      const styleAttr = attrs.includes("data-style-group-id=") ? "" : ` data-style-group-id="${key}"`;
      const elementAttr = attrs.includes("data-element-id=") ? "" : ` data-element-id="${elementId}"`;
      if (!styleAttr && !elementAttr) return match;
      return `<${type}${styleAttr}${elementAttr} ${attrs}>`;
    }
    return match;
  });
}

/** Filters SVG content by hiding specific individual elements via CSS */
export function filterSvgByElements(svg: string, deletedElementIds: string[]): string {
  if (!deletedElementIds?.length) return svg;

  const uniqueElementIds = Array.from(new Set(deletedElementIds.filter(Boolean)));
  if (uniqueElementIds.length === 0) return svg;

  const css = uniqueElementIds
    .map((eid) => `path[data-element-id="${eid}"], text[data-element-id="${eid}"], image[data-element-id="${eid}"], use[data-element-id="${eid}"] { display: none !important; }`)
    .join("\n");

  if (svg.includes("<style>")) {
    return svg.replace("<style>", `<style>\n${css}\n`);
  } else {
    return ensureSvgNamespaces(svg, css);
  }
}

/** Filters SVG content by hiding specific line styles via CSS */
export function filterSvgByStyles(svg: string, disabledStyleIds: string[]): string {
  if (!disabledStyleIds?.length) return svg;

  // Deduplicate and filter group IDs
  const uniqueGroupIds = Array.from(new Set(
    disabledStyleIds
      .filter(id => id)
      .map((id) => (id.includes(":::") ? id.split(":::")[0] : id).replace("#", ""))
  ));

  let filteredSvg = svg;

  // Physically remove large tags like <image> to save memory and prevent parsing crashes
  if (uniqueGroupIds.includes("images")) {
    filteredSvg = filteredSvg.replace(/<image[\s\S]*?<\/image>/gi, "");
    filteredSvg = filteredSvg.replace(/<image[^>]*?\/>/gi, "");
    filteredSvg = filteredSvg.replace(/<use[\s\S]*?<\/use>/gi, "");
    filteredSvg = filteredSvg.replace(/<use[^>]*?\/>/gi, "");
  }

  const css = uniqueGroupIds
    .map((gid) => `path[data-style-group-id="${gid}"], text[data-style-group-id="${gid}"], image[data-style-group-id="${gid}"], use[data-style-group-id="${gid}"] { display: none !important; }`)
    .join("\n");

  return ensureSvgNamespaces(filteredSvg, css);
}

function ensureSvgNamespaces(svg: string, injectedCss?: string): string {
  return svg.replace(/<svg([^>]*)>/, (match, attrs) => {
    const xmlns = attrs.includes("xmlns=") ? "" : ' xmlns="http://www.w3.org/2000/svg"';
    const xlink = attrs.includes("xmlns:xlink=") ? "" : ' xmlns:xlink="http://www.w3.org/1999/xlink"';
    return `<svg${xmlns}${xlink}${attrs}>${injectedCss ? `<style>${injectedCss}</style>` : ""}`;
  });
}

/** Injects custom CSS overrides (fontSize, strokeWidth) for active style groups */
export function applyStyleOverridesToSvg(svg: string, overrides: Record<string, { fontSize?: number, strokeWidth?: number }>): string {
  if (!overrides || Object.keys(overrides).length === 0) return svg;

  const css = Object.entries(overrides)
    .map(([gid, values]) => {
      let rules = "";
      if (values.fontSize !== undefined) {
        rules += `text[data-style-group-id="${gid}"], tspan[data-style-group-id="${gid}"] { font-size: ${values.fontSize}px !important; }\n`;
      }
      if (values.strokeWidth !== undefined) {
        rules += `path[data-style-group-id="${gid}"], line[data-style-group-id="${gid}"], rect[data-style-group-id="${gid}"], circle[data-style-group-id="${gid}"], polygon[data-style-group-id="${gid}"], polyline[data-style-group-id="${gid}"] { stroke-width: ${values.strokeWidth}px !important; }\n`;
      }
      return rules;
    })
    .filter(Boolean)
    .join("\n");

  if (!css) return svg;

  if (svg.includes("<style>")) {
    return svg.replace("<style>", `<style>\n${css}`);
  } else {
    return ensureSvgNamespaces(svg, css);
  }
}

/** Standardizes SVG content for consumption by the UI. */
export function processSvgContent(svg: string, pageIndex: number): string {
  let result = svg;

  // Ensure xmlns attribute is present for proper SVG rendering in HTML context
  if (!result.includes('xmlns="http://www.w3.org/2000/svg"')) {
    result = result.replace(/<svg/, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  // Ensure xlink namespace is present if needed (e.g., for use elements)
  if (!result.includes('xmlns:xlink="http://www.w3.org/1999/xlink"')) {
    result = result.replace(/<svg/, '<svg xmlns:xlink="http://www.w3.org/1999/xlink"');
  }

  // Handle non-zero min-x/min-y in viewBox which causes clipping in stitched views
  const vbMatch = result.match(/viewBox\s*=\s*"\s*([\d\.-]+)[\s,]+([\d\.-]+)[\s,]+([\d\.-]+)[\s,]+([\d\.-]+)\s*"/i);
  if (vbMatch) {
    const minX = parseFloat(vbMatch[1]), minY = parseFloat(vbMatch[2]);
    if (minX !== 0 || minY !== 0) {
      // Wrap content to negate the viewBox offset so stripping <svg> tag in engine doesn't lose origin
      result = result.replace(/(<svg[^>]*>)([\s\S]*)(<\/svg>)/i, (_, start, content, end) => {
        return `${start}<g transform="translate(${-minX}, ${-minY})">${content}</g>${end}`;
      });
      result = result.replace(vbMatch[0], `viewBox="0 0 ${vbMatch[3]} ${vbMatch[4]}"`);
    }
  }

  result = inlineStyles(result);
  result = injectStyleIds(result, pageIndex);
  result = makeIdsUnique(result, pageIndex);
  return result;
}
