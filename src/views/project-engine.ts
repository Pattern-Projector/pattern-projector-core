import { state } from "@/state";

export interface ProjectSettings {
  zoom: number;
  panX: number;
  panY: number;
  rotation: number;
  flipH: boolean;
  flipV: boolean;
  invert: number; // 0: None (Black), 1: Green, 2: White
  lineWeight: number;
  isCalibrating: boolean;
}

export const settings: ProjectSettings = {
  zoom: 1,
  panX: 0,
  panY: 0,
  rotation: 0,
  flipH: false,
  flipV: false,
  invert: 0,
  lineWeight: 1,
  isCalibrating: true,
};

export function resetSession() {
  settings.zoom = 1;
  settings.panX = 0;
  settings.panY = 0;
  settings.rotation = 0;
  settings.flipH = false;
  settings.flipV = false;
  settings.invert = 0;
  settings.isCalibrating = true;
}