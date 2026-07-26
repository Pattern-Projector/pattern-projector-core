import { describe, test, expect } from "vitest";
import { sniffMimeType, parseSvgLengthToPoints } from "./file-utils";

describe("sniffMimeType", () => {
  test("identifies PDF from magic bytes", () => {
    const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);
    expect(sniffMimeType(pdfBytes.buffer)).toBe("application/pdf");
  });

  test("identifies SVG from text content", () => {
    const encoder = new TextEncoder();
    const svgBytes = encoder.encode('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"></svg>');
    expect(sniffMimeType(svgBytes.buffer)).toBe("image/svg+xml");
  });

  test("returns null for unknown content", () => {
    const unknownBytes = new Uint8Array([0x00, 0x01, 0x02, 0x03]);
    expect(sniffMimeType(unknownBytes.buffer)).toBeNull();
  });

  test("identifies PDF when %PDF- appears in text but not at byte 0", () => {
    // Simulate a BOM or leading whitespace before %PDF-
    const encoder = new TextEncoder();
    const pdfWithBom = encoder.encode("\xEF\xBB\xBF%PDF-1.3\n");
    expect(sniffMimeType(pdfWithBom.buffer)).toBe("application/pdf");
  });

  test("does not misidentify PDF content as SVG", () => {
    const encoder = new TextEncoder();
    const pdfText = encoder.encode("%PDF-1.3\n%some binary data <svg fake>");
    expect(sniffMimeType(pdfText.buffer)).toBe("application/pdf");
  });
});

describe("parseSvgLengthToPoints", () => {
  test("converts inches to points", () => {
    expect(parseSvgLengthToPoints("5in", 0)).toBe(360);
  });

  test("converts centimeters to points", () => {
    expect(parseSvgLengthToPoints("2.54cm", 0)).toBeCloseTo(72);
  });

  test("converts millimeters to points", () => {
    expect(parseSvgLengthToPoints("25.4mm", 0)).toBeCloseTo(72);
  });

  test("treats pt as points", () => {
    expect(parseSvgLengthToPoints("72pt", 0)).toBe(72);
  });

  test("treats pica as 12 points", () => {
    expect(parseSvgLengthToPoints("6pc", 0)).toBe(72);
  });

  test("treats bare numbers as points", () => {
    expect(parseSvgLengthToPoints("100", 0)).toBe(100);
  });

  test("treats px as points (no conversion)", () => {
    expect(parseSvgLengthToPoints("100px", 0)).toBe(100);
  });

  test("returns fallback for percentage", () => {
    expect(parseSvgLengthToPoints("50%", 999)).toBe(999);
  });

  test("returns fallback for null/undefined/empty", () => {
    expect(parseSvgLengthToPoints(null, 42)).toBe(42);
    expect(parseSvgLengthToPoints(undefined, 42)).toBe(42);
    expect(parseSvgLengthToPoints("", 42)).toBe(42);
  });

  test("returns fallback for non-numeric string", () => {
    expect(parseSvgLengthToPoints("abc", 42)).toBe(42);
  });
});
