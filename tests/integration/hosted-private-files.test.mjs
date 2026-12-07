import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";

const project = "https://sbrgxhsbpvtatayizjbg.supabase.co";
const enabled = process.env.PROBASH_LIVE_STORAGE === "1";

async function requireOrdinaryQaAccount(call) {
  const result = await call("/rest/v1/rpc/global_my_account", {});
  assert.ok(result.ok, "Could not verify the QA account role");
  const account = await result.json();
  assert.ok(account?.office === null, "An ordinary QA account without an executive office is required");
}

// Creates one identifiable, retry-safe QA file in each designated test application.
// Inputs belong in process memory. Outputs omit identities, sessions and signed URLs.
test("hosted private files allow each owner and hide each peer's objects", { skip: !enabled }, async () => {
  assert.ok(process.env.SUPABASE_URL === project, "Dev target required");
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  assert.ok(key?.startsWith("sb_publishable_"), "Dev publishable key required");
  async function fixture(label) {
    const token = process.env["PROBASH_QA_" + label + "_ACCESS_TOKEN"];
    const application = process.env["PROBASH_QA_" + label + "_APPLICATION"];
    assert.ok(token && /^[0-9a-f-]{36}$/.test(application ?? ""), "Provide the QA session and application");
    const headers = { apikey: key, Authorization: "Bearer " + token };
    const call = (path, body) => fetch(project + path, {
      method: body === undefined ? "GET" : "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body), redirect: "error", signal: AbortSignal.timeout(10000),
    });
    const auth = await call("/auth/v1/user");
    assert.ok(auth.ok, "Independent QA sign-in required");
    const user = await auth.json();
    assert.ok(user.email_confirmed_at && user.id, "Verified QA identity required");
    await requireOrdinaryQaAccount(call);
    const prefix = user.id + "/" + application;
    const lookup = await call("/rest/v1/applications?select=org_id,applicant_id&id=eq." + application);
    assert.ok(lookup.ok, "QA application lookup unavailable");
    const applications = await lookup.json();
    assert.ok(applications.length === 1 && applications[0].applicant_id === user.id && applications[0].org_id,
      "Designate an application owned by this QA user");
    const digest = createHash("sha256").update("PROBASH dev storage QA v1/" + prefix).digest("hex");
    const name = [digest.slice(0,8),digest.slice(8,12),digest.slice(12,16),digest.slice(16,20),digest.slice(20,32)].join("-") + ".pdf";
    const path = prefix + "/" + name;
    const content = "%PDF-1.4\n% PROBASH synthetic access check " + digest + "\n%%EOF\n";
    const bucket = "/storage/v1/object/";
    const list = async (path, search) => {
      const r = await call(bucket + "list/global-private-applications", { prefix: path, search, limit: 10, offset: 0 });
      assert.ok(r.ok, "Storage listing unavailable");
      return r.json();
    };
    const upload = async () => {
      const response = await fetch(project + bucket + "global-private-applications/" + path, {
        method: "POST", headers: { ...headers, "Content-Type": "application/pdf", "x-upsert": "false" },
        body: content, redirect: "error", signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) {
        const e = await response.json();
        assert.ok(e.error === "Duplicate" || e.code === "ResourceAlreadyExists" || e.error === "ResourceAlreadyExists"
          || e.code === "KeyAlreadyExists" || e.error === "KeyAlreadyExists", "QA file creation failed");
      }
    };
    const sign = path => call(bucket + "sign/global-private-applications/" + path, { expiresIn: 30 });
    const read = path => fetch(project + bucket + "authenticated/global-private-applications/" + path, {
      headers,
      redirect: "error", signal: AbortSignal.timeout(10000),
    });
    return { id: user.id, org: applications[0].org_id, prefix, path, name, content, upload, list, sign, read };
  }
  const [a, b] = await Promise.all([fixture("A"), fixture("B")]);
  assert.ok(a.id !== b.id, "Two distinct verified users required");
  assert.notEqual(a.org, b.org, "Two separate QA organizations required");
  for (const owner of [a,b]) await owner.upload();
  for (const [owner, peer] of [[a,b],[b,a]]) {
    const own = await owner.sign(owner.path);
    assert.ok(own.ok, "Owner signing failed");
    const { signedURL } = await own.json();
    const url = ownerSignedUrl(signedURL, owner.path);
    const signedRead = await fetch(url, {
      credentials: "omit", redirect: "error", signal: AbortSignal.timeout(10000),
    }).catch(() => { throw new Error("Signed object download unavailable"); });
    assert.ok(signedRead.ok, "Signed object download failed");
    assert.ok(await signedRead.text() === owner.content, "Signed object content differs");
    assert.ok((await owner.list(owner.prefix,owner.name)).some(f => f.name === owner.name), "Own QA file is missing");
    assert.ok((await owner.list(peer.prefix,peer.name)).length === 0, "A peer object was listed");
    const ownRead = await owner.read(owner.path);
    assert.equal(ownRead.status,200,"Owner download failed");
    assert.ok(await ownRead.text() === owner.content, "Synthetic download content mismatch");
    const crossRead = await owner.read(peer.path);
    try { assert.ok([400,403,404].includes(crossRead.status), "Peer download should be denied"); }
    finally { await crossRead.body?.cancel(); }
    const other = await owner.sign(peer.path);
    assert.ok([400,403,404].includes(other.status), "Peer signing should be denied");
    const payload = await other.json();
    assert.ok(!payload.signedURL && !payload.signedUrl, "A peer URL was issued");
  }
});

function ownerSignedUrl(value, path) {
  assert.ok(typeof value === "string" && value.length > 0, "Missing signed link");
  const prefix = "/storage/v1/object/sign/global-private-applications/";
  let url;
  try {
    url = new URL(value.startsWith("/object/") ? "/storage/v1" + value : value, project);
  } catch { throw new Error("Invalid signed object link"); }
  assert.ok(url.origin === project && !url.username && !url.password &&
    url.pathname === prefix + path && !url.hash && url.searchParams.get("token"),
    "Signed link must identify the designated dev object");
  return url;
}

test("owner signed links resolve to the expected dev object for both Storage link formats", () => {
  const path = "qa/app/synthetic.pdf";
  const resource = "/object/sign/global-private-applications/" + path + "?token=synthetic";
  const full = project + "/storage/v1" + resource;
  assert.equal(ownerSignedUrl(resource, path).href, full);
  assert.equal(ownerSignedUrl(full, path).href, full);
  assert.throws(() => ownerSignedUrl(resource, "qa/other/synthetic.pdf"));
  assert.throws(() => ownerSignedUrl("https://example.invalid/storage/v1" + resource, path));
});

test("storage QA requires an explicitly ordinary account before creating a fixture", async () => {
  const call = (account) => async (path, args) => {
    assert.equal(path, "/rest/v1/rpc/global_my_account");
    assert.deepEqual(args, {});
    return Response.json(account);
  };
  await requireOrdinaryQaAccount(call({ office: null }));
  for (const office of ["platform_founder", "platform_executive", "unknown"]) {
    await assert.rejects(requireOrdinaryQaAccount(call({ office })), /ordinary QA account/);
  }
  await assert.rejects(requireOrdinaryQaAccount(call({})), /ordinary QA account/);
  await assert.rejects(requireOrdinaryQaAccount(async () => new Response(null, {status:503})), /verify the QA account role/);
});
