/**
 * Tests for the vendor protocol codec, using data read from a factory RK-S70
 * (PID 0x0220, firmware 2217)
 */
import { test, expect, describe } from 'bun:test';
import { readFileSync } from 'fs';
import { VendorCodec } from './VendorCodec';
import { KEY_MAP } from '../types/keycode';

// Key table read from the keyboard (Windows table), slots 0-101; slots 102-125 are 0
const WIN_MATRIX = [
  '0', '10004', '10006', '10019', '1001b', '10016', '0', '29', '2b', '39', '20000', '10000',
  '0', '1e', '14', '4', '1d', '80000', '0', '1f', '1a', '16', '1b', '40000',
  '0', '20', '8', '7', '6', '0', '0', '21', '15', '9', '19', '2c',
  '0', '22', '17', 'a', '5', '0', '0', '23', '0', '0', '64', '0',
  '0', '0', '1c', 'b', '11', '2c', '0', '24', '18', 'd', '10', '0',
  '0', '25', 'c', 'e', '36', '400000', '0', '26', '12', 'f', '37', '0',
  '0', '27', '13', '33', '38', '100000', '0', '2d', '2f', '34', '0', '0',
  '0', '2e', '30', '32', '200000', '50', '0', '2a', '31', '28', '52', '51',
  '0', '35', '4c', '4b', '4e', '4f',
].map(hex => parseInt(hex, 16)).concat(new Array(24).fill(0));

// Slots where the keyboard's Mac table differs from its Windows table
const MAC_DIFFERENCES: [number, number][] = [
  [1, 0x80004], [2, 0x80006], [3, 0x80019], [4, 0x8001b], [5, 0x80016], // Cmd shortcuts
  [17, 0x40000], [23, 0x80000], // Win and Alt swapped
  [65, 0x800000], // Right Alt -> Right Cmd
];

// Config read from the keyboard: the reply has 40 of the 41 bytes
const CONFIG = new Uint8Array([
  0, 3, 1, 1, 0, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 8, 0, 0, 0,
  1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 34, 23, 0, 0, 0,
]);

// Keys from public/rk/Dev/0220/KB.ini
function loadKeys(): { bIndex: number; defaultFw: number }[] {
  const ini = readFileSync(new URL('../../public/rk/Dev/0220/KB.ini', import.meta.url), 'utf-8');
  return [...ini.matchAll(/^K\d+=(.*)$/gm)].map(match => {
    const parts = match[1].split(',').map(part => part.trim());
    return { bIndex: parseInt(parts[7]), defaultFw: KEY_MAP[parseInt(parts[5], 16)]?.fw ?? 0 };
  });
}

describe('packets', () => {
  test('read request', () => {
    const packet = VendorCodec.encodePacket(VendorCodec.GET_KEY_MATRIX, VendorCodec.MAC_TABLE, undefined, 504);
    expect(packet.length).toBe(519);
    expect(Array.from(packet.subarray(0, 7))).toEqual([0x81, 1, 0, 1, 0, 0xf8, 0x01]);
  });

  test('write with payload', () => {
    const packet = VendorCodec.encodePacket(VendorCodec.SET_CONFIG, 0, CONFIG);
    expect(Array.from(packet.subarray(0, 7))).toEqual([0x03, 0, 0, 1, 0, 40, 0]);
    expect(packet[7 + 35]).toBe(34);
  });

  test('decodes a reply that starts with the report ID', () => {
    // As returned by Chrome: 48 bytes, although the header says 41
    const reply = new Uint8Array([0x09, 0x83, 0, 0, 1, 0, 41, 0, ...CONFIG]);
    const payload = VendorCodec.decodeReply(reply, VendorCodec.GET_CONFIG, 0);
    expect(payload?.length).toBe(40);
    expect(payload?.[36]).toBe(23);
  });

  test('ignores a reply for another command or table', () => {
    const reply = new Uint8Array([0x81, 1, 0, 1, 0, 4, 0, 1, 2, 3, 4]);
    expect(VendorCodec.decodeReply(reply, VendorCodec.GET_KEY_MATRIX, 1)?.length).toBe(4);
    expect(VendorCodec.decodeReply(reply, VendorCodec.GET_KEY_MATRIX, 0)).toBeNull();
    expect(VendorCodec.decodeReply(reply, VendorCodec.GET_CONFIG, 1)).toBeNull();
  });
});

describe('key codes', () => {
  test('converts firmware codes', () => {
    expect(VendorCodec.toKeyCode(0x0400)).toBe(0x04); // A
    expect(VendorCodec.toKeyCode(0x010000)).toBe(0x010000); // Left Ctrl
    expect(VendorCodec.toKeyCode(0x010600)).toBe(0x010006); // Ctrl+C
    expect(VendorCodec.toKeyCode(0x010000e9)).toBe(0x010000e9); // Volume Up
    expect(VendorCodec.toKeyCode(0xb000)).toBe(0x0d000000); // Fn
  });

  test('defaults match the keyboard\'s Windows table', () => {
    const keys = loadKeys();
    expect(keys.length).toBe(74);
    for (const key of keys) {
      expect(VendorCodec.defaultKeyCode(key.defaultFw, VendorCodec.WIN_TABLE)).toBe(WIN_MATRIX[key.bIndex]);
    }
  });

  test('defaults match the keyboard\'s Mac table', () => {
    const macMatrix = [...WIN_MATRIX];
    for (const [slot, code] of MAC_DIFFERENCES) {
      macMatrix[slot] = code;
    }
    for (const key of loadKeys()) {
      expect(VendorCodec.defaultKeyCode(key.defaultFw, VendorCodec.MAC_TABLE)).toBe(macMatrix[key.bIndex]);
    }
  });
});

describe('key table', () => {
  test('resetting all keys reproduces the factory table', () => {
    const matrix = VendorCodec.buildMatrix(WIN_MATRIX, loadKeys(), new Map(), VendorCodec.WIN_TABLE);
    expect(matrix).toEqual(WIN_MATRIX);
  });

  test('a mapping changes only its own slot', () => {
    const current = [...WIN_MATRIX];
    current[87] = 0x32; // slot not used by this layout is kept

    const matrix = VendorCodec.buildMatrix(current, loadKeys(), new Map([[1, 0x010000e9]]), VendorCodec.WIN_TABLE);

    expect(matrix[1]).toBe(0x010000e9);
    expect(matrix[87]).toBe(0x32);
    expect(matrix.filter((code, i) => code !== current[i]).length).toBe(1);
  });

  test('encodes big-endian and decodes back', () => {
    const bytes = VendorCodec.encodeMatrix(WIN_MATRIX);
    expect(bytes.length).toBe(504);
    expect(Array.from(bytes.subarray(4, 8))).toEqual([0x00, 0x01, 0x00, 0x04]); // Ctrl+A
    expect(VendorCodec.decodeMatrix(bytes)).toEqual(WIN_MATRIX);
  });
});

describe('lighting', () => {
  test('sets mode, speed, brightness and color, keeping other settings', () => {
    const config = VendorCodec.applyLighting(CONFIG, {
      modeIndex: 17,
      speed: 3,
      brightness: 5,
      color: { r: 10, g: 20, b: 30 },
      randomColor: false,
      sleep: 2,
    });

    expect(Array.from(config.subarray(0, 6))).toEqual([0, 3, 17, 1, 2, 4]);
    expect(Array.from(config.subarray(16, 21))).toEqual([0, 10, 20, 30, 1]);
    expect(config[35]).toBe(34);
  });

  test('random color uses the multicolor setting', () => {
    const config = VendorCodec.applyLighting(CONFIG, {
      modeIndex: 1,
      speed: 1,
      brightness: 0,
      color: { r: 1, g: 2, b: 3 },
      randomColor: true,
      sleep: 5,
    });

    expect(config[16]).toBe(8);
    expect(Array.from(config.subarray(17, 20))).toEqual([0, 0, 0]);
  });
});
