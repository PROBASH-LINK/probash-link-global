import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { verifyRecoveredPrivateStorage } from "../../scripts/verify-recovered-private-storage.mjs";

const paths = [
  "10000000-0000-4000-8000-000000000001/20000000-0000-4000-8000-000000000001/30000000-0000-4000-8000-000000000001.pdf",
  "10000000-0000-4000-8000-000000000002/20000000-0000-4000-8000-000000000002/30000000-0000-4000-8000-000000000002.pdf",
];
const content = ["%PDF-1.4 synthetic A", "%PDF-1.4 synthetic B"].map(value => Buffer.from(value));

async function fixture(t) {
  const temporaryPrefix = join(tmpdir(), "plg-recovered-storage-");
  const temporary = await mkdtemp(temporaryPrefix);
  assert.ok(temporary.startsWith(temporaryPrefix) && temporary.length > temporaryPrefix.length);
  t.after(() => rm(temporary, { recursive: true, force: true }));
  const directory = join(temporary, "bucket");
  const objects = paths.map((path, index) => ({
    path, bytes: content[index].length, sha256: createHash("sha256").update(content[index]).digest("hex"),
  }));
  for (const [index, path] of paths.entries()) {
    const file = join(directory, path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, content[index]);
  }
  return { directory, temporary, manifest: { bucket: "global-private-applications", objects } };
}

test("compares private bytes under both restored owner and application prefixes", async t => {
  const { directory, manifest } = await fixture(t);
  assert.deepEqual(await verifyRecoveredPrivateStorage(manifest, directory), {
    objects: 2, bytes: content[0].length + content[1].length,
  });
});

test("reports the CLI comparison with only aggregate evidence", async t => {
  const { directory, temporary, manifest } = await fixture(t);
  const manifestPath = join(temporary, "approved.json");
  await writeFile(manifestPath, JSON.stringify(manifest));
  const script = fileURLToPath(new URL("../../scripts/verify-recovered-private-storage.mjs", import.meta.url));
  const run = promisify(execFile);
  const { stdout, stderr } = await run(process.execPath, [script, manifestPath, directory], { windowsHide: true });
  assert.equal(stdout.trim(), "Verified 2 private objects and " + (content[0].length + content[1].length) +
    " bytes against the approved manifest.");
  assert.equal(stderr, "");
  await assert.rejects(run(process.execPath, [script, manifestPath, join(temporary, "absent")], { windowsHide: true }),
    error => error.code === 1 && error.stderr.trim() === "Could not read the approved manifest or recovered export.");
});

test("rejects swapped equal-length bytes between restored application paths", async t => {
  const { directory, manifest } = await fixture(t);
  await writeFile(join(directory, paths[0]), content[1]);
  await assert.rejects(verifyRecoveredPrivateStorage(manifest, directory), /different SHA-256/);
});

test("rejects missing, unexpected and shortened restored objects", async t => {
  const { directory, manifest } = await fixture(t);
  const file = join(directory, paths[0]);
  await writeFile(file, content[0].subarray(1));
  await assert.rejects(verifyRecoveredPrivateStorage(manifest, directory), /different byte count/);
  await rm(file);
  await assert.rejects(verifyRecoveredPrivateStorage(manifest, directory), /missing a manifest object/);
  await writeFile(join(dirname(file), "unexpected.pdf"), content[0]);
  await assert.rejects(verifyRecoveredPrivateStorage(manifest, directory), /unexpected object/);
});

test("rejects duplicate or escaping manifest paths", async t => {
  const { directory, manifest } = await fixture(t);
  const entry = manifest.objects[0];
  await assert.rejects(verifyRecoveredPrivateStorage({ ...manifest, objects: [entry, entry] }, directory), /invalid or duplicate/);
  await assert.rejects(verifyRecoveredPrivateStorage({ ...manifest, objects: [{ ...entry, path: "../outside.pdf" }] }, directory), /invalid or duplicate/);
});

test("rejects a restored directory link instead of following it", async t => {
  const { directory, manifest } = await fixture(t);
  const [owner] = paths[0].split("/");
  await symlink(join(directory, owner), join(directory, "linked-owner"), "junction");
  await assert.rejects(verifyRecoveredPrivateStorage(manifest, directory), /directory or link/);
});
