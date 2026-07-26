import { describe, it, expect } from "vitest";
import { stitchSVGs } from "@/lib/svg-stitching";

describe("prep-engine stitchSVGs", () => {
  it("should stitch SVGs and propagate custom namespaces to root element", () => {
    const page1 = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="100" height="200"><g inkscape:groupmode="layer" inkscape:label="Graphics"><rect x="0" y="0" width="10" height="10"/></g></svg>`;
    const page2 = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd" width="100" height="200"><rect x="10" y="10" width="10" height="10"/></svg>`;

    const stitched = stitchSVGs([page1, page2], 2, 100, 200, 0);

    // Should contain the root SVG tag
    expect(stitched).toContain("<svg");
    
    // Should propagate custom namespaces
    expect(stitched).toContain('xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"');
    expect(stitched).toContain('xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd"');
    
    // Should also include default xlink namespace
    expect(stitched).toContain('xmlns:xlink="http://www.w3.org/1999/xlink"');

    // Total width should be 200, total height 200 (in inches)
    expect(stitched).toContain('width="2.7777777777777777in"');
    expect(stitched).toContain('height="2.7777777777777777in"');
    expect(stitched).toContain('viewBox="0 0 200 200"');
  });
});
