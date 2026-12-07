import { readFile } from "node:fs/promises";
import pg from "pg";

const mode = process.argv[2];
const pathname = process.argv[3];
if (mode !== "--apply-local-schema" && (mode !== "--import-local" || !pathname)) {
  throw Error("Use --apply-local-schema or --import-local PATH with a reviewed snapshot.");
}

const db = new pg.Client({
  host: "127.0.0.1", port: 55435, database: "postgres", user: "global_dev_owner",
  password: await readFile(".local/db-admin.password", "utf8"),
});
await db.connect();
try {
  const directory = (await db.query("show data_directory")).rows[0].data_directory;
  if (directory.replaceAll("\\", "/").toLowerCase() !== "d:/probash-link-global/.local/postgres") {
    throw Error("Expected the isolated GLOBAL local PostgreSQL database.");
  }
  if (mode === "--apply-local-schema") {
    const name = "202612040087_national_oep_registry.sql";
    const bytes = await readFile(new URL("../supabase/migrations/" + name, import.meta.url));
    const { createHash } = await import("node:crypto");
    const digest = createHash("sha256").update(bytes).digest("hex").toUpperCase();
    await db.query("begin");
    try {
      await db.query("select pg_advisory_xact_lock(hashtextextended('global-local-oep-schema',87))");
      const applied = (await db.query("select digest from public.global_local_migrations where version=$1", [name])).rows[0];
      if (applied && applied.digest !== digest) throw Error("Applied registry migration checksum differs.");
      if (!applied) {
        await db.query(bytes.toString("utf8").trim().slice(6, -7));
        await db.query("insert into public.global_local_migrations values($1,$2)", [name, digest]);
      }
      await db.query("commit");
    } catch (error) {
      await db.query("rollback");
      throw error;
    }
    console.log("Local registry schema ready.");
  } else {
    const snapshot = JSON.parse(await readFile(pathname, "utf8"));
    if (snapshot.sourceUrl !== "https://www.oep.gov.bd/agencies") throw Error("Expected the official OEP source identifier.");
    const result = await db.query("select public.global_import_oep_registry($1,$2,$3,$4) as id", [
      snapshot.retrievedAt, snapshot.declaredCount, snapshot.approvalReference, JSON.stringify(snapshot.records),
    ]);
    console.log("Committed reviewed local registry snapshot", result.rows[0].id);
  }
} finally {
  await db.end();
}
