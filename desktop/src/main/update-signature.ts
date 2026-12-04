import { createHash, createPublicKey, verify } from "node:crypto";
import { createReadStream } from "node:fs";
import { pipeline } from "node:stream/promises";

/**
 * Update files are signed at build time (forge.config.ts, postMake) with an
 * Ed25519 key that only the MUX owner holds. Each release file `X` ships with
 * `X.sig`: base64 of the Ed25519 signature over the file's SHA-256 digest.
 * The app refuses to install an update whose files don't verify against this
 * public key, so a tampered release or download can't be installed.
 */
const UPDATE_PUBLIC_KEY = createPublicKey(`-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAys0tNxXSbtDQK2Kz2pcdWtC4e4JDvuTUacsAPkf2uvk=
-----END PUBLIC KEY-----
`);

export async function sha256OfFile(filePath: string): Promise<Buffer> {
  const hash = createHash("sha256");
  await pipeline(createReadStream(filePath), hash);
  return hash.digest();
}

/** True when `signatureBase64` is a valid signature of the file by the MUX key. */
export async function verifyUpdateFile(
  filePath: string,
  signatureBase64: string
): Promise<boolean> {
  const signature = Buffer.from(signatureBase64.trim(), "base64");
  if (signature.length !== 64) return false;
  const digest = await sha256OfFile(filePath);
  try {
    return verify(null, digest, UPDATE_PUBLIC_KEY, signature);
  } catch {
    return false;
  }
}
