import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import pg from "pg";

test("OEP snapshots validate rows, keep history, and expose only independent registry results", async () => {
  const db = new pg.Client({
    host: "127.0.0.1", port: 55435, database: "postgres", user: "global_dev_owner",
    password: await readFile(".local/db-admin.password", "utf8"),
  });
  await db.connect();
  try {
    const location = (await db.query("show data_directory")).rows[0].data_directory;
    assert.equal(location.replaceAll("\\", "/").toLowerCase(), "d:/probash-link-global/.local/postgres");
    await db.query("begin");
    const migration = await readFile("supabase/migrations/202612040087_national_oep_registry.sql", "utf8");
    const existing = (await db.query("select to_regclass('global_private.oep_registry_snapshots') as name")).rows[0].name;
    if (!existing) await db.query(migration.trim().slice(6, -7));
    assert.equal((await db.query("select count(*)::int as n from global_private.oep_registry_snapshots")).rows[0].n, 0,
      "This rehearsal uses a local registry without an imported snapshot");
    const countOrganizations = async () => (await db.query("select count(*)::int as n from public.organizations")).rows[0].n;
    const before = await countOrganizations();
    const source = { rl: "RL0033", sourceId: "oep-qa-01", name: "Synthetic Registry Alpha", address: "Synthetic office", phone: "office@example.invalid", status: "Active", validityText: "31/Dec/2098", validThrough: "2098-12-31" };
    const records = [source, ...Array.from({ length: 25 }, (_, index) => ({
      ...source, rl: "RL" + String(7000 + index), sourceId: "oep-qa-" + String(2 + index), name: "Synthetic Agency " + index, phone: "5550100",
    }))];
    const importRows = (retrieved, rows, count = rows.length) => db.query(
      "select public.global_import_oep_registry($1,$2,$3,$4) as id",
      [retrieved, count, "synthetic-qa", JSON.stringify(rows)],
    );
    const search = async (q = "", status = "", validity = "", page = 1) =>
      (await db.query("select public.global_search_oep_registry($1,$2,$3,$4) as data", [q, status, validity, page])).rows[0].data;
    const reject = async (operation, code) => {
      await db.query("savepoint rejected");
      await assert.rejects(operation, { code });
      await db.query("rollback to savepoint rejected");
    };

    await db.query("set local role anon");
    await reject(() => importRows("2026-01-01T00:00:00Z", records), "42501");
    await reject(() => db.query("select * from global_private.oep_registry_rows"), "42501");
    await db.query("reset role");
    await db.query("set local role authenticated");
    await reject(() => importRows("2026-01-01T00:00:00Z", records), "42501");
    await db.query("reset role");

    await importRows("2026-01-01T00:00:00Z", records);
    await db.query("set local role anon");
    assert.equal((await search()).rows.length, 25);
    assert.equal((await search("", "", "", 2)).rows.length, 1);
    assert.equal((await search("Alpha")).total, 1);
    const result = (await search("RL-৩৩", "Active", "current")).rows[0];
    assert.equal(result.rl, "RL0033");
    assert.equal(result.phone, null);
    assert.equal(result.validityText, "31/Dec/2098");
    await db.query("reset role");

    await reject(() => importRows("2026-01-02T00:00:00Z", [source, { ...source, rl: "RL33" }]), "23505");
    await reject(() => importRows("2026-01-02T00:00:00Z", records, records.length + 1), "22023");
    await reject(() => importRows("2026-01-02T00:00:00Z", [{ ...source, validityText: "31/Dec/2000" }]), "22023");
    assert.equal((await search()).recordCount, 26);
    const next = await importRows("2026-01-02T00:00:00Z", [
      { ...source, status: "Expired", validityText: "31/Dec/2000", validThrough: "2000-12-31" }, ...records.slice(1),
    ]);
    assert.equal((await search("033", "Expired", "past")).total, 1);
    const change = (await db.query("select prior_status, next_status, prior_valid_through::text as before, next_valid_through::text as after from global_private.oep_registry_changes where snapshot_id=$1 and change_kind='changed'", [next.rows[0].id])).rows;
    assert.deepEqual(change, [{ prior_status: "Active", next_status: "Expired", before: "2098-12-31", after: "2000-12-31" }]);
    assert.equal((await db.query("select original->>'sourceId' as id from global_private.oep_registry_rows where snapshot_id=$1 and rl_key='33'", [next.rows[0].id])).rows[0].id, "oep-qa-01");
    assert.equal(await countOrganizations(), before);
  } finally {
    await db.query("rollback").finally(() => db.end());
  }
});
