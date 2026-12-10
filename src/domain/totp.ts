import crypto from "node:crypto";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(buffer: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let output = "";

  for (let i = 0; i < buffer.length; i++) {
    value = (value << 8) | buffer[i]!;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31]!;
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31]!;
  }
  return output;
}

export function base32Decode(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[\s=-]+/g, "");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (let i = 0; i < clean.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]!);
    if (idx === -1) {
      throw new Error(`Invalid Base32 character: ${clean[i]}`);
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/**
 * Generates a 160-bit cryptographically random TOTP secret encoded in Base32.
 */
export function generateTotpSecret(): string {
  return base32Encode(crypto.randomBytes(20));
}

/**
 * Builds a standard otpauth:// URI compatible with Google Authenticator,
 * 1Password, Apple Passwords, Bitwarden, and Authy.
 */
export function buildOtpAuthUri(
  email: string,
  secret: string,
  issuer = "Envelo",
): string {
  const label = encodeURIComponent(`${issuer}:${email}`);
  const encIssuer = encodeURIComponent(issuer);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encIssuer}&algorithm=SHA1&digits=6&period=30`;
}

/**
 * Computes a 6-digit RFC 4226 / RFC 6238 TOTP code for the given Unix timestamp (ms).
 */
export function generateTotpCode(
  secretBase32: string,
  timestampMs = Date.now(),
  periodSeconds = 30,
  digits = 6,
): string {
  const key = base32Decode(secretBase32);
  const counter = Math.floor(timestampMs / 1000 / periodSeconds);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(BigInt(counter), 0);

  const hmac = crypto.createHmac("sha1", key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1]! & 0x0f;
  const binary =
    ((hmac[offset]! & 0x7f) << 24) |
    ((hmac[offset + 1]! & 0xff) << 16) |
    ((hmac[offset + 2]! & 0xff) << 8) |
    (hmac[offset + 3]! & 0xff);

  const mod = 10 ** digits;
  return (binary % mod).toString().padStart(digits, "0");
}

/**
 * Verifies a 6-digit TOTP code using constant-time comparison across a ±window
 * step tolerance (default ±1 step = 90s total window).
 */
export function verifyTotpCode(
  secretBase32: string,
  candidateCode: string,
  timestampMs = Date.now(),
  windowSteps = 1,
): boolean {
  const clean = candidateCode.replace(/[\s-]+/g, "");
  if (!/^\d{6}$/.test(clean)) return false;

  const candBuf = Buffer.from(clean, "utf8");
  for (let delta = -windowSteps; delta <= windowSteps; delta++) {
    const expected = generateTotpCode(
      secretBase32,
      timestampMs + delta * 30_000,
    );
    const expBuf = Buffer.from(expected, "utf8");
    if (
      candBuf.length === expBuf.length &&
      crypto.timingSafeEqual(candBuf, expBuf)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Generates one-time backup recovery codes (e.g. `A1B2-C3D4`) and their SHA-256 hashes.
 */
export function generateBackupCodes(count = 8): {
  rawCodes: string[];
  hashedCodes: string[];
} {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // unambiguous charset
  const rawCodes: string[] = [];
  const hashedCodes: string[] = [];

  for (let i = 0; i < count; i++) {
    const bytes = crypto.randomBytes(8);
    let part1 = "";
    let part2 = "";
    for (let j = 0; j < 4; j++) {
      part1 += chars[bytes[j]! % chars.length]!;
      part2 += chars[bytes[j + 4]! % chars.length]!;
    }
    const raw = `${part1}-${part2}`;
    rawCodes.push(raw);
    hashedCodes.push(hashBackupCode(raw));
  }

  return { rawCodes, hashedCodes };
}

export function hashBackupCode(rawCode: string): string {
  const normalized = rawCode.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return crypto.createHash("sha256").update(normalized).digest("hex");
}
