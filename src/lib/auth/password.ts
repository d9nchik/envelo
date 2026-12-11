import { hash, verify } from "@node-rs/argon2";

const ARGON2_OPTIONS = {
  memoryCost: 19456, // 19 MiB (OWASP recommended minimum)
  timeCost: 2,
  outputLen: 32,
  parallelism: 1,
};

export async function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON2_OPTIONS);
}

export async function verifyPassword(
  passwordHash: string,
  plainPassword: string,
): Promise<boolean> {
  try {
    return await verify(passwordHash, plainPassword, ARGON2_OPTIONS);
  } catch {
    return false;
  }
}

let dummyHashPromise: Promise<string> | null = null;

/**
 * Performs a real Argon2id verification against a cached dummy hash so
 * unknown-email logins have the same latency as wrong-password logins.
 */
export async function verifyDummyPassword(plainPassword: string): Promise<void> {
  if (!dummyHashPromise) {
    dummyHashPromise = hash("envelo-dummy-timing-shield-v1", ARGON2_OPTIONS);
  }
  try {
    const dummyHash = await dummyHashPromise;
    await verify(dummyHash, plainPassword, ARGON2_OPTIONS);
  } catch {
    // Ignore
  }
}
