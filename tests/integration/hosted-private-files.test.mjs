import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";

const project = "https://sbrgxhsbpvtatayizjbg.supabase.co";
const enabled = process.env.PROBASH_LIVE_STORAGE === "1";
const bucket = "/storage/v1/object/";
const bucketName = "global-private-applications";
const fixtureStatement = "Hosted private Storage acceptance fixture v1. Synthetic applicant.";
const documentTitle = "Synthetic QA document";
const revisionReason = "Hosted checksum and isolation verification";
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function qaOrganization(applications, owner) {
  const application = Array.isArray(applications) && applications.length === 1 ? applications[0] : null;
  assert.ok(application?.applicant_id === owner && uuid.test(application.org_id ?? "") &&
    application.statement === fixtureStatement, "Provide a staged synthetic application owned by this QA user");
  return application.org_id;
}

function qaDocument(prefix, revision) {
  const id = createHash("sha256").update("PROBASH dev storage QA version/" + prefix + "/" + revision).digest("hex");
  const name = id.slice(0, 8) + "-" + id.slice(8, 12) + "-" + id.slice(12, 16) + "-" +
    id.slice(16, 20) + "-" + id.slice(20, 32) + ".pdf";
  const stream = "BT /F1 12 Tf 48 760 Td (PROBASH synthetic QA document " + revision + ") Tj ET\n";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Length " + stream.length + " >>\nstream\n" + stream + "endstream",
  ];
  let content = "%PDF-1.4\n% Synthetic QA " + id + "\n";
  const offsets = objects.map((value, index) => {
    const offset = content.length;
    content += (index + 1) + " 0 obj\n" + value + "\nendobj\n";
    return String(offset).padStart(10, "0") + " 00000 n \n";
  });
  const xref = content.length;
  content += "xref\n0 6\n0000000000 65535 f \n" + offsets.join("") +
    "trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF\n";
  return { revision, name, path: prefix + "/" + name, content, checksum: createHash("sha256").update(content).digest("hex") };
}

async function requireOrdinaryQaAccount(call) {
  const result = await call("/rest/v1/rpc/global_my_account", {});
  assert.ok(result.ok, "Could not verify the QA account role");
  const account = await result.json();
  assert.ok(account?.office === null, "An ordinary QA account without an executive office is required");
}

// Creates two identifiable, retry-safe QA revisions in each designated staged application.
// Inputs belong in process memory. Outputs omit identities, sessions and signed URLs.
test("hosted private files allow each owner and hide each peer's objects", { skip: !enabled }, async () => {
  assert.ok(process.env.SUPABASE_URL === project, "Dev target required");
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  assert.ok(key?.startsWith("sb_publishable_"), "Dev publishable key required");
  async function fixture(label) {
    const token = process.env["PROBASH_QA_" + label + "_ACCESS_TOKEN"];
    const application = process.env["PROBASH_QA_" + label + "_APPLICATION"];
    assert.ok(token && uuid.test(application ?? ""), "Provide the QA session and application");
    const headers = { apikey: key, Authorization: "Bearer " + token };
    const call = (path, body) => fetch(project + path, {
      method: body === undefined ? "GET" : "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body), redirect: "error", signal: AbortSignal.timeout(10000),
    });
    const auth = await call("/auth/v1/user");
    assert.ok(auth.ok, "Independent QA sign-in required");
    const user = await auth.json();
    assert.ok(user.email_confirmed_at && uuid.test(user.id ?? ""), "Verified QA identity required");
    await requireOrdinaryQaAccount(call);
    const prefix = user.id + "/" + application;
    const lookup = await call("/rest/v1/applications?select=org_id,applicant_id,statement&id=eq." + application);
    assert.ok(lookup.ok, "QA application lookup unavailable");
    const org = qaOrganization(await lookup.json(), user.id);
    const documents = [qaDocument(prefix, 1), qaDocument(prefix, 2)];
    const list = async (path, search) => {
      const r = await call(bucket + "list/" + bucketName, { prefix: path, search, limit: 10, offset: 0 });
      assert.ok(r.ok, "Storage listing unavailable");
      return r.json();
    };
    const upload = async ({ path, content }) => {
      const response = await fetch(project + bucket + bucketName + "/" + path, {
        method: "POST", headers: { ...headers, "Content-Type": "application/pdf", "x-upsert": "false" },
        body: content, redirect: "error", signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) {
        const e = await response.json();
        assert.ok(e.error === "Duplicate" || e.code === "ResourceAlreadyExists" || e.error === "ResourceAlreadyExists"
          || e.code === "KeyAlreadyExists" || e.error === "KeyAlreadyExists", "QA file creation failed");
      }
    };
    const sign = path => call(bucket + "sign/" + bucketName + "/" + path, { expiresIn: 30 });
    const read = path => fetch(project + bucket + "authenticated/" + bucketName + "/" + path, {
      headers,
      redirect: "error", signal: AbortSignal.timeout(10000),
    });
    return { id: user.id, org, application, prefix, documents, call, upload, list, sign, read };
  }
  const [a, b] = await Promise.all([fixture("A"), fixture("B")]);
  assert.ok(a.id !== b.id, "Two distinct verified users required");
  assert.notEqual(a.org, b.org, "Two separate QA organizations required");
  for (const owner of [a, b]) {
    for (const document of owner.documents) await owner.upload(document);
    await recordQaVersions(owner);
  }
  for (const [owner, peer] of [[a, b], [b, a]]) {
    await checkOwnerFiles(owner);
    await checkPeerDenials(owner, peer);
  }
});

async function recordQaVersions(owner) {
  const [original, replacement] = owner.documents;
  const result = await owner.call("/rest/v1/rpc/global_document_version", {
    item: owner.application, previous_file: original.name, next_file: replacement.name,
    document_title: documentTitle, reason: revisionReason,
  });
  assert.ok(result.ok, "QA document version registration failed");
  await result.body?.cancel();
}

async function checkOwnerFiles(owner) {
  const history = await owner.call("/rest/v1/rpc/global_document_versions", { item: owner.application });
  assert.ok(history.ok, "Owner document history unavailable");
  const rows = await history.json();
  assert.ok(Array.isArray(rows), "Owner document history must contain version rows");
  const recorded = owner.documents.map(document => rows.find(row => row.name === document.name));
  assert.ok(recorded.every((row, index) => row?.title === documentTitle && row.revision === owner.documents[index].revision),
    "Owner document versions do not match the staged revisions");
  assert.ok(uuid.test(recorded[0].series ?? "") && recorded[0].series === recorded[1].series,
    "QA document versions must belong to the same series");

  for (const document of owner.documents) {
    const own = await owner.sign(document.path);
    assert.ok(own.ok, "Owner signing failed");
    const { signedURL } = await own.json();
    const url = ownerSignedUrl(signedURL, document.path);
    const signedRead = await fetch(url, {
      credentials: "omit", redirect: "error", signal: AbortSignal.timeout(10000),
    }).catch(() => { throw new Error("Signed object download unavailable"); });
    assert.ok(signedRead.ok, "Signed object download failed");
    assert.ok((await owner.list(owner.prefix, document.name)).some(file => file.name === document.name), "Own QA file is missing");
    const ownRead = await owner.read(document.path);
    assert.equal(ownRead.status, 200, "Owner download failed");
    for (const download of [signedRead, ownRead]) {
      const digest = createHash("sha256").update(Buffer.from(await download.arrayBuffer())).digest("hex");
      assert.ok(digest === document.checksum, "Downloaded bytes failed the recorded document checksum comparison");
    }
  }
}

async function checkPeerDenials(owner, peer) {
  const history = await owner.call("/rest/v1/rpc/global_document_versions", { item: peer.application });
  assert.equal(history.status, 403, "Peer document history should be denied");
  assert.ok((await history.json())?.code === "42501", "Expected a database authorization denial for peer history");
  for (const document of peer.documents) {
    assert.ok((await owner.list(peer.prefix, document.name)).length === 0, "A peer object was listed");
    const crossRead = await owner.read(document.path);
    try { assert.ok([400, 403, 404].includes(crossRead.status), "Peer download should be denied"); }
    finally { await crossRead.body?.cancel(); }
    const signed = await owner.sign(document.path);
    assert.ok([400, 403, 404].includes(signed.status), "Peer signing should be denied");
    const payload = await signed.json();
    assert.ok(!payload.signedURL && !payload.signedUrl, "A peer URL was issued");
  }
}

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

test("QA verifier limits fixture writes to designated staged applications", () => {
  const owner = "10000000-0000-4000-8000-000000000001";
  const org = "20000000-0000-4000-8000-000000000001";
  const staged = { applicant_id: owner, org_id: org, statement: fixtureStatement };
  assert.equal(qaOrganization([staged], owner), org);
  assert.throws(() => qaOrganization([{ ...staged, statement: "Ordinary client application" }], owner), /staged synthetic/);
  assert.throws(() => qaOrganization([{ ...staged, applicant_id: org }], owner), /staged synthetic/);
  assert.throws(() => qaOrganization([staged, staged], owner), /staged synthetic/);
});

test("QA verifier checks recorded revisions, authenticates signed downloads and compares SHA-256", async (t) => {
  const application = "20000000-0000-4000-8000-000000000001";
  const prefix = "10000000-0000-4000-8000-000000000001/" + application;
  const series = "30000000-0000-4000-8000-000000000001";
  const documents = [qaDocument(prefix, 1), qaDocument(prefix, 2)];
  assert.deepEqual(qaDocument(prefix, 2), documents[1]);
  assert.notEqual(documents[0].checksum, documents[1].checksum);
  const rows = documents.map(({ name, revision }) => ({ name, revision, title: documentTitle, series }));

  const owner = {
    application, documents, prefix,
    call: async (path, body) => {
      if (path.endsWith("/global_document_versions")) {
        assert.deepEqual(body, { item: application });
        return Response.json(rows);
      }
      assert.ok(path.endsWith("/global_document_version"));
      assert.deepEqual(body, {
        item: application, previous_file: documents[0].name, next_file: documents[1].name,
        document_title: documentTitle, reason: revisionReason,
      });
      return new Response(null);
    },
    sign: async (path) => Response.json({ signedURL: "/object/sign/" + bucketName + "/" + path + "?token=synthetic" }),
    list: async (path, name) => {
      assert.equal(path, prefix);
      return [{ name }];
    },
    read: async (path) => new Response(documents.find(document => document.path === path)?.content),
  };
  const download = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url.origin, project);
    assert.equal(options.credentials, "omit");
    assert.equal(options.redirect, "error");
    const document = documents.find(({ path }) => url.pathname === bucket + "sign/" + bucketName + "/" + path);
    assert.ok(document);
    return new Response(document.content);
  });
  await recordQaVersions(owner);
  await checkOwnerFiles(owner);
  assert.equal(download.mock.callCount(), 2);
  rows[1].revision = 3;
  await assert.rejects(checkOwnerFiles(owner), /version.*do not match/);
  rows[1].revision = 2;
  owner.read = async () => new Response("altered bytes");
  await assert.rejects(checkOwnerFiles(owner), /checksum comparison/);
});

test("QA verifier requires a database denial before accepting peer document isolation", async () => {
  const peer = { application: "20000000-0000-4000-8000-000000000002", prefix: "qa/peer" };
  peer.documents = [qaDocument(peer.prefix, 1), qaDocument(peer.prefix, 2)];
  const owner = {
    call: async (path, body) => {
      assert.ok(path.endsWith("/global_document_versions"));
      assert.deepEqual(body, { item: peer.application });
      return Response.json({ code: "42501" }, { status: 403 });
    },
    list: async () => [],
    read: async () => new Response(null, { status: 404 }),
    sign: async () => Response.json({ message: "Unavailable" }, { status: 404 }),
  };
  await checkPeerDenials(owner, peer);
  owner.call = async () => Response.json([]);
  await assert.rejects(checkPeerDenials(owner, peer), /Peer document history should be denied/);
});
