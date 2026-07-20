/// <reference lib="webworker" />

import { getLayers, renderWithLayers } from "@/lib/pdf-utils";
import { stitchSVGs } from "@/lib/svg-stitching";
import { getPageNumbers } from "@/lib/pagination";

/**
 * Converts class-based styles from MuPDF into inline attributes.
 * This is necessary because MuPDF uses generic class names (like .s0)
 * which collide when multiple SVGs are stitched into the same preview.
 */
function inlineStyles(svg: string): string {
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
function normalizeKeyPart(type: "color" | "float" | "dash", val: string): string {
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
function makeIdsUnique(svg: string, pageIndex: number): string {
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

/**
 * Detects the document format from the buffer signature.
 * Returns format strings recognizable by MuPDF's openDocument.
 */
function getMuPDFFormat(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer.slice(0, 12));
  const signature = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  if (signature.startsWith("25504446")) return "pdf";
  if (signature.startsWith("89504e47")) return "png";
  if (signature.startsWith("ffd8ff")) return "jpeg";
  if (signature.startsWith("47494638")) return "gif";
  if (signature.startsWith("52494646") && signature.endsWith("57454250"))
    return "webp";

  // Stricter SVG check: must find <svg tag early, and NOT be a PDF
  const text = new TextDecoder().decode(new Uint8Array(buffer.slice(0, 2048)));
  const isPDF = text.includes("%PDF-");
  if (!isPDF && /<svg/i.test(text)) return "svg";

  return "pdf";
}

/** Extracts unique line and text styles using a more efficient single-pass attribute extractor.
 * Returns style groups with their variant selectors as a Set.
 */
function extractElementStyles(svg: string): any[] {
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
          visible: false,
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

/** Injects data-style-group-id attributes into SVG elements for interactive highlighting. */
function injectStyleIds(svg: string): string {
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

    if (key && !attrs.includes("data-style-group-id=")) {
      return `<${type} data-style-group-id="${key}" ${attrs}>`;
    }
    return match;
  });
}

/** Filters SVG content by hiding specific line styles via CSS */
function filterSvgByStyles(svg: string, disabledStyleIds: string[]): string {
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

  return filteredSvg.replace(/<svg([^>]*)>/, (match, attrs) => {
    const xmlns = attrs.includes("xmlns=") ? "" : ' xmlns="http://www.w3.org/2000/svg"';
    const xlink = attrs.includes("xmlns:xlink=") ? "" : ' xmlns:xlink="http://www.w3.org/1999/xlink"';
    return `<svg${xmlns}${xlink}${attrs}><style>${css}</style>`;
  });
}

/** Injects custom CSS overrides (fontSize, strokeWidth) for active style groups */
function applyStyleOverridesToSvg(svg: string, overrides: Record<string, { fontSize?: number, strokeWidth?: number }>): string {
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
    return svg.replace(/<svg([^>]*)>/, (match, attrs) => {
      const xmlns = attrs.includes("xmlns=") ? "" : ' xmlns="http://www.w3.org/2000/svg"';
      const xlink = attrs.includes("xmlns:xlink=") ? "" : ' xmlns:xlink="http://www.w3.org/1999/xlink"';
      return `<svg${xmlns}${xlink}${attrs}><style>${css}</style>`;
    });
  }
}

function normalizeFormat(mime: string): string | undefined {
  if (!mime) return undefined;
  if (mime.includes("pdf")) return "pdf";
  if (mime.includes("svg")) return "svg";
  if (mime.includes("png")) return "png";
  if (mime.includes("jpeg") || mime.includes("jpg")) return "jpeg";
  if (mime.includes("gif")) return "gif";
  if (mime.includes("webp")) return "webp";
  return mime;
}

/** Standardizes SVG content for consumption by the UI. */
function processSvgContent(svg: string, pageIndex: number): string {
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
  result = injectStyleIds(result);
  result = makeIdsUnique(result, pageIndex);
  return result;
}

const ctx: Worker = self as any;
let mupdf: any = null;

self.onmessage = async (event) => {
  const { type, pdfBuffer: buffer, mimeType: providedMimeType, svgString } = event.data;
  const srcFormat = normalizeFormat(providedMimeType) || getMuPDFFormat(buffer);

  try {
    // Handle SVG files directly without MuPDF for basic rendering
    if (srcFormat === "svg") {
      const text = svgString || new TextDecoder().decode(buffer);
      let width = 600, height = 800; // Default dimensions

      // Extract dimensions from SVG string
      const vbMatch = text.match(/viewBox\s*=\s*"\s*([\d\.-]+)[\s,]+([\d\.-]+)[\s,]+([\d\.-]+)[\s,]+([\d\.-]+)\s*"/i);
      const wMatch = text.match(/width\s*=\s*"\s*([\d\.-]+)(?:px|pt|cm|in|mm)?\s*"/i);
      const hMatch = text.match(/height\s*=\s*"\s*([\d\.-]+)(?:px|pt|cm|in|mm)?\s*"/i);

      if (vbMatch) {
        width = parseFloat(vbMatch[3]);
        height = parseFloat(vbMatch[4]);
      } else if (wMatch && hMatch) {
        width = parseFloat(wMatch[1]);
        height = parseFloat(hMatch[1]);
      }

      // Determine page index for ID namespacing
      const pageIdxStr = event.data.pageRange?.split("-")[0];
      const pageIdx = pageIdxStr ? (parseInt(pageIdxStr) - 1) : 0;
      // Process SVG to inline styles and inject style group IDs for toggling/highlighting
      const processedSvg = processSvgContent(text, Math.max(0, pageIdx));

      switch (type) {
        case "GET_SVG_METADATA":
        case "GET_METADATA": // Treat generic GET_METADATA for SVG as GET_SVG_METADATA
          console.log("[Worker] SVG Bypass: Handling type GET_SVG_METADATA for SVG");
          let metaSvg = processedSvg;
          if (event.data.disabledStyleIds?.length) {
            metaSvg = filterSvgByStyles(metaSvg, event.data.disabledStyleIds);
          }
          metaSvg = applyStyleOverridesToSvg(metaSvg, event.data.styleOverrides);
          ctx.postMessage({
            type: "METADATA",
            pageCount: 1,
            dimensions: { width, height },
            svgs: [metaSvg],
          });
          // Also send a RESULT for immediate display in Prep view
          ctx.postMessage({ type: "RESULT", svgs: [metaSvg], renderIndividual: true, mimeType: "image/svg+xml" });
          break;

        case "GET_LAYERS":
          console.log("[Worker] SVG Bypass: Handling type GET_LAYERS for SVG");
          // SVGs don't have standardized layers like PDFs, so we provide a default layer
          ctx.postMessage({ type: "LAYERS", layers: [{ id: 0, name: "Default Layer", visible: true }] });
          break;

        case "GET_STYLES":
          console.log("[Worker] SVG Bypass: Handling type GET_STYLES for SVG");
          const styles = extractElementStyles(processedSvg);
          ctx.postMessage({ type: "STYLES", styles });
          break;

        case "GET_THUMBNAIL":
          console.log("[Worker] SVG Bypass: Handling type GET_THUMBNAIL for SVG");
          ctx.postMessage({ type: "THUMBNAIL", svg: processedSvg });
          break;

        case "RENDER":
          console.log("[Worker] SVG Bypass: Handling type RENDER for SVG");
          let renderSvg = processedSvg;
          if (event.data.disabledStyleIds?.length) {
            renderSvg = filterSvgByStyles(renderSvg, event.data.disabledStyleIds);
          }
          renderSvg = applyStyleOverridesToSvg(renderSvg, event.data.styleOverrides);
          ctx.postMessage({ type: "RESULT", svgs: [renderSvg], renderIndividual: true, mimeType: "image/svg+xml" });
          break;

        case "EXPORT":
          console.log("[Worker] SVG Bypass: Handling type EXPORT for SVG");
          const { format: exportFormat, disabledStyleIds: dsIds } = event.data;
          let exportSvg = processedSvg;
          if (dsIds?.length) {
            exportSvg = filterSvgByStyles(exportSvg, dsIds);
          }
          exportSvg = applyStyleOverridesToSvg(exportSvg, event.data.styleOverrides);

          if (exportFormat === "pdf") {
            ctx.postMessage({ 
              type: "EXPORT_RESULT", 
              svg: exportSvg, 
              format: "pdf", 
              isSvgIntermediate: true, 
              fileName: event.data.fileName,
              dimensions: { width, height } 
            });
          } else {
            const data = new TextEncoder().encode(exportSvg);
            ctx.postMessage({ type: "EXPORT_RESULT", data, format: "svg", fileName: event.data.fileName }, [data.buffer]);
          }
          break;
      }
      return; // Exit early for SVG
    }

    // Only load MuPDF if we are not handling an SVG directly
    if (!mupdf) {
      mupdf = await import("mupdf");
    }

    switch (type) {
      case "GET_THUMBNAIL": {
        const doc = mupdf.Document.openDocument(buffer, srcFormat);
        try {
          const page = doc.loadPage(0);
          try {
            const bounds = page.getBounds();
            const pageWidth = bounds[2] - bounds[0];
            const pageHeight = bounds[3] - bounds[1];
            const buf = new mupdf.Buffer();
            try {
              const writer = new mupdf.DocumentWriter(buf, "svg", "");
              try {
                const device = writer.beginPage([0, 0, pageWidth, pageHeight]);
                try {
                  page.run(device, [1, 0, 0, 1, -bounds[0], -bounds[1]]);
                } finally {
                  writer.endPage();
                  if (device) (device as any).destroy();
                }
                writer.close();
              } finally {
                (writer as any).destroy();
              }
                let svg = buf.asString();
                svg = processSvgContent(svg, 0); // Process for PDF-generated SVG
                ctx.postMessage({ type: "THUMBNAIL", svg });
            } finally {
              buf.destroy();
            }
          } finally {
            page.destroy();
          }
        } finally {
          doc.destroy();
        }
        break;
      }

      case "GET_METADATA": {
        const doc = mupdf.Document.openDocument(buffer, srcFormat);
        try {
          const pageCount = doc.countPages();
          const dimensions = { width: 0, height: 0 };

          if (pageCount > 0) {
            for (let i = 0; i < Math.min(pageCount, 100); i++) {
              const page = doc.loadPage(i);
              try {
                const b = page.getBounds();
                dimensions.width = Math.max(dimensions.width, Math.abs(b[2] - b[0]));
                dimensions.height = Math.max(dimensions.height, Math.abs(b[3] - b[1]));
              } finally {
                page.destroy();
              }
            }
          }

        if (dimensions.width === 0) { dimensions.width = 595; dimensions.height = 842; }
          ctx.postMessage({ type: "METADATA", pageCount, dimensions });
        } finally {
          doc.destroy();
        }
        break;
      }

      case "GET_LAYERS": {
        const doc = mupdf.Document.openDocument(buffer, srcFormat);
        try {
          const layers = getLayers(doc);
          ctx.postMessage({ type: "LAYERS", layers });
        } finally {
          doc.destroy();
        }
        break;
      }

      case "GET_DIMENSIONS": {
        const { pageIndex } = event.data;
        const doc = mupdf.Document.openDocument(buffer, srcFormat);
        try {
          const page = doc.loadPage(pageIndex);
          try {
            const b = page.getBounds();
            ctx.postMessage({
              type: "DIMENSIONS",
              width: Math.abs(b[2] - b[0]),
              height: Math.abs(b[3] - b[1]),
            });
          } finally {
            page.destroy();
          }
        } finally {
          doc.destroy();
        }
        break;
      }

      case "GET_STYLES":
        {
          const { pageIndices } = event.data;
          const stylesMap = new Map<string, any>();
          for (const idx of pageIndices) {
            if (idx === -1) continue;
            const doc = mupdf.Document.openDocument(buffer, srcFormat);
            try {
              const page = doc.loadPage(idx);
              try {
                const bounds = page.getBounds();
                const w = Math.abs(bounds[2] - bounds[0]);
                const h = Math.abs(bounds[3] - bounds[1]);
                const buf = new mupdf.Buffer();
                let writer: any = null; // Initialize writer to null
                try {
                  writer = new mupdf.DocumentWriter(buf, "svg", "text=text");
                  const device = writer.beginPage([0, 0, w, h]);
                  try {
                    page.run(device, [1, 0, 0, 1, -bounds[0], -bounds[1]]);
                  } finally {
                    writer.endPage();
                    if (device) (device as any).destroy();
                  }
                  writer.close(); // Correctly placed within the try block that manages 'writer'
                  let svg = buf.asString();
                  svg = processSvgContent(svg, idx); // Process for PDF-generated SVG
                  extractElementStyles(svg).forEach((s) => {
                    if (stylesMap.has(s.id)) {
                      const existing = stylesMap.get(s.id);
                      const mergedVariants = new Set([...existing.variants, ...s.variants]);
                      existing.variants = Array.from(mergedVariants).sort();
                    } else {
                      stylesMap.set(s.id, s);
                    }
                  });
                } finally {
                  buf.destroy();
                }
              } catch (e) {
                console.error(`[Worker:GET_STYLES] Error processing page ${idx}:`, e);
              } finally {
                page.destroy();
              }
            } finally {
              doc.destroy();
            }
          }
          ctx.postMessage({ type: "STYLES", styles: Array.from(stylesMap.values()) });
        }
        break;

      case "EXPORT":
        {
          const {
            cols, // This is currentLineCount from UI
            marginPt,
            pageRange,
            format: exportFormat,
            lineDirection,
            verticalAlignment,
            stitch,
            fileName,
            disabledStyleIds,
            gridDimensions, // Pass pre-calculated dimensions if available
          } = event.data;
          const encoder = new TextEncoder();
          const enabledLayers = event.data.enabledLayers;
          const metadataDoc = mupdf.Document.openDocument(buffer, srcFormat);
          const hasStyleOverrides = event.data.styleOverrides && Object.keys(event.data.styleOverrides).length > 0;
          const isFilteredPdf = exportFormat === "pdf" && (disabledStyleIds?.length > 0 || hasStyleOverrides);

          try {
            const pageCount = metadataDoc.countPages();
            const pagesToRender = (getPageNumbers(pageRange || "", pageCount, cols) || []).filter((p) => p !== undefined);
            
            if (pagesToRender.length === 0) throw new Error("No pages found in specified range");

            // Fallback to first page dimensions if gridDimensions are missing
            let pageWidth = gridDimensions?.width || 0;
            let pageHeight = gridDimensions?.height || 0;
            if (pageWidth === 0 || pageHeight === 0) {
              const firstPage = metadataDoc.loadPage(pagesToRender[0] === -1 ? 0 : pagesToRender[0]);
              const b = firstPage.getBounds();
              pageWidth = Math.abs(b[2] - b[0]);
              pageHeight = Math.abs(b[3] - b[1]);
              firstPage.destroy();
            }

              const numCols = lineDirection === "row" ? Math.ceil(pagesToRender.length / cols) : cols;
              const numRows = lineDirection === "row" ? cols : Math.ceil(pagesToRender.length / cols);
              const totalWidth = numCols * pageWidth - (numCols - 1) * marginPt;
              const totalHeight = numRows * pageHeight - (numRows - 1) * marginPt;

              if (exportFormat === "pdf" && !isFilteredPdf) {
                const buf = new mupdf.Buffer();
                let writer: any;
                try {
                  writer = new mupdf.DocumentWriter(buf, "pdf", "");
                  if (stitch) {
                    const device = writer.beginPage([0, 0, totalWidth, totalHeight]);
                    try {
                      for (let idx = 0; idx < pagesToRender.length; idx++) {
                        const pageIdx = pagesToRender[idx];
                        if (pageIdx === -1) continue;

                        const col = lineDirection === "row" ? Math.floor(idx / numRows) : idx % numCols;
                        const row = lineDirection === "row" ? idx % numRows : Math.floor(idx / numCols);
                        const xOffset = col * (pageWidth - marginPt);
                        let finalRow = row;
                        if (verticalAlignment === "bottom") {
                          let count = 0;
                          for (let r = 0; r < numRows; r++) {
                            const checkIdx = lineDirection === "row" ? col * numRows + r : r * numCols + col;
                            if (checkIdx < pagesToRender.length && pagesToRender[checkIdx] !== -1) {
                              count++;
                            }
                          }
                          const shift = numRows - count;
                          finalRow = row + shift;
                        }
                        const yOffset = finalRow * (pageHeight - marginPt);

                        const doc = mupdf.Document.openDocument(buffer, srcFormat);
                        const hasDisabledStyles = disabledStyleIds && disabledStyleIds.length > 0;
                        let sourcePage: any = null;
                        let tempDoc: any = null;
                        let matrix: number[] = [1, 0, 0, 1, 0, 0];

                        if (hasDisabledStyles) {
                          try {
                            let svg = renderWithLayers(doc, enabledLayers, pageIdx, mupdf);
                            svg = inlineStyles(svg);
                            svg = filterSvgByStyles(svg, disabledStyleIds);
                            tempDoc = mupdf.Document.openDocument(encoder.encode(svg), "svg");
                            sourcePage = tempDoc.loadPage(0);
                            const b = sourcePage.getBounds();
                            // Map SVG (top-left) to PDF (bottom-left)
                            matrix = [1, 0, 0, -1, xOffset - b[0], totalHeight - yOffset + b[1]];
                          } catch (svgErr) {
                            console.warn(`[Worker] SVG round-trip failed for page ${pageIdx + 1}, falling back to original:`, svgErr);
                            sourcePage = doc.loadPage(pageIdx);
                            const b = sourcePage.getBounds();
                            const pdfY = totalHeight - yOffset - pageHeight;
                            matrix = [1, 0, 0, 1, xOffset - b[0], pdfY - b[1]];
                          }
                        } else {
                          sourcePage = doc.loadPage(pageIdx);
                          const b = sourcePage.getBounds();
                          const pdfY = totalHeight - yOffset - pageHeight;
                          matrix = [1, 0, 0, 1, xOffset - b[0], pdfY - b[1]];
                        }

                        try {
                          sourcePage.run(device, matrix);
                        } finally {
                          sourcePage.destroy();
                          if (tempDoc) tempDoc.destroy();
                          doc.destroy();
                        }
                      }
                    } finally {
                      writer.endPage();
                      if (device) (device as any).destroy();
                    }
                  } else {
                    // Multi-page PDF Export
                    for (const pageIdx of pagesToRender) {
                      if (pageIdx === -1) continue;
                      const hasDisabledStyles = disabledStyleIds && disabledStyleIds.length > 0;
                      const doc = mupdf.Document.openDocument(buffer, srcFormat);
                      let sourcePage: any;
                      let tempDoc: any;
                      let matrix: number[];
                      let pW, pH;

                      if (hasDisabledStyles) {
                        let svg = renderWithLayers(doc, enabledLayers, pageIdx, mupdf);
                        svg = inlineStyles(svg);
                        svg = filterSvgByStyles(svg, disabledStyleIds);
                        tempDoc = mupdf.Document.openDocument(encoder.encode(svg), "svg");
                        sourcePage = tempDoc.loadPage(0);
                        const b = sourcePage.getBounds();
                        pW = Math.abs(b[2] - b[0]);
                        pH = Math.abs(b[3] - b[1]);
                        matrix = [1, 0, 0, -1, -b[0], pH + b[1]];
                      } else {
                        sourcePage = doc.loadPage(pageIdx);
                        const b = sourcePage.getBounds();
                        pW = Math.abs(b[2] - b[0]);
                        pH = Math.abs(b[3] - b[1]);
                        matrix = [1, 0, 0, 1, -b[0], -b[1]];
                      }

                      const device = writer.beginPage([0, 0, pW, pH]);
                      try {
                        sourcePage.run(device, matrix);
                      } finally {
                        writer.endPage();
                        if (device) (device as any).destroy();
                        sourcePage.destroy();
                        if (tempDoc) tempDoc.destroy();
                        doc.destroy();
                      }
                    }
                  }
                  try {
                    writer.close();
                  } catch (closeErr) {
                    console.error("[Worker] Error finalizing PDF writer:", closeErr);
                  }
                  const outData = new Uint8Array(buf.asUint8Array());
                  ctx.postMessage(
                    {
                      type: "EXPORT_RESULT",
                      data: outData,
                      pageCount: pagesToRender.length,
                      format: "pdf",
                      fileName,
                    },
                    [outData.buffer],
                  );
                } finally {
                  if (writer) (writer as any).destroy();
                }
              } else {
              // SVG or Filtered PDF Export
              const svgs: string[] = [];
              for (const i of pagesToRender) {
                if (i === -1) {
                  svgs.push(
                    `<svg width="${pageWidth}pt" height="${pageHeight}pt" xmlns="http://www.w3.org/2000/svg"></svg>`,
                  );
                  continue;
                }
                const pageDoc = mupdf.Document.openDocument(
                  // Fresh doc for each page
                  buffer,
                  srcFormat,
                );
                try {
                  let svg = renderWithLayers(pageDoc, enabledLayers, i, mupdf);
                  svg = processSvgContent(svg, i); // Process for PDF-generated SVG
                  if (disabledStyleIds?.length) {
                    svg = filterSvgByStyles(svg, disabledStyleIds);
                  }
                  if (event.data.styleOverrides) {
                    svg = applyStyleOverridesToSvg(svg, event.data.styleOverrides);
                  }
                  svgs.push(svg);
                } finally {
                  pageDoc.destroy();
                }
              }

              if (isFilteredPdf && !stitch) {
                // For multi-page filtered PDF, return individual SVGs
                ctx.postMessage({ 
                  type: "EXPORT_RESULT", 
                  svgs, 
                  format: "pdf", 
                  isSvgIntermediate: true, 
                  fileName,
                  dimensions: { width: pageWidth, height: pageHeight }
                });
                return;
              }

              const stitched = stitchSVGs(
                svgs,
                stitch
                  ? lineDirection === "row"
                    ? Math.ceil(pagesToRender.length / cols)
                    : cols
                  : 1,
                pageWidth,
                pageHeight,
                stitch ? marginPt : 0,
              );

              if (isFilteredPdf) {
                ctx.postMessage({ 
                  type: "EXPORT_RESULT", 
                  svg: stitched, 
                  format: "pdf", 
                  isSvgIntermediate: true, 
                  fileName,
                  dimensions: { width: totalWidth, height: totalHeight }
                });
              } else {
                const data = new TextEncoder().encode(stitched);
                ctx.postMessage(
                  { type: "EXPORT_RESULT", data, format: "svg", fileName },
                  [data.buffer],
                );
              }
            }
          } finally {
            metadataDoc.destroy();
          }
        }
        break;

      case "RENDER":
        {
          const {
            enabledLayers,
            disabledStyleIds,
            cols,
            marginPt,
            renderIndividual,
            pageRange,
            gridDimensions,
            pageCount: providedPageCount,
          } = event.data;

          const metadataDoc = mupdf.Document.openDocument(buffer, srcFormat);
          
          let pagesToRender: number[] = [];
          let pageWidthPt = gridDimensions?.width || 0;
          let pageHeightPt = gridDimensions?.height || 0;

          try {
            const pageCount = providedPageCount || metadataDoc.countPages();
            pagesToRender = getPageNumbers(pageRange || "", pageCount, cols);

            if (pageWidthPt === 0 || pageHeightPt === 0) {
              let calculatedWidth = 0;
              let calculatedHeight = 0;
              for (const i of pagesToRender) {
                if (i === -1) continue;
                const p = metadataDoc.loadPage(i);
                try {
                  const b = p.getBounds();
                  calculatedWidth = Math.max(calculatedWidth, Math.abs(b[2] - b[0]));
                  calculatedHeight = Math.max(calculatedHeight, Math.abs(b[3] - b[1]));
                } finally {
                  p.destroy();
                }
              }
              pageWidthPt = Math.max(1, calculatedWidth);
              pageHeightPt = Math.max(1, calculatedHeight);
            }

            const svgs: string[] = [];
          for (const pageIdx of pagesToRender) {
            if (pageIdx === -1) {
              svgs.push(
                `<svg width="${pageWidthPt}" height="${pageHeightPt}" xmlns="http://www.w3.org/2000/svg"></svg>`,
              );
              continue;
            }

            try {
              let svg = renderWithLayers(metadataDoc, enabledLayers, pageIdx, mupdf);
              svg = inlineStyles(svg);
              svg = injectStyleIds(svg);
              svg = makeIdsUnique(svg, pageIdx);
              if (disabledStyleIds?.length) {
                svg = filterSvgByStyles(svg, disabledStyleIds);
              }
              svg = applyStyleOverridesToSvg(svg, event.data.styleOverrides);
              svgs.push(svg);
            } catch (err) {
              console.error(`[Worker] Error rendering page ${pageIdx}:`, err);
            }
          }
          if (renderIndividual) {
            ctx.postMessage({ type: "RESULT", svgs, renderIndividual: true });
          } else {
            const stitched = stitchSVGs(
              svgs,
              cols,
              pageWidthPt,
              pageHeightPt,
              marginPt,
            );
            ctx.postMessage({
              type: "RESULT",
              svg: stitched,
              renderIndividual: false,
            });
          }
        } finally {
          metadataDoc.destroy();
        }
        }
        break;
    }
  } catch (err) {
    console.error(`[Worker] Error in task ${type || "unknown"}:`, err);
    ctx.postMessage({ type: "ERROR", message: (err as Error).message });
  }
};
