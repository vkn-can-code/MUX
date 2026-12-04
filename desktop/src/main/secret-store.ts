import { app } from "electron";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * Mac stores sign-in tokens without the Keychain.
 *
 * macOS ties Keychain access for apps without an Apple Team ID to the exact
 * build, so every update asked for the login password again. On Mac, tokens are
 * instead encrypted (AES-256-GCM) with a random key kept in MUX's data folder,
 * readable only by the user. Other platforms keep using safeStorage, which
 * never prompts there.
 */
export const KEYCHAIN_FREE = process.platform === "darwin";

const PREFIX = "mux1:";
const KEY_FILE = "secret.key";
let cachedKey: Buffer | null = null;

function localKey(): Buffer {
  if (cachedKey) return cachedKey;
  const file = path.join(app.getPath("userData"), KEY_FILE);
  try {
    const key = readFileSync(file);
    if (key.length === 32) return (cachedKey = key);
  } catch {
    // first run: create it below
  }
  const key = randomBytes(32);
  writeFileSync(file, key, { mode: 0o600 });
  chmodSync(file, 0o600);
  return (cachedKey = key);
}

/** Whether a stored value was saved with the local key. */
export function isLocallySealed(stored: string): boolean {
  return stored.startsWith(PREFIX);
}

export function sealLocally(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", localKey(), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64");
}

/** The plain value, or null if it can't be read (for example a replaced key file). */
export function openLocally(stored: string): string | null {
  try {
    const raw = Buffer.from(stored.slice(PREFIX.length), "base64");
    const decipher = createDecipheriv("aes-256-gcm", localKey(), raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
