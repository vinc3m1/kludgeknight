import type { KeyboardConfig } from '../types/keyboard';
import type { FirmwareCode } from '../types/keycode';
import type { StandardLightingSettings } from './LightingCodec';
import type { KeyboardTranslator } from './ProtocolTranslator';
import { VendorCodec } from './VendorCodec';

/** Keyboards that use the vendor protocol (verified on hardware) */
export const VENDOR_PROTOCOL_PIDS = new Set(['0220']); // RK-S70

/**
 * Sends key mappings and lighting to keyboards that use the vendor protocol.
 *
 * Unlike the legacy protocol, these keyboards can be read back, so every write
 * reads the current state first, changes only what Kludge Knight manages, and
 * reads it again to confirm the keyboard applied it.
 */
export class VendorProtocolTranslator implements KeyboardTranslator {
  private device: HIDDevice;
  private keys: { bIndex: number; defaultFw: FirmwareCode }[];

  constructor(device: HIDDevice, config: KeyboardConfig) {
    this.device = device;
    this.keys = config.keys.map(key => ({ bIndex: key.bIndex, defaultFw: key.keyInfo.fw }));
  }

  /**
   * Write the key mappings to both the Windows and Mac key tables
   */
  async sendProfile(mappings: Map<number, FirmwareCode>): Promise<void> {
    for (const table of [VendorCodec.WIN_TABLE, VendorCodec.MAC_TABLE]) {
      const current = await this.readMatrix(table);
      const matrix = VendorCodec.buildMatrix(current, this.keys, mappings, table);
      await this.write(VendorCodec.SET_KEY_MATRIX, table, VendorCodec.encodeMatrix(matrix));

      const written = await this.readMatrix(table);
      if (this.keys.some(key => written[key.bIndex] !== matrix[key.bIndex])) {
        throw new Error('Keyboard did not apply the key mapping');
      }
    }
  }

  /**
   * Update the lighting mode, speed, brightness and color
   */
  async sendStandardLighting(settings: StandardLightingSettings): Promise<void> {
    const config = VendorCodec.applyLighting(await this.readConfig(), settings);
    const winMacMode = config[0] & 1;
    await this.write(VendorCodec.SET_CONFIG, winMacMode, config);

    const written = await this.readConfig();
    if (VendorCodec.LIGHTING_BYTES.some(i => written[i] !== config[i])) {
      throw new Error('Keyboard did not apply the lighting settings');
    }
  }

  async sendCustomRGB(): Promise<void> {
    throw new Error('Per-key colors are not supported on this keyboard');
  }

  private async readMatrix(table: number): Promise<number[]> {
    const bytes = await this.read(VendorCodec.GET_KEY_MATRIX, table, VendorCodec.MATRIX_SIZE);
    return VendorCodec.decodeMatrix(bytes);
  }

  private async readConfig(): Promise<Uint8Array> {
    return this.read(VendorCodec.GET_CONFIG, 0, VendorCodec.CONFIG_SIZE, VendorCodec.CONFIG_MIN_SIZE);
  }

  /**
   * Send a read request and poll for the reply.
   * The reply is zero-padded to `length`; replies shorter than `minLength` are rejected.
   */
  private async read(command: number, value: number, length: number, minLength = length): Promise<Uint8Array> {
    await this.ensureOpen();
    await this.device.sendFeatureReport(
      VendorCodec.REPORT_ID,
      VendorCodec.encodePacket(command, value, undefined, length)
    );

    for (let attempt = 0; attempt < 10; attempt++) {
      await delay(40);
      const report = await this.device.receiveFeatureReport(VendorCodec.REPORT_ID);
      const payload = VendorCodec.decodeReply(
        new Uint8Array(report.buffer, report.byteOffset, report.byteLength),
        command,
        value
      );

      if (payload && payload.length >= minLength) {
        const result = new Uint8Array(length);
        result.set(payload.subarray(0, length));
        return result;
      }
    }

    throw new Error(`No reply from keyboard for command 0x${command.toString(16)}`);
  }

  private async write(command: number, value: number, payload: Uint8Array): Promise<void> {
    await this.ensureOpen();
    await this.device.sendFeatureReport(
      VendorCodec.REPORT_ID,
      VendorCodec.encodePacket(command, value, payload)
    );
    // Give the keyboard time to apply the change before it is read back
    await delay(60);
  }

  private async ensureOpen(): Promise<void> {
    if (!this.device.opened) {
      await this.device.open();
    }
  }
}

function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}
