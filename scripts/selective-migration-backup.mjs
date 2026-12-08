import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const algorithm = "aes-256-gcm";
const purpose = "plg-selective-finance-v1";

function scopeBytes(scope) {
  const binding = [scope.project, scope.organization, scope.batch, scope.digest];
  if (binding.some(value => typeof value !== "string" || !value.trim())) throw new TypeError("A complete backup scope is required");
  return Buffer.from(JSON.stringify([purpose, ...binding]));
}

export function sealFinanceBackup(scope, key, beforeImages) {
  if (!Buffer.isBuffer(key) || key.length !== 32) throw new TypeError("A private 32-byte backup key is required");
  const iv = randomBytes(12);
  const cipher = createCipheriv(algorithm, key, iv);
  cipher.setAAD(scopeBytes(scope));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(beforeImages), "utf8"), cipher.final()]);
  return {
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    ciphertext: ciphertext.toString("base64"),
  };
}

export function openFinanceBackup(scope, key, envelope) {
  if (!Buffer.isBuffer(key) || key.length !== 32) throw new TypeError("A private 32-byte backup key is required");
  const decipher = createDecipheriv(algorithm, key, Buffer.from(envelope.iv, "base64"));
  decipher.setAAD(scopeBytes(scope));
  decipher.setAuthTag(Buffer.from(envelope.tag, "base64"));
  return JSON.parse(Buffer.concat([
    decipher.update(Buffer.from(envelope.ciphertext, "base64")),
    decipher.final(),
  ]).toString("utf8"));
}
