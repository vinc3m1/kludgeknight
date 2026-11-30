import { useState, useEffect } from 'react';
import type { KeyboardDevice } from '../models/KeyboardDevice';
import type { Key } from '../types/keyboard';
import type { ImageManifest } from '../utils/buildImageManifest';
import { getKeyBackgrounds } from '../utils/luminance';
import { firmwareCodeHasModifiers, firmwareCodeToLabel } from '../types/keycode';

interface KeyboardCanvasProps {
  device: KeyboardDevice;
  onKeyClick?: (keyIndex: number) => void;
  selectedKeyIndex?: number;
  imageManifest?: ImageManifest;
}

export function KeyboardCanvas({ device, onKeyClick, selectedKeyIndex, imageManifest }: KeyboardCanvasProps) {
  const [imgWidth, setImgWidth] = useState(0);
  const [imgHeight, setImgHeight] = useState(0);
  const [keyBackgrounds] = useState<Map<number, string>>(() =>
    // Calculate key backgrounds once on mount
    getKeyBackgrounds(device.config.pid, device.config.keys, imageManifest)
  );

  // Load image to get dimensions
  useEffect(() => {
    const img = new Image();
    img.onload = () => {
      setImgWidth(img.width);
      setImgHeight(img.height);
    };
    img.src = device.config.imageUrl;
  }, [device.config.imageUrl]);

  const { config } = device;

  const renderKeyBackground = (key: Key, index: number) => {
    const backgroundColor = keyBackgrounds.get(key.bIndex);
    if (!backgroundColor) return null;

    const [left, top, right, bottom] = key.rect;

    return (
      <rect
        key={`bg-${index}`}
        x={left}
        y={top}
        width={right - left}
        height={bottom - top}
        fill={backgroundColor}
      />
    );
  };

  const renderKey = (key: Key, index: number) => {
    const mapping = device.getMapping(key.bIndex);
    const hasMapping = mapping !== undefined;
    const isCombo = hasMapping && firmwareCodeHasModifiers(mapping);
    const isSelected = selectedKeyIndex === key.bIndex;

    const [left, top, right, bottom] = key.rect;

    const keyClass = isSelected
      ? 'key-selected'
      : isCombo
      ? 'key-remapped-combo'
      : hasMapping
      ? 'key-remapped'
      : 'key-default';

    const tooltip = hasMapping ? firmwareCodeToLabel(mapping) : undefined;
    const width = right - left;
    const height = bottom - top;
    const markerSize = Math.min(width, height) * 0.35;

    return (
      <g
        key={index}
        className="cursor-pointer transition-opacity hover:opacity-80"
        onClick={() => onKeyClick?.(key.bIndex)}
      >
        <rect
          x={left}
          y={top}
          width={width}
          height={height}
          className={keyClass}
        >
          {tooltip && <title>{tooltip}</title>}
        </rect>
        {isCombo && (
          <text
            x={right - markerSize * 0.3}
            y={top + markerSize * 0.9}
            textAnchor="end"
            className="key-combo-marker"
            style={{ fontSize: markerSize, fontWeight: 700, pointerEvents: 'none' }}
          >
            +
          </text>
        )}
      </g>
    );
  };

  if (!imgWidth || !imgHeight) {
    return <div className="flex items-center justify-center h-64 border border-border rounded bg-muted">
      <p className="text-muted-foreground">Loading keyboard...</p>
    </div>;
  }

  return (
    <div className="border border-border rounded p-4 bg-card keyboard-canvas">
      <style>{`
        .keyboard-canvas {
          --key-default-fill: rgba(243, 244, 246, 0.3);
          --key-default-stroke: #9ca3af;
          --key-remapped-fill: rgba(187, 247, 208, 0.5);
          --key-remapped-stroke: #4ade80;
          --key-remapped-combo-fill: rgba(253, 224, 71, 0.55);
          --key-remapped-combo-stroke: #ca8a04;
          --key-selected-fill: rgba(59, 130, 246, 0.5);
          --key-selected-stroke: #2563eb;
          --key-combo-marker-color: #92400e;
        }
        .dark .keyboard-canvas {
          --key-default-fill: rgba(243, 244, 246, 0.3);
          --key-default-stroke: #9ca3af;
          --key-remapped-fill: rgba(74, 222, 128, 0.4);
          --key-remapped-stroke: #4ade80;
          --key-remapped-combo-fill: rgba(250, 204, 21, 0.45);
          --key-remapped-combo-stroke: #facc15;
          --key-selected-fill: rgba(59, 130, 246, 0.5);
          --key-selected-stroke: #2563eb;
          --key-combo-marker-color: #fde68a;
        }
        .key-default {
          fill: var(--key-default-fill);
          stroke: var(--key-default-stroke);
          stroke-width: 1;
        }
        .key-remapped {
          fill: var(--key-remapped-fill);
          stroke: var(--key-remapped-stroke);
          stroke-width: 1;
        }
        .key-remapped-combo {
          fill: var(--key-remapped-combo-fill);
          stroke: var(--key-remapped-combo-stroke);
          stroke-width: 1.5;
        }
        .key-selected {
          fill: var(--key-selected-fill);
          stroke: var(--key-selected-stroke);
          stroke-width: 1;
        }
        .key-combo-marker {
          fill: var(--key-combo-marker-color);
        }
        .legend-default {
          background-color: var(--key-default-fill);
          border-color: var(--key-default-stroke);
        }
        .legend-remapped {
          background-color: var(--key-remapped-fill);
          border-color: var(--key-remapped-stroke);
        }
        .legend-remapped-combo {
          background-color: var(--key-remapped-combo-fill);
          border-color: var(--key-remapped-combo-stroke);
        }
        .legend-selected {
          background-color: var(--key-selected-fill);
          border-color: var(--key-selected-stroke);
        }
      `}</style>
      <svg
        viewBox={`0 0 ${imgWidth} ${imgHeight}`}
        className="w-full h-auto"
        style={{ maxHeight: '400px' }}
      >
        {/* Render background rectangles behind keyboard image */}
        {config.keys.map((key, index) => renderKeyBackground(key, index))}
        <image
          href={config.imageUrl}
          x="0"
          y="0"
          width={imgWidth}
          height={imgHeight}
          className="dark:opacity-80"
        />
        {/* Render key overlays on top */}
        {config.keys.map((key, index) => renderKey(key, index))}
      </svg>

      <div className="mt-4 flex gap-4 text-sm text-card-foreground">
        <div className="flex items-center gap-2">
          <div className="w-4 h-4 border legend-default"></div>
          <span>Default</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-4 h-4 border legend-remapped"></div>
          <span>Remapped</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-4 h-4 border legend-remapped-combo"></div>
          <span>Combo (+)</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-4 h-4 border legend-selected"></div>
          <span>Selected</span>
        </div>
      </div>
    </div>
  );
}
