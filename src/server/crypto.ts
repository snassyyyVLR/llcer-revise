import crypto from "node:crypto";

// AES-256-GCM with a per-user key derived (HKDF-SHA256) from the server secret + uid.
// Plaintext keys exist only in memory of the API routes; never logged, never returned.

function serverSecret(): Buffer {
  const secret = process.env.APP_ENCRYPTION_KEY ?? "";
  if (secret.length < 32) {
    throw new Error("APP_ENCRYPTION_KEY must be set (32+ characters)");
  }
  return Buffer.from(secret, "utf8");
}

function keyFor(uid: string): Buffer {
  const out = crypto.hkdfSync("sha256", serverSecret(), Buffer.from(uid, "utf8"), Buffer.from("llcer-byok-v1", "utf8"), 32);
  return Buffer.from(out);
}

export interface EncryptedBlob {
  ciphertext: string;
  iv: string;
  tag: string;
}

export function encryptForUser(uid: string, plaintext: string): EncryptedBlob {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", keyFor(uid), iv);
  const ct = Buffer.concat([cipher.update(Buffer.from(plaintext, "utf8")), cipher.final()]);
  return {
    ciphertext: ct.toString("base64"),
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
  };
}

export function decryptForUser(uid: string, blob: EncryptedBlob): string {
  const decipher = crypto.createDecipheriv("aes-256-gcm", keyFor(uid), Buffer.from(blob.iv, "base64"));
  decipher.setAuthTag(Buffer.from(blob.tag, "base64"));
  const pt = Buffer.concat([decipher.update(Buffer.from(blob.ciphertext, "base64")), decipher.final()]);
  return pt.toString("utf8");
}
