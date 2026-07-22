export function stripSVGTags(svg: string): string {
  // Find the content between the first <svg> and the last </svg>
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

  const namespaces = new Set<string>();
  // Default xlink namespace
  namespaces.add('xmlns:xlink="http://www.w3.org/1999/xlink"');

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
    const inner = stripSVGTags(svg);
    const safeId = Math.random().toString(36).slice(2, 7), clipId = `clip-${i}-${safeId}`;

    // Extract any custom namespace attributes (like xmlns:inkscape, xmlns:sodipodi, etc.)
    const startTagMatch = svg.match(/<svg([^>]*)>/i);
    if (startTagMatch) {
      const attrs = startTagMatch[1];
      const nsMatches = attrs.match(/xmlns:[a-zA-Z0-9_-]+=(?:"[^"]*"|'[^']*')/g);
      if (nsMatches) {
        nsMatches.forEach((ns) => namespaces.add(ns));
      }
    }

    pieces.push(`<svg class="pattern-page" data-x="${xTranslate}" data-y="${yTranslate}" data-w="${pageWidthPt}" data-h="${pageHeightPt}" x="${xTranslate}" y="${yTranslate}" width="${pageWidthPt}" height="${pageHeightPt}" viewBox="0 0 ${pageWidthPt} ${pageHeightPt}">${inner}</svg>`);
  }
  const nsString = Array.from(namespaces).join(" ");
  const widthAttr = htmlMode ? 'width="100%"' : `width="${totalW / 72}in"`;
  const heightAttr = htmlMode ? 'height="100%"' : `height="${totalH / 72}in"`;
  return `<svg xmlns="http://www.w3.org/2000/svg" ${nsString} ${widthAttr} ${heightAttr} viewBox="0 0 ${totalW} ${totalH}"><defs>${defs.join("")}</defs>${pieces.join("")}</svg>`;
}
