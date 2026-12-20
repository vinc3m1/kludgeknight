import type { KeyboardConfig } from '../types/keyboard';
import { HIDKeyboardDevice } from './HIDKeyboardDevice';
import { parseKBIni } from '../utils/kbIniParser';
import { WebHIDNotAvailableError, UnsupportedKeyboardError, UserCancelledError, DeviceOpenError } from '../errors/KludgeKnightErrors';
import { VENDOR_PROTOCOL_PIDS } from './VendorProtocolTranslator';
import { VendorCodec } from './VendorCodec';

function usesVendorProtocol(device: HIDDevice): boolean {
  return VENDOR_PROTOCOL_PIDS.has(device.productId.toString(16).padStart(4, '0'));
}

/**
 * Whether this HID interface is the configuration interface of a keyboard that
 * uses the vendor protocol (vendor usage page with feature report 0x09)
 */
function isVendorConfigInterface(device: HIDDevice): boolean {
  return usesVendorProtocol(device) && device.collections.some(
    col => col.usagePage === 0xff00 && col.featureReports?.some(r => r.reportId === VendorCodec.REPORT_ID)
  );
}

/**
 * Singleton manager for HID device lifecycle
 */
export class HIDDeviceManager {
  private static instance: HIDDeviceManager;
  private devices: Map<string, HIDKeyboardDevice> = new Map();
  private configs: Map<string, KeyboardConfig> = new Map();
  private opening: Map<string, Promise<HIDKeyboardDevice | null>> = new Map(); // Track devices currently being opened
  private ledManifest: string | null = null;

  private constructor() {
    // Private constructor for singleton
  }

  /**
   * Set the LED manifest (called from DeviceProvider)
   */
  setLedManifest(manifest: string) {
    this.ledManifest = manifest;
  }

  /**
   * Get the LED manifest
   */
  getLedManifest(): string | null {
    return this.ledManifest;
  }

  /**
   * Get the singleton instance
   */
  static getInstance(): HIDDeviceManager {
    if (!HIDDeviceManager.instance) {
      HIDDeviceManager.instance = new HIDDeviceManager();
    }
    return HIDDeviceManager.instance;
  }

  /**
   * Get config for a PID, loading it on-demand if needed
   */
  private async getConfig(pid: string): Promise<KeyboardConfig | null> {
    // Check cache first
    if (this.configs.has(pid)) {
      return this.configs.get(pid)!;
    }

    // Load on-demand
    try {
      const config = await parseKBIni(pid, this.ledManifest);
      if (config) {
        this.configs.set(pid, config);
      }
      return config;
    } catch (error) {
      console.error(`Failed to load config for PID ${pid}:`, error);
      return null;
    }
  }

  /**
   * Request device from user (shows browser picker)
   * Opens device and creates HIDKeyboardDevice instance
   */
  async requestDevice(): Promise<HIDKeyboardDevice | null> {
    if (!navigator.hid) {
      throw new WebHIDNotAvailableError();
    }

    try {
      // Request device with RK vendor ID and configuration interface
      // Usage page 0x0001 (Generic Desktop), usage 0x0080 (System Control)
      // Vendor protocol keyboards use usage page 0xff00, usage 0x01 instead
      const vendorFilters = [...VENDOR_PROTOCOL_PIDS].map(pid => ({
        vendorId: 0x258a,
        productId: parseInt(pid, 16),
        usagePage: 0xff00,
        usage: 0x01,
      }));
      const devices = await navigator.hid.requestDevice({
        filters: [{
          vendorId: 0x258a,
          usagePage: 0x0001,
          usage: 0x0080
        }, ...vendorFilters],
      });

      if (devices.length === 0) {
        throw new UserCancelledError();
      }

      // A keyboard can expose several interfaces; pick its configuration interface
      const hidDevice = devices.find(isVendorConfigInterface) ?? devices[0];
      return await this.openDevice(hidDevice);
    } catch (error) {
      // User cancelled the picker (browser throws DOMException)
      if (error instanceof DOMException && error.name === 'NotFoundError') {
        throw new UserCancelledError();
      }
      console.error('Failed to request device:', error);
      throw error;
    }
  }

  /**
   * Scan for previously authorized devices
   * Useful for reconnecting on page reload
   */
  async scanAuthorizedDevices(): Promise<HIDKeyboardDevice[]> {
    if (!navigator.hid) {
      throw new WebHIDNotAvailableError();
    }

    try {
      const hidDevices = await navigator.hid.getDevices();
      console.log(`Found ${hidDevices.length} authorized HID devices`);
      const keyboards: HIDKeyboardDevice[] = [];

      for (const hidDevice of hidDevices) {
        // Only process RK keyboards (vendor ID 0x258a) with configuration interface
        // Check for usage page 0x0001 and usage 0x0080 (System Control)
        if (hidDevice.vendorId === 0x258a) {
          const hasConfigInterface = usesVendorProtocol(hidDevice)
            ? isVendorConfigInterface(hidDevice)
            : hidDevice.collections.some(col => col.usagePage === 0x0001 && col.usage === 0x0080);

          if (hasConfigInterface) {
            try {
              console.log(`Attempting to open RK device: ${hidDevice.productName}`);
              const keyboard = await this.openDevice(hidDevice);
              if (keyboard) {
                console.log(`Successfully opened device: ${keyboard.config.name}`);
                keyboards.push(keyboard);
              }
            } catch (error) {
              // Log but continue with other devices
              console.warn(`Failed to open device ${hidDevice.productName}:`, error);
            }
          }
        }
      }

      console.log(`Successfully connected to ${keyboards.length} RK keyboards`);
      return keyboards;
    } catch (error) {
      console.error('Failed to scan authorized devices:', error);
      return [];
    }
  }

  /**
   * Open a HID device and create HIDKeyboardDevice instance
   */
  private async openDevice(hidDevice: HIDDevice): Promise<HIDKeyboardDevice | null> {
    // Generate device ID early
    const serial = hidDevice.serialNumber ? `-${hidDevice.serialNumber}` : '';
    const deviceId = `${hidDevice.vendorId}-${hidDevice.productId}-${hidDevice.productName}${serial}`;

    // Check if device is already in manager (prevents duplicate opens in React Strict Mode)
    if (this.devices.has(deviceId)) {
      console.log(`Device already in manager: ${hidDevice.productName}`);
      return this.devices.get(deviceId)!;
    }

    // Check if device is currently being opened - await the existing promise
    if (this.opening.has(deviceId)) {
      console.log(`Device is already being opened, awaiting existing promise...`);
      return await this.opening.get(deviceId)!;
    }

    // Create the opening promise
    const openingPromise = this.performOpen(hidDevice);
    this.opening.set(deviceId, openingPromise);

    try {
      const device = await openingPromise;
      return device;
    } finally {
      // Always clean up the opening promise when done (success or failure)
      this.opening.delete(deviceId);
    }
  }

  /**
   * Internal method to perform the actual device opening
   */
  private async performOpen(hidDevice: HIDDevice): Promise<HIDKeyboardDevice | null> {
    try {
      // Load config for this device on-demand
      const pid = hidDevice.productId.toString(16).padStart(4, '0');
      const config = await this.getConfig(pid);

      if (!config) {
        console.warn(`No configuration found for device PID ${pid}`);
        throw new UnsupportedKeyboardError(pid);
      }

      // Debug: Log HID collections to understand device structure
      console.log('HID Device collections:', hidDevice.collections);
      console.log('Product name:', hidDevice.productName);

      // Open device if not already open
      if (!hidDevice.opened) {
        console.log(`Opening device (currently closed): ${hidDevice.productName}`);
        try {
          await hidDevice.open();
        } catch (openError) {
          if (openError instanceof DOMException && openError.name === 'InvalidStateError') {
            // Device is already open, safe to proceed
            console.log(`Device already open: ${hidDevice.productName}`);
          } else {
            console.error(`device.open() failed for ${hidDevice.productName}:`, openError);
            throw new DeviceOpenError(pid);
          }
        }
        console.log(`Device opened successfully: ${hidDevice.productName}`);
      } else {
        console.log(`Device already open: ${hidDevice.productName}`);
      }

      // Create HIDKeyboardDevice instance
      const device = new HIDKeyboardDevice(hidDevice, config);
      this.devices.set(device.id, device);

      return device;
    } catch (error) {
      console.error('Failed to open device:', error);
      throw error;
    }
  }

  /**
   * Get device by ID
   */
  getDevice(id: string): HIDKeyboardDevice | undefined {
    return this.devices.get(id);
  }

  /**
   * Get all connected devices
   */
  getAllDevices(): HIDKeyboardDevice[] {
    return Array.from(this.devices.values());
  }

  /**
   * Remove device from manager (e.g., on disconnect)
   * Ensures proper cleanup of event listeners
   */
  removeDevice(id: string): void {
    const device = this.devices.get(id);
    if (device) {
      // Clean up event listeners before removing
      device.cleanup();
      this.devices.delete(id);
    }
  }
}
