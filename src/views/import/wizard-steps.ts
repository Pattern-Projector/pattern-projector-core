export function getWizardSteps(outputMode: "svg" | "pdf", hasLayers: boolean, isImage: boolean = false): string[] {
  if (isImage) {
    return ["Output", "Calibrate", "Enhance"];
  }

  if (outputMode === "svg") {
    return hasLayers 
      ? ["Output", "Layout", "Layers", "Styles", "Paths"]
      : ["Output", "Layout", "Styles", "Paths"];
  } else {
    return hasLayers
      ? ["Output", "Layers", "Styles", "Paths"]
      : ["Output", "Styles", "Paths"];
  }
}
