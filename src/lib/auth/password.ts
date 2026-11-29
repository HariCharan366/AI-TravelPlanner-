import { hash, verify } from "@node-rs/argon2";

// Algorithm = 2 corresponds to Argon2id in @node-rs/argon2 (avoiding ambient const enum access under isolatedModules)
const ARGON2_OPTIONS = {
  algorithm: 2,
  memoryCost: 19456, // 19 MiB (OWASP baseline)
  timeCost: 2,
  parallelism: 1,
  outputLen: 32,
} as const;

export async function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON2_OPTIONS);
}

export async function verifyPassword(
  storedHash: string,
  candidatePassword: string
): Promise<boolean> {
  if (!storedHash || !candidatePassword) {
    return false;
  }
  try {
    return await verify(storedHash, candidatePassword, ARGON2_OPTIONS);
  } catch {
    return false;
  }
}
