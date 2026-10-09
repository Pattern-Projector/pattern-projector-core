export function getWizardSteps(outputMode: "svg" | "pdf", hasLayers: boolean, isImage: boolean = false): string[] {
  if (isImage) {
    return ["Output", "Calibrate"];
  }

  if (outputMode === "svg") {
    return hasLayers 
      ? ["Output", "Layout", "Layers", "Styles"]
      : ["Output", "Layout", "Styles"];
  } else {
    return hasLayers
      ? ["Output", "Layers", "Styles"]
      : ["Output", "Styles"];
  }
}
