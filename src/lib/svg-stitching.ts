export function stripSVGTags(svg: string): string {
  if (typeof DOMParser !== 'undefined' && typeof XMLSerializer !== 'undefined') {
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(svg, "image/svg+xml");
      const root = doc.documentElement;
      if (root.tagName.toLowerCase() !== "svg") return svg;
      
      let innerContent = "";
      const serializer = new XMLSerializer();
      for (let i = 0; i < root.childNodes.length; i++) {
        innerContent += serializer.serializeToString(root.childNodes[i]);
      }
      return innerContent;
    } catch (e) {
      console.error("DOMParser error in stripSVGTags", e);
    }
  }
  // fallback if DOMParser fails or is unavailable
  const startMatch = svg.match(/<svg[^>]*>/);
  const endMatch = svg.lastIndexOf("</svg>");
  if (startMatch && endMatch !== -1) {
    return svg.substring(startMatch[0].length, endMatch);
  }
  return svg.replace(/<\/?svg[^>]*>/g, "");
}

export function stitchSVGs(
  svgs: string[],
  cols: number,
  pageWidthPt: number,
  pageHeightPt: number,
  marginPt: number,
  lineDirection: "column" | "row" = "column",
  verticalAlignment: "top" | "bottom" = "top",
  htmlMode: boolean = false
): string {
  const rows = Math.ceil(svgs.length / cols);
  const totalW = cols * pageWidthPt - (cols - 1) * marginPt;
  const totalH = rows * pageHeightPt - (rows - 1) * marginPt;
  const defs: string[] = [];
  const pieces: string[] = [];

  const namespaces = new Map<string, string>();
  // Default xlink namespace
  namespaces.set("xmlns:xlink", "http://www.w3.org/1999/xlink");

  const hasDOMParser = typeof DOMParser !== 'undefined' && typeof XMLSerializer !== 'undefined';
  const parser = hasDOMParser ? new DOMParser() : null;
  const serializer = hasDOMParser ? new XMLSerializer() : null;

  for (let i = 0; i < svgs.length; i++) {
    const svg = svgs[i];
    const col = i % cols, row = Math.floor(i / cols);

    let finalRow = row;
    if (verticalAlignment === "bottom") {
      let count = 0;
      for (let r = 0; r < rows; r++) {
        const checkIdx = r * cols + col;
        if (checkIdx < svgs.length && svgs[checkIdx] && svgs[checkIdx].length > 150) {
          count++;
        }
      }
      const shift = rows - count;
      finalRow = row + shift;
    }

    const xTranslate = col * (pageWidthPt - marginPt), yTranslate = finalRow * (pageHeightPt - marginPt);
    
    let usedDOMParser = false;
    if (hasDOMParser && parser && serializer) {
      try {
        const doc = parser.parseFromString(svg, "image/svg+xml");
        const root = doc.documentElement;
        
        if (root && root.tagName.toLowerCase() === "svg") {
          // Extract any custom namespace attributes
          for (let j = 0; j < root.attributes.length; j++) {
            const attr = root.attributes[j];
            if (attr.name.startsWith("xmlns:")) {
              namespaces.set(attr.name, attr.value);
            }
          }
          
          let innerContent = "";
          for (let j = 0; j < root.childNodes.length; j++) {
            innerContent += serializer.serializeToString(root.childNodes[j]);
          }
          
          pieces.push(`<svg class="pattern-page" data-x="${xTranslate}" data-y="${yTranslate}" data-w="${pageWidthPt}" data-h="${pageHeightPt}" x="${xTranslate}" y="${yTranslate}" width="${pageWidthPt}" height="${pageHeightPt}" viewBox="0 0 ${pageWidthPt} ${pageHeightPt}">${innerContent}</svg>`);
          usedDOMParser = true;
        }
      } catch (e) {
        console.error("DOMParser error in stitchSVGs", e);
      }
    }
    
    if (!usedDOMParser) {
      // Fallback
      const svgTagMatch = svg.match(/<svg([^>]*)>/i);
      if (svgTagMatch) {
        const attrStr = svgTagMatch[1];
        const attrRegex = /(xmlns:[a-zA-Z0-9_-]+)="([^"]+)"/g;
        let match;
        while ((match = attrRegex.exec(attrStr)) !== null) {
          namespaces.set(match[1], match[2]);
        }
      }
      
      const inner = stripSVGTags(svg);
      pieces.push(`<svg class="pattern-page" data-x="${xTranslate}" data-y="${yTranslate}" data-w="${pageWidthPt}" data-h="${pageHeightPt}" x="${xTranslate}" y="${yTranslate}" width="${pageWidthPt}" height="${pageHeightPt}" viewBox="0 0 ${pageWidthPt} ${pageHeightPt}">${inner}</svg>`);
    }
  }

  let nsString = "";
  namespaces.forEach((value, key) => {
    nsString += `${key}="${value}" `;
  });
  
  const widthAttr = htmlMode ? 'width="100%"' : `width="${totalW / 72}in"`;
  const heightAttr = htmlMode ? 'height="100%"' : `height="${totalH / 72}in"`;
  return `<svg xmlns="http://www.w3.org/2000/svg" ${nsString.trim()} ${widthAttr} ${heightAttr} viewBox="0 0 ${totalW} ${totalH}"><defs>${defs.join("")}</defs>${pieces.join("")}</svg>`;
}
