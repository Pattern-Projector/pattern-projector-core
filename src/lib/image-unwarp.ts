import { getPerspectiveTransform, transformPoint, Point } from "./canvas-utils";
import type { CalibrateSettings } from "@/views/project/engine";

export async function unwarpImageToSvg(file: Blob, fileName: string, settings: CalibrateSettings): Promise<File> {
  const { points, unit, handleUnitsX, handleUnitsY } = settings;
  const imgUrl = URL.createObjectURL(file);
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = reject;
    i.src = imgUrl;
  });

  const srcW = img.naturalWidth;
  const srcH = img.naturalHeight;

  const canvas = document.createElement("canvas");
  canvas.width = srcW;
  canvas.height = srcH;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0);
  const srcData = new Uint32Array(ctx.getImageData(0, 0, srcW, srcH).data.buffer);

  const srcPts = points.slice(0, 4).map(p => ({ x: p.x * srcW, y: p.y * srcH }));
  const ppi = 300;
  const scale = unit === "cm" ? 1 / 2.54 : 1;
  const physW = handleUnitsX * scale * ppi;
  const physH = handleUnitsY * scale * ppi;

  const dstPts = [
    { x: 0, y: 0 },
    { x: physW, y: 0 },
    { x: physW, y: physH },
    { x: 0, y: physH }
  ];

  const Minv = getPerspectiveTransform(srcPts, dstPts);
  const M = getPerspectiveTransform(dstPts, srcPts);

  const corners = [
    { x: 0, y: 0 },
    { x: srcW, y: 0 },
    { x: srcW, y: srcH },
    { x: 0, y: srcH }
  ].map(p => transformPoint(p, Minv));

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const c of corners) {
    if (c.x < minX) minX = c.x;
    if (c.y < minY) minY = c.y;
    if (c.x > maxX) maxX = c.x;
    if (c.y > maxY) maxY = c.y;
  }

  const outW = Math.ceil(maxX - minX);
  const outH = Math.ceil(maxY - minY);
  
  // Cap dimensions to prevent out of memory
  let finalW = outW;
  let finalH = outH;
  let scaleDown = 1;
  const MAX_DIM = 8192;
  if (finalW > MAX_DIM || finalH > MAX_DIM) {
    scaleDown = Math.min(MAX_DIM / finalW, MAX_DIM / finalH);
    finalW = Math.round(finalW * scaleDown);
    finalH = Math.round(finalH * scaleDown);
  }

  const outCanvas = document.createElement("canvas");
  outCanvas.width = finalW;
  outCanvas.height = finalH;
  const outCtx = outCanvas.getContext("2d")!;
  const outImgData = outCtx.createImageData(finalW, finalH);
  const outData = new Uint32Array(outImgData.data.buffer);

  // Unwarp loop
  for (let y = 0; y < finalH; y++) {
    for (let x = 0; x < finalW; x++) {
      const physX = (x / scaleDown) + minX;
      const physY = (y / scaleDown) + minY;
      
      const denominator = M[6] * physX + M[7] * physY + M[8];
      const srcX = (M[0] * physX + M[1] * physY + M[2]) / denominator;
      const srcY = (M[3] * physX + M[4] * physY + M[5]) / denominator;
      
      const sx = srcX;
      const sy = srcY;
      
      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      
      if (x0 >= 0 && x0 < srcW - 1 && y0 >= 0 && y0 < srcH - 1) {
        const dx = sx - x0;
        const dy = sy - y0;
        const w00 = (1 - dx) * (1 - dy);
        const w01 = (1 - dx) * dy;
        const w10 = dx * (1 - dy);
        const w11 = dx * dy;

        const c00 = srcData[y0 * srcW + x0];
        const c10 = srcData[y0 * srcW + x0 + 1];
        const c01 = srcData[(y0 + 1) * srcW + x0];
        const c11 = srcData[(y0 + 1) * srcW + x0 + 1];

        const r = (c00 & 0xFF) * w00 + (c10 & 0xFF) * w10 + (c01 & 0xFF) * w01 + (c11 & 0xFF) * w11;
        const g = ((c00 >> 8) & 0xFF) * w00 + ((c10 >> 8) & 0xFF) * w10 + ((c01 >> 8) & 0xFF) * w01 + ((c11 >> 8) & 0xFF) * w11;
        const b = ((c00 >> 16) & 0xFF) * w00 + ((c10 >> 16) & 0xFF) * w10 + ((c01 >> 16) & 0xFF) * w01 + ((c11 >> 16) & 0xFF) * w11;
        const a = ((c00 >>> 24) & 0xFF) * w00 + ((c10 >>> 24) & 0xFF) * w10 + ((c01 >>> 24) & 0xFF) * w01 + ((c11 >>> 24) & 0xFF) * w11;

        outData[y * finalW + x] = (r | (g << 8) | (b << 16) | (a << 24)) >>> 0;
      }
    }
  }

  outCtx.putImageData(outImgData, 0, 0);

  // Generate SVG
  const dataUrl = outCanvas.toDataURL("image/jpeg", 1.0);
  
  // If we scaled down, the bounding box must remain physically accurate.
  // The viewBox covers the original computed logical dimensions.
  const svgString = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${minX} ${minY} ${outW} ${outH}" width="${outW / ppi}in" height="${outH / ppi}in">
  <image href="${dataUrl}" x="${minX}" y="${minY}" width="${outW}" height="${outH}" />
</svg>`;

  const blob = new Blob([svgString], { type: "image/svg+xml" });
  let newName = fileName;
  if (newName.includes(".")) {
    newName = newName.substring(0, newName.lastIndexOf(".")) + ".svg";
  } else {
    newName += ".svg";
  }

  return new File([blob], newName, { type: "image/svg+xml" });
}

export async function rotateImageBlob(blob: Blob, angle: number): Promise<Blob> {
  const url = URL.createObjectURL(blob);
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = reject;
    i.src = url;
  });
  URL.revokeObjectURL(url);

  const canvas = document.createElement("canvas");
  if (angle === 90 || angle === 270 || angle === -90 || angle === -270) {
    canvas.width = img.height;
    canvas.height = img.width;
  } else {
    canvas.width = img.width;
    canvas.height = img.height;
  }

  const ctx = canvas.getContext("2d")!;
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((angle * Math.PI) / 180);
  ctx.drawImage(img, -img.width / 2, -img.height / 2);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error("Canvas toBlob failed"));
    }, blob.type || "image/jpeg");
  });
}
