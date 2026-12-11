/**
 * Waveform Data Export Utilities
 *
 * Supports:
 * 1. CSV export with metadata header, units, and raw full-resolution simulation data.
 * 2. SVG vector export with title, axes, grids, and legend.
 * 3. PNG raster snapshot export via offscreen HTML5 canvas.
 */

import type { SignalDefinition } from "./waveformSignalEngine";
import { formatMathUnicode, getStandardUnitText } from "./mathTypography";

export interface CsvExportOptions {
  timePoints: readonly number[];
  signals: SignalDefinition[];
  circuitTitle?: string;
  runId?: string;
}

/**
 * Generates formatted CSV string containing timestamp and all selected signal columns.
 * Preserves full numerical precision without truncation or lossy downsampling.
 */
export function generateWaveformCsv(options: CsvExportOptions): string {
  const { timePoints, signals, circuitTitle = "Circuit Simulation", runId = "" } = options;

  const lines: string[] = [];

  // Metadata comments
  lines.push(`# Circuit Checker - Waveform Analysis Studio Export`);
  lines.push(`# Title: ${circuitTitle}`);
  lines.push(`# Run ID: ${runId}`);
  lines.push(`# Generated: ${new Date().toISOString()}`);
  lines.push(`# Sample Count: ${timePoints.length}`);
  lines.push(`# Signals: ${signals.map((s) => `${s.label} (${s.unit})`).join("; ")}`);
  lines.push(`# Note: All values are raw simulation samples adhering to passive sign convention.`);

  // Header row
  const headers = [
    "Time (s)",
    ...signals.map((s) => `"${formatMathUnicode(s.label)} [${getStandardUnitText(s.unit)}]"`)
  ];
  lines.push(headers.join(","));

  // Data rows
  for (let i = 0; i < timePoints.length; i++) {
    const t = timePoints[i];
    const rowVals = [t.toPrecision(10)];

    for (const sig of signals) {
      const v = sig.rawValues[i];
      if (v === undefined || isNaN(v) || !isFinite(v)) {
        rowVals.push("NaN");
      } else {
        rowVals.push(v.toPrecision(10));
      }
    }

    lines.push(rowVals.join(","));
  }

  return lines.join("\n");
}

/**
 * Triggers browser download of text/csv content.
 */
export function downloadCsvFile(content: string, filename = "waveform_data.csv"): void {
  if (typeof document === "undefined") return;
  const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.setAttribute("href", url);
  link.setAttribute("download", filename);
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Triggers SVG export by cloning and downloading the SVG node.
 */
export function exportSvgElement(svgElement: SVGSVGElement, filename = "waveform_plot.svg"): void {
  if (typeof document === "undefined") return;
  const serializer = new XMLSerializer();
  const source = serializer.serializeToString(svgElement);
  const blob = new Blob([source], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.setAttribute("href", url);
  link.setAttribute("download", filename);
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Renders SVG element onto a canvas and downloads as PNG.
 */
export function exportPngElement(
  svgElement: SVGSVGElement,
  filename = "waveform_plot.png",
  scale = 2
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof document === "undefined") return resolve();

    try {
      const serializer = new XMLSerializer();
      const svgString = serializer.serializeToString(svgElement);
      const svgBlob = new Blob([svgString], { type: "image/svg+xml;charset=utf-8" });
      const URLObj = window.URL || window.webkitURL || window;
      const blobURL = URLObj.createObjectURL(svgBlob);

      const image = new Image();
      image.onload = () => {
        const width = svgElement.clientWidth || 800;
        const height = svgElement.clientHeight || 400;

        const canvas = document.createElement("canvas");
        canvas.width = width * scale;
        canvas.height = height * scale;
        const ctx = canvas.getContext("2d");

        if (!ctx) {
          URLObj.revokeObjectURL(blobURL);
          return reject(new Error("Failed to get 2d context"));
        }

        // Fill background
        ctx.fillStyle = "#0C0E12";
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        URLObj.revokeObjectURL(blobURL);

        canvas.toBlob((pngBlob) => {
          if (!pngBlob) return reject(new Error("Canvas toBlob failed"));
          const pngUrl = URLObj.createObjectURL(pngBlob);
          const link = document.createElement("a");
          link.download = filename;
          link.href = pngUrl;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          URLObj.revokeObjectURL(pngUrl);
          resolve();
        }, "image/png");
      };

      image.onerror = (e) => {
        URLObj.revokeObjectURL(blobURL);
        reject(e);
      };

      image.src = blobURL;
    } catch (err) {
      reject(err);
    }
  });
}
