/**
 * Browser KeyboardEvent.code → Windows VK code lookup.
 *
 * The browser exposes a `code` string ("KeyP", "Digit3", "F4", "ShiftLeft")
 * that is layout-independent (always identifies the physical key). We translate
 * those into the VK codes used as the source of truth in KEY_MAP.
 *
 * Modifier keys (Control/Shift/Alt/Meta, both sides) are intentionally NOT
 * mapped here — they're tracked as live "held modifier" state in the capture
 * UI, not as base keys.
 */

import type { VKCode } from '../types/keycode';
import {
  MOD_LCTRL,
  MOD_LSHIFT,
  MOD_LALT,
  MOD_LWIN,
  MOD_RCTRL,
  MOD_RSHIFT,
  MOD_RALT,
  MOD_RWIN,
} from '../types/keycode';

export const EVENT_CODE_TO_VK: Record<string, VKCode> = {
  // Letters (A-Z)
  KeyA: 0x41, KeyB: 0x42, KeyC: 0x43, KeyD: 0x44, KeyE: 0x45,
  KeyF: 0x46, KeyG: 0x47, KeyH: 0x48, KeyI: 0x49, KeyJ: 0x4a,
  KeyK: 0x4b, KeyL: 0x4c, KeyM: 0x4d, KeyN: 0x4e, KeyO: 0x4f,
  KeyP: 0x50, KeyQ: 0x51, KeyR: 0x52, KeyS: 0x53, KeyT: 0x54,
  KeyU: 0x55, KeyV: 0x56, KeyW: 0x57, KeyX: 0x58, KeyY: 0x59,
  KeyZ: 0x5a,

  // Top-row digits
  Digit0: 0x30, Digit1: 0x31, Digit2: 0x32, Digit3: 0x33, Digit4: 0x34,
  Digit5: 0x35, Digit6: 0x36, Digit7: 0x37, Digit8: 0x38, Digit9: 0x39,

  // Function row
  F1: 0x70, F2: 0x71, F3: 0x72, F4: 0x73, F5: 0x74, F6: 0x75,
  F7: 0x76, F8: 0x77, F9: 0x78, F10: 0x79, F11: 0x7a, F12: 0x7b,

  // Whitespace & control
  Space: 0x20,
  Enter: 0x0d,
  Tab: 0x09,
  Escape: 0x1b,
  Backspace: 0x08,
  CapsLock: 0x14,

  // Navigation
  Insert: 0x2d,
  Delete: 0x2e,
  Home: 0x24,
  End: 0x23,
  PageUp: 0x21,
  PageDown: 0x22,
  ArrowLeft: 0x25,
  ArrowUp: 0x26,
  ArrowRight: 0x27,
  ArrowDown: 0x28,
  PrintScreen: 0x2c,
  ScrollLock: 0x91,
  Pause: 0x13,

  // OEM / symbols (US layout)
  Semicolon: 0xba,    // ; :
  Equal: 0xbb,        // = +
  Comma: 0xbc,        // , <
  Minus: 0xbd,        // - _
  Period: 0xbe,       // . >
  Slash: 0xbf,        // / ?
  Backquote: 0xc0,    // ` ~
  BracketLeft: 0xdb,  // [ {
  Backslash: 0xdc,    // \ |
  BracketRight: 0xdd, // ] }
  Quote: 0xde,        // ' "
  IntlBackslash: 0xe2,

  // Numpad
  NumLock: 0x90,
  Numpad0: 0x60, Numpad1: 0x61, Numpad2: 0x62, Numpad3: 0x63,
  Numpad4: 0x64, Numpad5: 0x65, Numpad6: 0x66, Numpad7: 0x67,
  Numpad8: 0x68, Numpad9: 0x69,
  NumpadMultiply: 0x6a,
  NumpadAdd: 0x6b,
  NumpadSubtract: 0x6d,
  NumpadDecimal: 0x6e,
  NumpadDivide: 0x6f,
  NumpadEnter: 0xfd,

  // Context menu
  ContextMenu: 0x5d,
};

/** Modifier KeyboardEvent.code values, used to recognize "still building combo" keydowns. */
export const MODIFIER_EVENT_CODES = new Set([
  'ControlLeft', 'ControlRight',
  'ShiftLeft', 'ShiftRight',
  'AltLeft', 'AltRight',
  'MetaLeft', 'MetaRight',
  'OSLeft', 'OSRight',
]);

export function isModifierEventCode(code: string): boolean {
  return MODIFIER_EVENT_CODES.has(code);
}

/**
 * Map a modifier KeyboardEvent.code to its FirmwareCode modifier flag bit.
 * Returns 0 for unknown codes.
 */
export function modifierFlagForEventCode(code: string): number {
  switch (code) {
    case 'ControlLeft':  return MOD_LCTRL;
    case 'ControlRight': return MOD_RCTRL;
    case 'ShiftLeft':    return MOD_LSHIFT;
    case 'ShiftRight':   return MOD_RSHIFT;
    case 'AltLeft':      return MOD_LALT;
    case 'AltRight':     return MOD_RALT;
    // Meta = Cmd on macOS, Win on Windows/Linux. Treat as Win for firmware.
    case 'MetaLeft':
    case 'OSLeft':       return MOD_LWIN;
    case 'MetaRight':
    case 'OSRight':      return MOD_RWIN;
    default:             return 0;
  }
}
