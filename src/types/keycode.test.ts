import { describe, expect, test } from 'bun:test';
import {
  parseVK,
  combineModifiersAndKey,
  firmwareCodeToParts,
  firmwareCodeToLabel,
  firmwareCodeBaseLabel,
  firmwareCodeHasModifiers,
  KEY_MAP,
  MOD_LCTRL,
  MOD_LSHIFT,
  MOD_LALT,
  MOD_LWIN,
  MOD_RCTRL,
  MOD_RSHIFT,
} from './keycode';

describe('parseVK', () => {
  test('uses nonzero firmware fallback from KB.ini placeholder keys', () => {
    const keyInfo = parseVK('0x01', '0x06000100');

    expect(keyInfo).toBeDefined();
    expect(keyInfo?.fw).toBe(0x06000100);
  });

  test('still skips placeholder keys when no firmware fallback exists', () => {
    expect(parseVK('0x01', '0x00')).toBeUndefined();
  });
});

describe('combineModifiersAndKey', () => {
  test('Ctrl+Shift+Alt+P encodes to 0x071300', () => {
    const fw = combineModifiersAndKey(MOD_LCTRL | MOD_LSHIFT | MOD_LALT, KEY_MAP[0x50].fw);
    expect(fw).toBe(0x071300);
  });

  test('no modifiers passes the base key through', () => {
    expect(combineModifiersAndKey(0, KEY_MAP[0x41].fw)).toBe(0x0400);
  });

  test('right and left modifiers OR independently', () => {
    const fw = combineModifiersAndKey(MOD_RCTRL | MOD_LSHIFT, KEY_MAP[0x41].fw);
    expect(fw).toBe(0x120400);
  });

  test('ignores stray bits outside MOD_MASK', () => {
    expect(combineModifiersAndKey(0xff000000 | MOD_LCTRL, KEY_MAP[0x41].fw)).toBe(0x010400);
  });
});

describe('firmwareCodeToParts', () => {
  test('decodes Ctrl+Shift+Alt+P', () => {
    const parts = firmwareCodeToParts(0x071300);
    expect(parts.modifiers).toBe(MOD_LCTRL | MOD_LSHIFT | MOD_LALT);
    expect(parts.hidCode).toBe(0x13);
    expect(parts.baseFw).toBe(0x1300);
    expect(parts.hasModifiers).toBe(true);
  });

  test('decodes plain key (no modifiers)', () => {
    const parts = firmwareCodeToParts(0x0400);
    expect(parts.hasModifiers).toBe(false);
    expect(parts.modifiers).toBe(0);
    expect(parts.baseFw).toBe(0x0400);
  });
});

describe('firmwareCodeToLabel', () => {
  test('round-trips simple keys', () => {
    expect(firmwareCodeToLabel(0x0400)).toBe('A');
    expect(firmwareCodeToLabel(0x1300)).toBe('P');
  });

  test('preserves exact KEY_MAP matches over decomposition', () => {
    // Fn = 0xb000 — high byte 0xb0 falls into the modifier byte range,
    // but it is a sentinel value, not a real modifier combo.
    expect(firmwareCodeToLabel(0xb000)).toBe('Fn');
    // Macro key Ctrl+A is 0x010400 — already in KEY_MAP, label preserved.
    expect(firmwareCodeToLabel(0x010400)).toBe('Select All (Ctrl+A)');
  });

  test('renders combos with + separator', () => {
    expect(firmwareCodeToLabel(0x071300)).toBe('Ctrl+Shift+Alt+P');
  });

  test('distinguishes left vs right modifiers', () => {
    const fw = combineModifiersAndKey(MOD_RCTRL, KEY_MAP[0x41].fw);
    expect(firmwareCodeToLabel(fw)).toBe('RCtrl+A');
  });

  test('handles Win modifier', () => {
    const fw = combineModifiersAndKey(MOD_LWIN, KEY_MAP[0x4C].fw);
    expect(firmwareCodeToLabel(fw)).toBe('Win+L');
  });

  test('falls back to hex for unknown codes', () => {
    expect(firmwareCodeToLabel(0x00ee00)).toMatch(/^0x/);
  });
});

describe('firmwareCodeBaseLabel and firmwareCodeHasModifiers', () => {
  test('hasModifiers detects modifier bits', () => {
    expect(firmwareCodeHasModifiers(0x0400)).toBe(false);
    expect(firmwareCodeHasModifiers(0x010400)).toBe(true);
  });

  test('baseLabel returns just base for combos', () => {
    const fw = combineModifiersAndKey(MOD_LCTRL | MOD_RSHIFT, KEY_MAP[0x50].fw);
    expect(firmwareCodeBaseLabel(fw)).toBe('P');
  });

  test('baseLabel returns full label for plain keys', () => {
    expect(firmwareCodeBaseLabel(0x0400)).toBe('A');
  });

  test('baseLabel handles pure-modifier remap (no base)', () => {
    // Left Shift alone has fw 0x020000 with no base byte set.
    expect(firmwareCodeBaseLabel(0x020000)).toBe('Left Shift');
  });
});
