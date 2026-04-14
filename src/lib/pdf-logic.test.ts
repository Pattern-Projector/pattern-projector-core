import { describe, it, expect } from "vitest";
import { stitchSVGs, stripSVGTags } from "./pdf-logic";

describe("PDF Logic", () => {
  it("should strip SVG tags from a string", () => {
    const input = '<svg xmlns="..."><path d="M0 0h10" /></svg>';
    expect(stripSVGTags(input)).toBe('<path d="M0 0h10" />');
  });

  it("should stitch multiple SVGs into a grid", () => {
    const svgs = ["<svg>A</svg>", "<svg>B</svg>"];
    // 2 columns, 100x100 pages, 10px margin
    const result = stitchSVGs(svgs, 2, 100, 100, 10);

    expect(result).toContain('width="160"'); // (100-20)*2
    expect(result).toContain('height="80"'); // (100-20)*1
    expect(result).toContain('viewBox="10 10 80 80"'); // Margin and inner size
    expect(result).toContain('x="80"'); // Second column start
  });
});
