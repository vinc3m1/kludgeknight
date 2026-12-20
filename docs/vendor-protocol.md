# Vendor protocol (RK-S70)

Some newer RK keyboards do not have the 0x0a feature report used by the rest of Kludge Knight, so every key mapping, reset and lighting write fails on them. The RK-S70 (PID `0x0220`) is one of these. It is configured through a vendor-defined HID collection instead.

Implemented in `src/models/VendorCodec.ts` and `src/models/VendorProtocolTranslator.ts`. Keyboards opt in through `VENDOR_PROTOCOL_PIDS`. Only add a PID after testing it on the keyboard.

Verified on an RK-S70 (firmware 2217) with Chrome on macOS: key mapping, reset all keys and lighting.

## HID interface

| Collection | Reports |
| --- | --- |
| Consumer (`0x0c` / `0x01`) | input `0x02` (media keys) |
| Vendor (`0xff00` / `0x01`) | feature `0x05` |
| Vendor (`0xff00` / `0x01`) | feature and input `0x09`, 519 bytes |

## Packets

Everything goes through feature report `0x09`. Each packet is 519 bytes:

| Byte | Meaning |
| --- | --- |
| 0 | Command |
| 1 | Value (key table, or Win/Mac mode) |
| 2 | Reserved |
| 3 | Packet count |
| 4 | Packet index |
| 5-6 | Payload length (little-endian) |
| 7-518 | Payload |

| Command | Write | Read | Value | Payload |
| --- | --- | --- | --- | --- |
| Key table | `0x01` | `0x81` | 0 = Windows, 1 = Mac | 504 bytes |
| Config | `0x03` | `0x83` | Win/Mac mode (read: 0) | 41 bytes |

To read, send a packet with the read command and the expected length in bytes 5-6, then call `receiveFeatureReport(0x09)`. The reply has the same header, preceded by the report ID. The config reply only contains the first 40 of its 41 bytes.

Writes have no reply. The translator reads the data back after each write to confirm the keyboard applied it.

## Key table

126 slots (6 rows x 21 columns), 4 bytes each, big-endian. The slot number is the key's `bIndex` from KB.ini.

Each key code is `[type][modifier flags][code high][code low]`:

| Key | Firmware code | Vendor key code |
| --- | --- | --- |
| A | `0x0400` | `0x00000004` |
| Left Ctrl | `0x010000` | `0x00010000` |
| Ctrl+C | `0x010600` | `0x00010006` |
| Volume Up | `0x010000e9` | `0x010000e9` |
| Fn | `0xb000` | `0x0d000000` |

The keyboard handles Fn itself, so the Fn key's own slot is 0 by default.

The Mac table is the same as the Windows table except:
- The macro keys use Cmd instead of Ctrl.
- Win and Alt are swapped.
- Right Alt becomes Right Cmd.

The macro keys are slots 1-5 from top to bottom. On the keyboard they are labeled M5 (top) to M1 (bottom).

## Config

| Byte | Setting |
| --- | --- |
| 0 | Win/Mac mode |
| 2 | Lighting mode (same numbers as `LedOpt` in KB.ini, 0 = off) |
| 4 | Speed (0-4) |
| 5 | Brightness (0-4) |
| 16 | Color: 0 = use bytes 17-19, 1-7 = preset colors, 8 = multicolor |
| 17-19 | Red, green, blue |
| 20 | Sleep timer |
| 35-36 | Firmware version |

## Not supported yet

- Sleep timer (byte 20): its values have not been mapped, so it is left unchanged.
- Per-key colors.
