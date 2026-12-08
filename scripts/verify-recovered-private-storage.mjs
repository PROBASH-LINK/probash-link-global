import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readFile, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const uuid = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
const objectPath = new RegExp("^" + uuid + "/" + uuid + "/" + uuid + "\\.(pdf|jpg|png)$");

class VerificationFailure extends Error {}

export async function verifyRecoveredPrivateStorage(manifest, directory) {
  if (manifest?.bucket !== "global-private-applications" || !Array.isArray(manifest.objects) || !manifest.objects.length)
    throw new VerificationFailure("Provide a populated manifest for the private applications bucket.");

  const expected = new Map();
  const prefixes = new Set();
  for (const entry of manifest.objects) {
    if (typeof entry?.path !== "string" || !objectPath.test(entry.path) ||
        !Number.isSafeInteger(entry.bytes) || entry.bytes < 1 ||
        typeof entry.sha256 !== "string" || !/^[0-9a-f]{64}$/i.test(entry.sha256) || expected.has(entry.path))
      throw new VerificationFailure("The manifest contains an invalid or duplicate object.");
    expected.set(entry.path, entry);
    const [owner, application] = entry.path.split("/");
    prefixes.add(owner);
    prefixes.add(owner + "/" + application);
  }

  const root = resolve(directory);
  if (!(await lstat(root)).isDirectory())
    throw new VerificationFailure("The recovered export must be a regular directory.");

  let objectCount = 0;
  let byteCount = 0;
  async function verifyDirectory(folder, prefix) {
    for (const item of await readdir(folder, { withFileTypes: true })) {
      const key = prefix + item.name;
      const localPath = join(folder, item.name);
      if (item.isDirectory() && prefixes.has(key)) {
        await verifyDirectory(localPath, key + "/");
        continue;
      }
      const entry = expected.get(key);
      if (!item.isFile() || !entry)
        throw new VerificationFailure("The recovered export contains an unexpected object, directory or link.");
      const hash = createHash("sha256");
      let bytes = 0;
      for await (const chunk of createReadStream(localPath)) {
        bytes += chunk.length;
        if (bytes > entry.bytes)
          throw new VerificationFailure("The recovered object has a different byte count.");
        hash.update(chunk);
      }
      if (bytes !== entry.bytes)
        throw new VerificationFailure("The recovered object has a different byte count.");
      if (hash.digest("hex") !== entry.sha256.toLowerCase())
        throw new VerificationFailure("The recovered object has a different SHA-256.");
      objectCount += 1;
      byteCount += bytes;
    }
  }

  await verifyDirectory(root, "");
  if (objectCount !== expected.size)
    throw new VerificationFailure("The recovered export is missing a manifest object.");
  return { objects: objectCount, bytes: byteCount };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [manifestPath, exportPath, extra] = process.argv.slice(2);
    if (!manifestPath || !exportPath || extra)
      throw new VerificationFailure("Usage: verify-recovered-private-storage.mjs <approved-manifest.json> <recovered-bucket-directory>");
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    const result = await verifyRecoveredPrivateStorage(manifest, exportPath);
    process.stdout.write("Verified " + result.objects + " private objects and " + result.bytes + " bytes against the approved manifest.\n");
  } catch (error) {
    const message = error instanceof VerificationFailure ? error.message : "Could not read the approved manifest or recovered export.";
    process.stderr.write(message + "\n");
    process.exitCode = 1;
  }
}
