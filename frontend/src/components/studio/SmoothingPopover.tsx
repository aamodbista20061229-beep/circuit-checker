import React from "react";
import type { SmoothingConfig, SmoothingMethod } from "../../utils/waveformSignalEngine";

export interface SmoothingPopoverProps {
  isOpen: boolean;
  onClose: () => void;
  config: SmoothingConfig;
  onChangeConfig: (newConfig: SmoothingConfig) => void;
  className?: string;
}

export const SmoothingPopover: React.FC<SmoothingPopoverProps> = ({
  isOpen,
  onClose,
  config,
  onChangeConfig,
  className = "",
}) => {
  if (!isOpen) return null;

  const handleToggle = (enabled: boolean) => {
    onChangeConfig({ ...config, enabled });
  };

  const handleMethodChange = (method: SmoothingMethod) => {
    onChangeConfig({ ...config, method });
  };

  const handleWindowChange = (windowSize: number) => {
    onChangeConfig({ ...config, windowSize });
  };

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs select-none ${className}`}
      onClick={onClose}
    >
      <div
        className="w-84 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-xl text-[var(--text-primary)] text-xs flex flex-col gap-3"
        onClick={(e) => e.stopPropagation()}
        data-testid="smoothing-popover"
      >
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-[13px]">Display Smoothing</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-[var(--text-muted)] hover:text-[var(--text-primary)] text-sm px-1"
          >
            ✕
          </button>
        </div>

        {/* Enable / Disable toggle */}
        <div className="flex items-center justify-between py-1">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">
            Enable Display Smoothing
          </span>
          <label className="relative inline-flex items-center cursor-pointer">
            <input
              type="checkbox"
              checked={config.enabled}
              onChange={(e) => handleToggle(e.target.checked)}
              className="sr-only peer"
              data-testid="smoothing-enable-toggle"
            />
            <div className="w-8 h-4 bg-[var(--bg-inset)] peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-3 after:w-3.5 after:transition-all peer-checked:bg-[var(--accent-primary)]" />
          </label>
        </div>

        {/* Smoothing Algorithm */}
        <div className="flex flex-col gap-1">
          <label className="text-[10.5px] font-medium text-[var(--text-muted)]">
            Smoothing Algorithm
          </label>
          <select
            value={config.method}
            disabled={!config.enabled}
            onChange={(e) => handleMethodChange(e.target.value as SmoothingMethod)}
            className="h-7 px-2 text-[11px] rounded bg-[var(--bg-inset)] border border-[var(--border-subtle)] text-[var(--text-primary)] disabled:opacity-50 focus:outline-none focus:border-[var(--accent-primary)] cursor-pointer"
          >
            <option value="moving_average">Moving Average (Uniform Window)</option>
            <option value="gaussian">Gaussian Kernel (Edge Preserving)</option>
            <option value="savitzky_golay">Savitzky-Golay (Polynomial Local Fit)</option>
          </select>
        </div>

        {/* Filter Span / Window Size */}
        {config.method !== "savitzky_golay" && (
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-[10.5px] text-[var(--text-muted)]">
              <span>Filter Span (Samples)</span>
              <span className="font-mono text-[var(--accent-primary)] font-semibold">
                {config.windowSize} points
              </span>
            </div>
            <input
              type="range"
              min="3"
              max="21"
              step="2"
              value={config.windowSize}
              disabled={!config.enabled}
              onChange={(e) => handleWindowChange(parseInt(e.target.value, 10))}
              className="w-full accent-[var(--accent-primary)] disabled:opacity-50 cursor-pointer"
            />
            <div className="flex justify-between text-[9px] font-mono text-[var(--text-muted)]">
              <span>3 (Subtle)</span>
              <span>11</span>
              <span>21 (Heavy)</span>
            </div>
          </div>
        )}

        {/* Physics & Invariance Notice */}
        <div className="rounded-lg bg-[var(--bg-inset)] p-2.5 border border-[var(--border-subtle)] text-[10px] text-[var(--text-muted)] leading-relaxed">
          <p className="font-semibold text-[var(--text-secondary)] mb-1">
            ℹ Engineering Integrity Notice
          </p>
          <p>
            Smoothing modifies only the graphical display curves. The raw simulation samples
            remain immutable and are strictly used for all cursor readouts, slopes, RMS, and
            engineering measurements.
          </p>
        </div>

        {/* Actions */}
        <div className="flex justify-end pt-1">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1 rounded text-[11px] font-medium bg-[var(--accent-primary)] text-black hover:opacity-90 transition-opacity"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
