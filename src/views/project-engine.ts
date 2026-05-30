import { state } from "@/state";

export interface ProjectionSettings {
  zoom: number;
  panX: number;
  panY: number;
  rotation: number;
  flipH: boolean;
  flipV: boolean;
  lineWeight: number;
  isCalibrating: boolean;
}

export const settings: ProjectionSettings = {
  zoom: 1,
  panX: 0,
  panY: 0,
  rotation: 0,
  flipH: false,
  flipV: false,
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
  settings.isCalibrating = true;
}