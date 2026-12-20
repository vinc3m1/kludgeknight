import type { FirmwareCode } from '../types/keycode';
import type { StandardLightingSettings } from './LightingCodec';

/**
 * Encodes/decodes the protocol used by newer RK keyboards such as the RK-S70
 * (PID 0x0220). These have no 0x0a feature report; they are configured through
 * a vendor-defined collection (usage page 0xff00) with 519-byte feature
 * reports (ID 0x09). See docs/vendor-protocol.md.
 *
 * Packet layout:
 *   [0] command  [1] value  [2] reserved  [3] packet count  [4] packet index
 *   [5..6] payload length (little-endian)  [7..518] payload
 */
export class VendorCodec {
  static readonly REPORT_ID = 0x09;
  static readonly PACKET_SIZE = 519;
  private static readonly HEADER_SIZE = 7;

  static readonly SET_KEY_MATRIX = 0x01;
  static readonly SET_CONFIG = 0x03;
  static readonly GET_KEY_MATRIX = 0x81;
  static readonly GET_CONFIG = 0x83;

  /** Key tables: the keyboard keeps separate key maps for Windows and Mac mode */
  static readonly WIN_TABLE = 0;
  static readonly MAC_TABLE = 1;

  /** 126 key slots (6 rows x 21 columns), 4 bytes each. Slot index = bIndex. */
  static readonly MATRIX_SLOTS = 126;
  static readonly MATRIX_SIZE = 126 * 4;

  /** Config payload. The keyboard only returns the first 40 of 41 bytes. */
  static readonly CONFIG_SIZE = 41;
  static readonly CONFIG_MIN_SIZE = 37;

  // Config byte offsets
  private static readonly LED_MODE = 2;
  private static readonly LED_SPEED = 4;
  private static readonly LED_BRIGHTNESS = 5;
  private static readonly LED_COLOR_INDEX = 16; // 0 = use RGB below, 8 = multicolor
  private static readonly LED_RED = 17;
  private static readonly LED_GREEN = 18;
  private static readonly LED_BLUE = 19;
  private static readonly MULTICOLOR = 8;

  /** Config bytes that a lighting change sets */
  static readonly LIGHTING_BYTES = [2, 4, 5, 16, 17, 18, 19];

  /**
   * Build a single packet. Every payload in this protocol fits in one packet.
   * For a read request, pass no payload and the number of bytes expected back.
   */
  static encodePacket(
    command: number,
    value: number,
    payload?: Uint8Array,
    expectedLength = 0
  ): Uint8Array<ArrayBuffer> {
    const packet = new Uint8Array(this.PACKET_SIZE);
    const length = payload ? payload.length : expectedLength;

    packet[0] = command;
    packet[1] = value;
    packet[3] = 1; // packet count
    packet[4] = 0; // packet index
    packet[5] = length & 0xff;
    packet[6] = (length >> 8) & 0xff;
    if (payload) {
      packet.set(payload, this.HEADER_SIZE);
    }

    return packet;
  }

  /**
   * Extract the payload from a receiveFeatureReport() result.
   * Returns null if the reply is not for the given command.
   */
  static decodeReply(data: Uint8Array, command: number, value: number): Uint8Array | null {
    // Chrome includes the report ID as the first byte
    const start = data[0] === this.REPORT_ID ? 1 : 0;
    const header = data.subarray(start, start + this.HEADER_SIZE);

    if (header.length < this.HEADER_SIZE || header[0] !== command || header[1] !== value) {
      return null;
    }

    const length = header[5] | (header[6] << 8);
    const payloadStart = start + this.HEADER_SIZE;
    return data.slice(payloadStart, payloadStart + length);
  }

  /**
   * Convert a Kludge Knight firmware code to this protocol's key code.
   * Key codes are [type][modifier flags][code high][code low]:
   *   A          0x0400      -> 0x00000004
   *   Ctrl+C     0x010600    -> 0x00010006
   *   Volume Up  0x010000e9  -> 0x010000e9 (media codes are unchanged)
   *   Fn         0xb000      -> 0x0d000000
   */
  static toKeyCode(fwCode: FirmwareCode): number {
    if (fwCode >= 0x01000000) {
      return fwCode;
    }
    if (fwCode === 0xb000) {
      return 0x0d000000;
    }
    const modifiers = (fwCode >> 16) & 0xff;
    const hidCode = (fwCode >> 8) & 0xff;
    return (modifiers << 16) | hidCode;
  }

  /**
   * Default key code for a key in the given table.
   * The keyboard handles Fn itself, so the Fn key's own slot is 0.
   * The Mac table uses Cmd for shortcuts, swaps Win/Alt, and maps Right Alt to Right Cmd.
   */
  static defaultKeyCode(defaultFw: FirmwareCode, table: number): number {
    if (defaultFw === 0xb000) {
      return 0;
    }

    const code = this.toKeyCode(defaultFw);
    if (table !== this.MAC_TABLE || code >= 0x01000000) {
      return code;
    }

    const CTRL = 0x01, ALT = 0x04, WIN = 0x08, RIGHT_ALT = 0x40, RIGHT_WIN = 0x80;
    const modifiers = (code >> 16) & 0xff;
    const hidCode = code & 0xffff;

    if (hidCode !== 0) {
      // Shortcut such as Ctrl+C becomes Cmd+C
      return modifiers & CTRL ? (((modifiers & ~CTRL) | WIN) << 16) | hidCode : code;
    }
    if (modifiers === WIN) return ALT << 16;
    if (modifiers === ALT) return WIN << 16;
    if (modifiers === RIGHT_ALT) return RIGHT_WIN << 16;
    return code;
  }

  /**
   * Build a key table from the keyboard's current table.
   * Known keys get their custom mapping or default; other slots are left unchanged.
   */
  static buildMatrix(
    current: number[],
    keys: { bIndex: number; defaultFw: FirmwareCode }[],
    mappings: Map<number, FirmwareCode>,
    table: number
  ): number[] {
    const matrix = [...current];

    for (const key of keys) {
      const custom = mappings.get(key.bIndex);
      matrix[key.bIndex] = custom !== undefined
        ? this.toKeyCode(custom)
        : this.defaultKeyCode(key.defaultFw, table);
    }

    return matrix;
  }

  /** Key table bytes (big-endian, 4 bytes per slot) to key codes */
  static decodeMatrix(bytes: Uint8Array): number[] {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const matrix: number[] = [];
    for (let i = 0; i < this.MATRIX_SLOTS; i++) {
      matrix.push(view.getUint32(i * 4));
    }
    return matrix;
  }

  /** Key codes to key table bytes */
  static encodeMatrix(matrix: number[]): Uint8Array {
    const bytes = new Uint8Array(this.MATRIX_SIZE);
    const view = new DataView(bytes.buffer);
    for (let i = 0; i < this.MATRIX_SLOTS; i++) {
      view.setUint32(i * 4, matrix[i] ?? 0);
    }
    return bytes;
  }

  /**
   * Apply lighting settings to the keyboard's current config.
   * Mode numbers match the LedOpt numbers in KB.ini.
   * All other settings (Win/Mac mode, sleep timer, locks) are kept.
   */
  static applyLighting(config: Uint8Array, settings: StandardLightingSettings): Uint8Array {
    const clamp = (value: number) => Math.min(4, Math.max(0, value));
    const result = new Uint8Array(this.CONFIG_SIZE);
    result.set(config.subarray(0, this.CONFIG_SIZE));

    result[this.LED_MODE] = settings.modeIndex;
    result[this.LED_SPEED] = clamp(settings.speed - 1);           // UI 1-5, keyboard 0-4
    result[this.LED_BRIGHTNESS] = clamp(settings.brightness - 1); // UI 0-5, keyboard 0-4

    if (settings.randomColor) {
      result[this.LED_COLOR_INDEX] = this.MULTICOLOR;
    } else {
      result[this.LED_COLOR_INDEX] = 0;
      result[this.LED_RED] = settings.color.r;
      result[this.LED_GREEN] = settings.color.g;
      result[this.LED_BLUE] = settings.color.b;
    }

    return result;
  }
}
