export const ZOOM = {
  MIN: 0.1,
  MAX: 10,
  STEP: 0.1,
} as const;

export const COLORS = {
  GUIDELINE: "#00ff00",
  GRID_ACTIVE: "#ff0000",
  THEME_GREEN_RECOLOR: "#00ff00",
  THEME_DARK_RECOLOR: "#ffffff",
} as const;

export const BREAKPOINTS = {
  MOBILE: 1024,
} as const;

export const STORAGE_KEYS = {
  STATE: "pp-state",
  CALIBRATION: "pp-calibration",
} as const;

export const PDF = {
  BASE_DPI: 72,
} as const;
