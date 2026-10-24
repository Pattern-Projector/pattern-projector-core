import paper from "paper";
import { BustPatternType, BustTemplate } from "../types";

export type BustCutKey = "neckPoint" | "shoulderPoint" | "armholePoint4" | "armholePoint5";

/** A cut radiating from the bust point to the outline; hinged inside the seam allowance. */
export interface BustCutDef {
  key: BustCutKey;
  /** Hinge sits on the edge→target line, inset by the seam allowance. */
  hingeToward: "apex" | "slice4";
}

/** A user-placed point on the template (dart centre / side seam cut). */
export interface BustExtraDef {
  key: string;
  label: string;
  /** Where the point rides after the adjustment: along the side seam or the waist line. */
  rides: "side" | "waist";
  /** Draw the redrawn dart point (2 in / 5 cm from the bust point) once adjusted. */
  dart: boolean;
  defaultRatio: number;
}

export interface BustVariantDef {
  id: BustPatternType;
  label: string;
  cuts: BustCutDef[];
  /** Landmark the hinge-to-waist lever arm is measured from. */
  lengthRef: BustCutKey;
  extras: BustExtraDef[];
  reminder?: string;
}

const ARMSCYE_CUT: BustCutDef = { key: "armholePoint5", hingeToward: "apex" };
const SIDE_DART: BustExtraDef = { key: "sideDartCentre", label: "Side Dart Centre", rides: "side", dart: true, defaultRatio: 0.4 };

export const BUST_VARIANTS: Record<BustPatternType, BustVariantDef> = {
  dartless: {
    id: "dartless",
    label: "No darts",
    cuts: [
      { key: "neckPoint", hingeToward: "apex" },
      { key: "shoulderPoint", hingeToward: "apex" },
      { key: "armholePoint4", hingeToward: "slice4" },
      ARMSCYE_CUT,
    ],
    lengthRef: "shoulderPoint",
    extras: [],
  },
  darted: {
    id: "darted",
    label: "Side dart",
    cuts: [ARMSCYE_CUT],
    lengthRef: "armholePoint5",
    extras: [SIDE_DART],
    reminder: "Redraw the dart: connect the new dart point to the original dart ends.",
  },
  waist_darted: {
    id: "waist_darted",
    label: "Side + waist darts",
    cuts: [ARMSCYE_CUT],
    lengthRef: "armholePoint5",
    extras: [
      SIDE_DART,
      { key: "waistDartCentre", label: "Waist Dart Centre", rides: "waist", dart: true, defaultRatio: 0.35 },
    ],
    reminder: "Redraw both darts: connect each new dart point to its original dart ends.",
  },
  princess: {
    id: "princess",
    label: "Princess seam",
    cuts: [ARMSCYE_CUT],
    lengthRef: "armholePoint5",
    extras: [{ key: "sideSeamCut", label: "Side Seam Cut", rides: "side", dart: false, defaultRatio: 0.4 }],
    reminder: "Remember to adjust the adjoining side panel separately so the princess seams stay the same length.",
  },
};

export function getBustVariant(type: BustPatternType | undefined): BustVariantDef {
  return BUST_VARIANTS[type || "dartless"] || BUST_VARIANTS.dartless;
}

export function hasBustCut(variant: BustVariantDef, key: string): boolean {
  return variant.cuts.some((c) => c.key === key);
}

/** Position of an extra point from its ratio along the edge it rides. */
export function lerpAlong(a: paper.Point, b: paper.Point, r: number): paper.Point {
  return a.add(b.subtract(a).multiply(r));
}

/** Ensure every extra defined by the variant exists on the template; drop the rest. */
export function ensureBustExtras(variant: BustVariantDef, t: BustTemplate) {
  const next: Record<string, paper.Point> = {};
  for (const def of variant.extras) {
    const existing = t.extraPoints?.[def.key];
    if (existing) {
      next[def.key] = existing;
    } else {
      const wCenter = t.waistCenter || t.waistSlashStart;
      const wSide = t.waistSide || t.waistSlashEnd;
      const arm = t.armscyeSide || t.armholePoint1;
      next[def.key] = def.rides === "side" ? lerpAlong(arm, wSide, def.defaultRatio) : lerpAlong(wCenter, wSide, def.defaultRatio);
    }
  }
  t.extraPoints = next;
}

export function cloneBustTemplate(t: BustTemplate): BustTemplate {
  const out: any = {};
  for (const k of Object.keys(t)) {
    const v = (t as any)[k];
    if (k === "extraPoints") continue;
    out[k] = v && typeof v.clone === "function" ? v.clone() : v;
  }
  if (t.extraPoints) {
    out.extraPoints = {};
    for (const k of Object.keys(t.extraPoints)) out.extraPoints[k] = t.extraPoints[k].clone();
  }
  return out as BustTemplate;
}
