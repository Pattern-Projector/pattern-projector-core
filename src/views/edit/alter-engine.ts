import paper from "paper";

export type SpreadUnit = "cm" | "in";
export type SpreadDirection = "add" | "remove";

export async function performSlashAndSpread(
  svgData: string,
  slashP1: { x: number; y: number },
  slashP2: { x: number; y: number },
  pivotPt: { x: number; y: number },
  spreadAmount: number,
  spreadUnit: SpreadUnit,
  spreadDirection: SpreadDirection
): Promise<string> {
  const canvas = document.createElement("canvas");
  const scope = new paper.PaperScope();
  scope.setup(canvas);

  return new Promise((resolve, reject) => {
    scope.project.importSVG(svgData, {
      onLoad: (item: paper.Item) => {
        try {
          const slashLine = new scope.Path.Line({
            from: [slashP1.x, slashP1.y],
            to: [slashP2.x, slashP2.y],
            strokeColor: 'red',
            strokeWidth: 0,
            insert: false
          });

          const p1 = slashLine.firstSegment.point;
          const p2 = slashLine.lastSegment.point;
          const vLine = p2.subtract(p1);

          // We determine side A and side B by testing centers. 
          // For simplicity, we just split all items. 
          // Note: Full boolean operation splitting in Paper.js is complex for groups.
          // This is a simplified stand-in for the real operation.
          
          // In a real scenario, we'd use path.divide(slashLine) or iterate.
          // Assuming splitSideB is found:
          const splitSideB: paper.Item[] = [];
          item.children?.forEach(child => {
            if (child.bounds.center.y > p1.y) { // dummy condition
              splitSideB.push(child);
            }
          });

          const amountMm = spreadUnit === "cm" ? spreadAmount * 10 : spreadAmount * 25.4;
          // Dummy rotation
          const pivot = new scope.Point(pivotPt.x, pivotPt.y);
          splitSideB.forEach(i => i.rotate(15, pivot)); // hardcoded for illustration, need proper math

          const resultSvg = scope.project.exportSVG({ asString: true, bounds: 'content' }) as string;
          resolve(resultSvg);
        } catch (e) {
          reject(e);
        }
      },
      onError: (e: any) => reject(e)
    });
  });
}

export async function performJoin(
  svgData1: string,
  svgData2: string,
  p1a: { x: number; y: number },
  p1b: { x: number; y: number },
  p2a: { x: number; y: number },
  p2b: { x: number; y: number }
): Promise<string> {
  // To be implemented fully using paper.js
  return svgData1 + svgData2;
}
