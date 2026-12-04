import assert from "node:assert/strict";
import test from "node:test";

const project = "https://sbrgxhsbpvtatayizjbg.supabase.co";
const enabled = process.env.PROBASH_LIVE_STORAGE === "1";

// Run against two existing QA sessions and their own synthetic application files.
// Inputs belong in process memory. Outputs omit identities, sessions and signed URLs.
test("hosted private files allow each owner and hide each peer's objects", { skip: !enabled }, async () => {
  assert.ok(process.env.SUPABASE_URL === project, "Dev target required");
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  assert.ok(key?.startsWith("sb_publishable_"), "Dev publishable key required");
  async function fixture(label) {
    const token = process.env["PROBASH_QA_" + label + "_ACCESS_TOKEN"];
    const application = process.env["PROBASH_QA_" + label + "_APPLICATION"];
    assert.ok(token && /^[0-9a-f-]{36}$/.test(application ?? ""), "Provide the QA session and application");
    const call = (path, body) => fetch(project + path, {
      method: body === undefined ? "GET" : "POST",
      headers: { apikey: key, Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body), redirect: "error", signal: AbortSignal.timeout(10000),
    });
    const auth = await call("/auth/v1/user");
    assert.ok(auth.ok, "Independent QA sign-in required");
    const user = await auth.json();
    assert.ok(user.email_confirmed_at && user.id, "Verified QA identity required");
    const prefix = user.id + "/" + application;
    const bucket = "/storage/v1/object/";
    const list = async path => {
      const r = await call(bucket + "list/global-private-applications", { prefix: path, limit: 10, offset: 0 });
      assert.ok(r.ok, "Storage listing unavailable");
      return r.json();
    };
    const own = await list(prefix);
    const file = own.find(item => /^[0-9a-f-]{36}\.(png|jpg|pdf)$/.test(item.name));
    assert.ok(file, "Upload a synthetic private file through this QA account first");
    const sign = path => call(bucket + "sign/global-private-applications/" + path, { expiresIn: 30 });
    const read = path => fetch(project + bucket + "authenticated/global-private-applications/" + path, {
      headers: { apikey: key, Authorization: "Bearer " + token, Range: "bytes=0-0" },
      redirect: "error", signal: AbortSignal.timeout(10000),
    });
    return { id: user.id, prefix, path: prefix + "/" + file.name, list, sign, read };
  }
  const [a, b] = await Promise.all([fixture("A"), fixture("B")]);
  assert.ok(a.id !== b.id, "Two distinct verified users required");
  for (const [owner, peer] of [[a,b],[b,a]]) {
    const own = await owner.sign(owner.path);
    assert.ok(own.ok && typeof (await own.json()).signedURL === "string", "Owner signing failed");
    assert.ok((await owner.list(peer.prefix)).length === 0, "A peer object was listed");
    const ownRead = await owner.read(owner.path);
    try { assert.ok([200,206].includes(ownRead.status), "Owner download failed"); }
    finally { await ownRead.body?.cancel(); }
    const crossRead = await owner.read(peer.path);
    try { assert.ok([400,403,404].includes(crossRead.status), "Peer download should be denied"); }
    finally { await crossRead.body?.cancel(); }
    const other = await owner.sign(peer.path);
    assert.ok([400,403,404].includes(other.status), "Peer signing should be denied");
    const payload = await other.json();
    assert.ok(!payload.signedURL && !payload.signedUrl, "A peer URL was issued");
  }
});
