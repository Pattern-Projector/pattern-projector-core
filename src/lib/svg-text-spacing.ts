/**
 * Public API for SVG text spacing adjustments.
 *
 * Internally split into:
 * - svg-text-spacing-dom.ts    — live DOM mutation (used in the preview)
 * - svg-text-spacing-export.ts — SVG string processing (used on export)
 * - svg-text-spacing-utils.ts  — shared pure helpers
 */
export { adjustMultilineTextSpacing } from "./svg-text-spacing-dom";
export { adjustSvgTextSpacingOnMainThread } from "./svg-text-spacing-export";
