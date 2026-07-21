import { jsPDF } from "jspdf";
import fs from "fs";
import path from "path";

// Generate Complex PDF
const doc = new jsPDF({
  orientation: "portrait",
  unit: "px",
  format: [800, 1000]
});

// Draw a grid
doc.setDrawColor(220, 220, 220);
for(let i=0; i<800; i+=100) {
  doc.line(i, 0, i, 1000);
}
for(let i=0; i<1000; i+=100) {
  doc.line(0, i, 800, i);
}

// 100px Calibration Square
doc.setDrawColor(0, 0, 0);
doc.setLineWidth(2);
doc.rect(50, 50, 100, 100);
doc.setFontSize(12);
doc.text("100px Square", 100, 105, { align: "center" });

// Complex path (simulating a pattern piece)
doc.setDrawColor(255, 0, 0);
doc.setLineWidth(1.5);
// jsPDF lines: lines(lines, x, y, scale, style, closed)
// Just drawing a triangle with curves is hard in jspdf without advanced path commands.
// Let's use simple shapes and lines.
doc.lines([[100, -50], [50, 250], [-100, 50], [-50, -250]], 200, 150, [1, 1], "D", true);
doc.text("Size L (Cut 2)", 325, 225);

doc.setDrawColor(0, 255, 0);
doc.setLineDashPattern([10, 5], 0);
doc.lines([[120, -60], [60, 290], [-120, 60], [-60, -290]], 180, 130, [1, 1], "D", true);
doc.text("Size M (Cut 2)", 325, 250);

doc.setDrawColor(0, 0, 255);
doc.setLineDashPattern([5, 5], 0);
doc.lines([[140, -70], [70, 320], [-140, 70], [-70, -320]], 160, 110, [1, 1], "D", true);
doc.text("Size S (Cut 2)", 325, 275);

// Reset dash
doc.setLineDashPattern([], 0);
doc.setDrawColor(0, 0, 0);

// Grainline
doc.line(400, 200, 400, 350);
doc.triangle(395, 210, 405, 210, 400, 200, "F");
doc.triangle(395, 340, 405, 340, 400, 350, "F");
doc.text("Grainline", 390, 275, { angle: 90 });

// Add a second page to simulate a multipage pattern for stitching
doc.addPage();
// Draw a grid on page 2
doc.setDrawColor(220, 220, 220);
for(let i=0; i<800; i+=100) {
  doc.line(i, 0, i, 1000);
}
for(let i=0; i<1000; i+=100) {
  doc.line(0, i, 800, i);
}
// Add some matching pattern pieces that continue from page 1
doc.setDrawColor(255, 0, 0);
doc.setLineWidth(1.5);
doc.lines([[100, -50], [50, 250], [-100, 50], [-50, -250]], 200, 150, [1, 1], "D", true);
doc.text("Size L (Bottom Half)", 325, 225);

// Add a third page just to be safe
doc.addPage();
doc.text("Page 3 - Blank for testing", 50, 50);

const outPath = path.resolve("./tests/fixtures/multipage-grid-pattern.pdf");
fs.writeFileSync(outPath, Buffer.from(doc.output('arraybuffer')));
console.log(`Generated multipage-grid-pattern.pdf at ${outPath}`);

