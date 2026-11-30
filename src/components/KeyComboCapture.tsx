import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  combineModifiersAndKey,
  firmwareCodeToLabel,
  vkToFirmwareCode,
  type FirmwareCode,
} from '../types/keycode';
import {
  EVENT_CODE_TO_VK,
  isModifierEventCode,
  modifierFlagForEventCode,
} from '../utils/eventCodeToVk';

interface KeyComboCaptureProps {
  initialValue?: FirmwareCode;
  onChange: (fw: FirmwareCode) => void;
}

type CaptureState =
  | { kind: 'idle'; held: number }
  | { kind: 'listening'; held: number }
  | { kind: 'captured'; fw: FirmwareCode };

/**
 * "Listen" capture for multi-key remap targets.
 *
 * Flow: user clicks Listen → presses combo on physical keyboard → we capture
 * the modifier state at the moment a non-modifier key is pressed and combine
 * everything into a single FirmwareCode.
 *
 * Notes:
 * - We use event.code (layout-independent) rather than event.key, because the
 *   firmware speaks in physical key positions.
 * - preventDefault() blocks most browser shortcuts during listening, but a few
 *   (Ctrl+T, Ctrl+W, F11, Cmd+Q on macOS) are intercepted by the OS/browser
 *   above us and cannot be captured. The hint text below mentions this.
 */
export function KeyComboCapture({ initialValue, onChange }: KeyComboCaptureProps) {
  const [state, setState] = useState<CaptureState>(
    initialValue !== undefined
      ? { kind: 'captured', fw: initialValue }
      : { kind: 'idle', held: 0 }
  );
  const containerRef = useRef<HTMLDivElement>(null);

  // Sync incoming initialValue (e.g. when parent clears selectedTargetKey
  // after a successful Apply).
  useEffect(() => {
    if (initialValue === undefined) {
      setState(prev => (prev.kind === 'captured' ? { kind: 'idle', held: 0 } : prev));
    } else {
      setState(prev => (prev.kind === 'captured' && prev.fw === initialValue ? prev : { kind: 'captured', fw: initialValue }));
    }
  }, [initialValue]);

  const startListening = () => {
    setState({ kind: 'listening', held: 0 });
    // Grab focus so window-level keydown lands here. Using the container's
    // tabIndex + focus is enough; we also attach a window listener while
    // listening so combos that the browser would otherwise route elsewhere
    // still reach us.
    queueMicrotask(() => containerRef.current?.focus());
  };

  useEffect(() => {
    if (state.kind !== 'listening') return;

    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (isModifierEventCode(e.code)) {
        const flag = modifierFlagForEventCode(e.code);
        setState(prev =>
          prev.kind === 'listening' ? { ...prev, held: prev.held | flag } : prev
        );
        return;
      }

      const vk = EVENT_CODE_TO_VK[e.code];
      if (vk == null) return; // unknown key, ignore (user can re-record)

      const baseFw = vkToFirmwareCode(vk);
      if (baseFw == null) return;

      setState(prev => {
        const heldNow = prev.kind === 'listening' ? prev.held : 0;
        const fw = combineModifiersAndKey(heldNow, baseFw);
        onChange(fw);
        return { kind: 'captured', fw };
      });
    };

    const onKeyUp = (e: KeyboardEvent) => {
      // Release tracked modifier as the user lifts it, so re-recording starts clean.
      if (isModifierEventCode(e.code)) {
        const flag = modifierFlagForEventCode(e.code);
        setState(prev =>
          prev.kind === 'listening' ? { ...prev, held: prev.held & ~flag } : prev
        );
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
    };
  }, [state.kind, onChange]);

  const previewLabel = (() => {
    if (state.kind === 'captured') return firmwareCodeToLabel(state.fw);
    if (state.kind === 'listening') {
      if (state.held === 0) return 'Press your combo…';
      // Show modifier-only preview while user is still holding modifiers
      // and hasn't pressed the base key yet.
      return firmwareCodeToLabel(state.held) + '+…';
    }
    return 'No combo recorded';
  })();

  return (
    <div
      ref={containerRef}
      tabIndex={-1}
      className="flex flex-col gap-2 outline-none"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant={state.kind === 'listening' ? 'destructive' : 'default'}
          onClick={state.kind === 'listening' ? () => setState({ kind: 'idle', held: 0 }) : startListening}
        >
          {state.kind === 'listening' ? 'Stop Listening' : state.kind === 'captured' ? 'Re-record' : 'Listen'}
        </Button>
        <Badge
          variant={state.kind === 'captured' ? 'default' : 'outline'}
          className="font-mono text-base px-3 py-1"
        >
          {previewLabel}
        </Badge>
      </div>
      <p className="text-xs text-muted-foreground">
        Click Listen, then press your combo (e.g. Ctrl+Shift+Alt+P). Some
        OS-level shortcuts (Ctrl+T, F11, Cmd+Q) cannot be captured by the
        browser — pick a different combo if yours doesn't appear.
      </p>
    </div>
  );
}
