import { test, expect } from "vitest";
import { sniffMimeType } from "./file-utils";

test("sniffMimeType identifies PDF from magic bytes", () => {
  // %PDF-
  const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);
  expect(sniffMimeType(pdfBytes.buffer)).toBe("application/pdf");
});

test("sniffMimeType identifies SVG from text content", () => {
  const encoder = new TextEncoder();
  const svgBytes = encoder.encode("<?xml version=\"1.0\"?><svg xmlns=\"http://www.w3.org/2000/svg\"></svg>");
  expect(sniffMimeType(svgBytes.buffer)).toBe("image/svg+xml");
});

test("sniffMimeType defaults to application/pdf for unknown content", () => {
  const unknownBytes = new Uint8Array([0x00, 0x01, 0x02, 0x03]);
  expect(sniffMimeType(unknownBytes.buffer)).toBe("application/pdf");
});
