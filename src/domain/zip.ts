import { inflateRawSync } from "node:zlib";

/**
 * Lightweight pure-TypeScript ZIP archive builder & extractor (STORE + DEFLATE, CRC32)
 * for FR-006 (`Export Plan` CSV bundle) and FR-116 (`YNAB Export Plan` ZIP import)
 * with zero external dependencies.
 */

const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC32_TABLE[i] = c >>> 0;
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export interface ZipEntry {
  name: string;
  content: string | Uint8Array;
}

export function buildZipArchive(entries: ZipEntry[]): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const dataBytes =
      typeof entry.content === "string"
        ? encoder.encode(entry.content)
        : entry.content;
    const checksum = crc32(dataBytes);
    const size = dataBytes.length;

    // Local file header (30 bytes + name)
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true); // Local file header signature
    lv.setUint16(4, 20, true);         // Version needed (2.0)
    lv.setUint16(6, 0x0800, true);     // UTF-8 filename flag
    lv.setUint16(8, 0, true);          // Compression: 0 (STORE)
    lv.setUint16(10, 0, true);         // Mod time
    lv.setUint16(12, 0, true);         // Mod date
    lv.setUint32(14, checksum, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, dataBytes);

    // Central directory header (46 bytes + name)
    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true); // Central dir signature
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, checksum, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + dataBytes.length;
  }

  const centralDirSize = centralParts.reduce((acc, p) => acc + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true); // End of central directory signature
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralDirSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLen = offset + centralDirSize + eocd.length;
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const p of [...localParts, ...centralParts, eocd]) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

export interface ExtractedZipEntry {
  name: string;
  bytes: Uint8Array;
}

/**
 * Extracts entries from a standard ZIP archive (supporting STORE = 0 and DEFLATE = 8).
 * Reads the Central Directory so archives written with streaming data descriptors
 * (such as YNAB's Export Plan ZIPs) parse reliably.
 */
export function extractZipArchive(
  bytes: Uint8Array,
  options?: {
    maxEntryBytes?: number;
    maxTotalBytes?: number;
    maxEntries?: number;
  },
): ExtractedZipEntry[] {
  const maxEntryBytes = options?.maxEntryBytes ?? 32 * 1024 * 1024; // 32 MB per entry
  const maxTotalBytes = options?.maxTotalBytes ?? 64 * 1024 * 1024; // 64 MB total
  const maxEntries = options?.maxEntries ?? 256;

  if (bytes.length < 22) {
    throw new Error("Invalid ZIP archive: file too small");
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // Locate End of Central Directory (EOCD) signature 0x06054b50 from end (max comment 65535)
  const minEocdOffset = Math.max(0, bytes.length - 65557);
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= minEocdOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error("Invalid ZIP archive: end of central directory not found");
  }

  const entryCount = view.getUint16(eocdOffset + 10, true);
  const centralDirSize = view.getUint32(eocdOffset + 12, true);
  const centralDirOffset = view.getUint32(eocdOffset + 16, true);

  if (entryCount > maxEntries) {
    throw new Error(`ZIP archive contains too many entries (${entryCount})`);
  }
  if (centralDirOffset + centralDirSize > bytes.length) {
    throw new Error("Invalid ZIP archive: central directory out of bounds");
  }

  const decoder = new TextDecoder("utf-8", { fatal: false });
  const entries: ExtractedZipEntry[] = [];
  let totalExtracted = 0;
  let cdPos = centralDirOffset;

  for (let i = 0; i < entryCount; i++) {
    if (cdPos + 46 > bytes.length || view.getUint32(cdPos, true) !== 0x02014b50) {
      throw new Error("Invalid ZIP archive: corrupted central directory header");
    }

    const compressionMethod = view.getUint16(cdPos + 10, true);
    const expectedCrc = view.getUint32(cdPos + 16, true);
    const compressedSize = view.getUint32(cdPos + 20, true);
    const uncompressedSize = view.getUint32(cdPos + 24, true);
    const fileNameLen = view.getUint16(cdPos + 28, true);
    const extraLen = view.getUint16(cdPos + 30, true);
    const commentLen = view.getUint16(cdPos + 32, true);
    const localHeaderOffset = view.getUint32(cdPos + 42, true);

    const nameStart = cdPos + 46;
    const nameEnd = nameStart + fileNameLen;
    if (nameEnd > bytes.length) {
      throw new Error("Invalid ZIP archive: filename out of bounds");
    }
    const name = decoder.decode(bytes.subarray(nameStart, nameEnd));
    cdPos = nameEnd + extraLen + commentLen;

    // Skip directories
    if (name.endsWith("/")) continue;

    if (uncompressedSize > maxEntryBytes) {
      throw new Error(`ZIP entry "${name}" exceeds maximum allowed size`);
    }

    if (
      localHeaderOffset + 30 > bytes.length ||
      view.getUint32(localHeaderOffset, true) !== 0x04034b50
    ) {
      throw new Error(`Invalid ZIP archive: bad local header for "${name}"`);
    }

    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > bytes.length) {
      throw new Error(`Invalid ZIP archive: entry "${name}" data truncated`);
    }

    const compressedSlice = bytes.subarray(dataStart, dataEnd);
    let data: Uint8Array;
    if (compressionMethod === 0) {
      data = compressedSlice.slice();
    } else if (compressionMethod === 8) {
      const inflated = inflateRawSync(compressedSlice, {
        maxOutputLength: maxEntryBytes,
      });
      data = new Uint8Array(
        inflated.buffer,
        inflated.byteOffset,
        inflated.byteLength,
      );
    } else {
      throw new Error(
        `Unsupported ZIP compression method (${compressionMethod}) for "${name}"`,
      );
    }

    totalExtracted += data.length;
    if (totalExtracted > maxTotalBytes) {
      throw new Error("ZIP archive exceeds maximum total extracted size");
    }

    if (expectedCrc !== 0 && crc32(data) !== expectedCrc) {
      throw new Error(`ZIP CRC32 mismatch for "${name}"`);
    }

    entries.push({ name, bytes: data });
  }

  return entries;
}
