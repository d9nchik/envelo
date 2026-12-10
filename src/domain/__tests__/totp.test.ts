import { describe, expect, it } from "vitest";
import {
  base32Decode,
  base32Encode,
  buildOtpAuthUri,
  generateBackupCodes,
  generateTotpCode,
  generateTotpSecret,
  hashBackupCode,
  verifyTotpCode,
} from "../totp";

describe("RFC 6238 TOTP / 2FA Engine", () => {
  it("round-trips Base32 encoding and decoding cleanly", () => {
    const input = Buffer.from("12345678901234567890", "ascii");
    const encoded = base32Encode(input);
    expect(encoded).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    expect(base32Decode(encoded).toString("ascii")).toBe("12345678901234567890");
  });

  it("matches RFC 6238 SHA-1 test vectors", () => {
    // RFC 6238 test secret = ASCII "12345678901234567890"
    const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
    // At t = 59s -> 8-digit vector is 94287082, so 6-digit is 287082
    expect(generateTotpCode(secret, 59_000)).toBe("287082");
    // At t = 1111111109s -> 8-digit vector is 07081804, so 6-digit is 081804
    expect(generateTotpCode(secret, 1111111109_000)).toBe("081804");
  });

  it("verifies codes within +-1 step window and rejects stale or invalid codes", () => {
    const secret = generateTotpSecret();
    const now = 1_700_000_000_000;
    const currentCode = generateTotpCode(secret, now);
    const prevCode = generateTotpCode(secret, now - 30_000);
    const staleCode = generateTotpCode(secret, now - 120_000);

    expect(verifyTotpCode(secret, currentCode, now)).toBe(true);
    expect(verifyTotpCode(secret, prevCode, now)).toBe(true);
    expect(verifyTotpCode(secret, staleCode, now)).toBe(false);
    expect(verifyTotpCode(secret, "abcdef", now)).toBe(false);
  });

  it("builds valid otpauth URI and hashed backup recovery codes", () => {
    const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
    const uri = buildOtpAuthUri("alice@example.com", secret);
    expect(uri).toContain("otpauth://totp/Envelo%3Aalice%40example.com");
    expect(uri).toContain(`secret=${secret}`);

    const { rawCodes, hashedCodes } = generateBackupCodes(8);
    expect(rawCodes.length).toBe(8);
    expect(hashedCodes[0]).toBe(hashBackupCode(rawCodes[0]!.toLowerCase()));
  });
});
