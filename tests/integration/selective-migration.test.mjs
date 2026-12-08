import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import pg from "pg";
import { openFinanceBackup, sealFinanceBackup } from "../../scripts/selective-migration-backup.mjs";

test("isolated Auth hash and historical finance batch rehearsal", async () => {
  const password = (await readFile(".local/db-admin.password", "utf8")).trim();
  const config = { host: "127.0.0.1", port: 55435, user: "global_dev_owner", password };
  const admin = new pg.Client({ ...config, database: "postgres" });
  const scratch = "global_history_rehearsal_" + randomBytes(7).toString("hex");
  const db = new pg.Client({ ...config, database: scratch });
  let created = false;
  await admin.connect();
  try {
    const path = (await admin.query("show data_directory")).rows[0].data_directory;
    assert.equal(path.replaceAll("\\", "/").toLowerCase(), resolve(".local/postgres").replaceAll("\\", "/").toLowerCase());
    await admin.query("create database " + scratch);
    created = true;
    await db.connect();
    await db.query("set time zone 'UTC'");
    const auth = await readFile("scripts/local-auth-contract.sql", "utf8");
    await db.query(auth.replace(/^create role .*;\r?\n/gm, ""));
    await db.query("alter table auth.users add column email text, add column encrypted_password text; create table public.global_local_migrations(version text); create schema storage; create table storage.objects(bucket_id text,name text,metadata jsonb); create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[])");
    const directory = "supabase/migrations";
    for (const file of (await readdir(directory)).sort()) {
      if (/^202612040\d{3}_.*\.sql$/.test(file) && !file.startsWith("202612040087_")) {
        try { await db.query(await readFile(directory + "/" + file, "utf8")); }
        catch (error) { throw new Error("Scratch schema could not apply " + file, { cause: error }); }
      }
    }

    await db.query("create extension pgcrypto; create temporary table synthetic_auth_source (id uuid, password_hash text)");
    const ordinary = randomUUID();
    const syntheticPassword = randomBytes(20).toString("hex");
    await db.query("insert into synthetic_auth_source values ($1,crypt($2,gen_salt('bf',10)))", [ordinary, syntheticPassword]);
    await db.query("insert into auth.users(id,email,encrypted_password) select id,'synthetic-auth@example.invalid',password_hash from synthetic_auth_source");
    const check = await db.query(
      "select u.id, u.encrypted_password=s.password_hash unchanged, crypt($1,u.encrypted_password)=u.encrypted_password good, crypt($2,u.encrypted_password)=u.encrypted_password bad, u.email_confirmed_at is null unverified from auth.users u join synthetic_auth_source s using(id)",
      [syntheticPassword, "invalid-synthetic-password"],
    );
    assert.deepEqual(check.rows, [{ id: ordinary, unchanged: true, good: true, bad: false, unverified: true }]);
    await assert.rejects(db.query("insert into auth.users(id) select id from synthetic_auth_source"), {code:"23505"});

    const [org, peer, applicant, processor, maker, checker, reconciler, listing, application, agreement, passport, policy, paymentPolicy, batch, ...entries] = Array.from({length: 18}, randomUUID);
    const otherReviewer = randomUUID();
    const people = [applicant,processor,maker,checker,reconciler,otherReviewer];
    await db.query("insert into auth.users(id,email_confirmed_at) select unnest($1::uuid[]),now()", [people]);
    await db.query("insert into public.organizations(id,code,display_name,active) values($1,'history-fixture','History fixture',true),($2,'history-peer','History peer',true)", [org,peer]);
    await db.query("insert into public.memberships(org_id,person_id,active) select $1,unnest($2::uuid[]),true", [org,[maker,checker,reconciler]]);
    await db.query("insert into public.memberships(org_id,person_id,active) values($1,$2,true),($1,$3,true)", [peer,processor,otherReviewer]);
    await db.query("insert into public.entitlements values($1,'M20',now(),null),($2,'M20',now(),null)", [org,peer]);
    await db.query("insert into public.permission_grants(org_id,person_id,permission) select $1,* from unnest($2::uuid[],$3::text[])", [org,[maker,checker,reconciler],["finance.enter","finance.approve","finance.reconcile"]]);
    await db.query("insert into public.permission_grants(org_id,person_id,permission) values($1,$2,'finance.enter')", [peer,otherReviewer]);
    await db.query("insert into public.opportunities(id,org_id,kind,title,location,summary) values($1,$2,'jobs','Synthetic job','Nowhere','Synthetic protected history rehearsal')", [listing,org]);
    await db.query("insert into public.applications(id,org_id,opportunity_id,applicant_id,statement) values($1,$2,$3,$4,'Synthetic history application')", [application,org,listing,applicant]);
    await db.query("insert into public.processing_agreements(id,source_org,processing_org,licensed_agency,designated_officer,valid_from,valid_until,approved) values($1,$2,$3,$3,$4,now(),now()+interval '1 day',true)", [agreement,org,peer,processor]);
    await db.query("insert into public.processing_cases(id,application_id,agreement_id,source_officer,due_at,custodian) values($1,$2,$3,$4,now(),$5)", [passport,application,agreement,maker,processor]);
    await db.query("insert into public.finance_policies(id,org_id,book,label,version,currency,amount,effective_from,approved) values($1,$3,'recruitment','Historical receivable','1','BDT',1,now(),true),($2,$3,'recruitment','Historical collection','1','BDT',1,now(),true)", [policy,paymentPolicy,org]);
    await db.query("insert into global_private.journal_mappings(id,org_id,policy_id,policy_version,debit,credit,evidence,maker,decision,reviewer) values(gen_random_uuid(),$1,$2,'1','DUE','INCOME','synthetic receipt',$4,'approved',$5),(gen_random_uuid(),$1,$3,'1','CASH','DUE','synthetic receipt',$4,'approved',$5)", [org,policy,paymentPolicy,maker,checker]);
    const [charge,payment,refund] = entries;
    const lines = [
      [charge,policy,"charge","1000.00",null,"01"],
      [payment,paymentPolicy,"payment","800.00",null,"02"],
      [refund,paymentPolicy,"refund","-100.00",payment,"03"],
    ].map(([id,policy_id,kind,amount,related_entry,day]) => ({
      id, policy_id, kind, amount, related_entry, application, passport_case: passport, reference: "synthetic-" + kind,
      entered_at: "2026-01-" + day + "T10:00:00Z", posted_at: "2026-01-" + day + "T11:00:00Z",
      reconciled_at: "2026-01-" + day + "T12:00:00Z",
    }));
    const summary = [{client:applicant,book:"recruitment",currency:"BDT",receivable:"DUE",records:3,opening:0,charged:1000,collected:800,refunded:100,reversed_charges:0,reversed_payments:0,closing:300}];
    const args = [org,batch,[maker,checker,reconciler],JSON.stringify(lines),JSON.stringify(summary)];
    const run = (params = args) => db.query("select global_private.import_historical_finance($1,$2,$3,$4,$5) as count",params);
    const snapshot = async () => (await db.query(
      "select (select count(*) from public.finance_entries where org_id=$1) entries,(select count(*) from global_private.posted_journals where org_id=$1) journals", [org],
    )).rows[0];
    const before = await snapshot();
    const scope = {project:"isolated-synthetic",organization:org,batch,digest:"synthetic-rehearsal"};
    const key = randomBytes(32);
    const batchSnapshot = async () => (await db.query("select global_private.historical_finance_snapshot($1,$2) as data",[org,batch])).rows[0].data;
    const backup = sealFinanceBackup(scope,key,{counts:before, batch:await batchSnapshot()});
    assert.throws(() => openFinanceBackup({...scope,organization:peer}, key, backup));
    assert.throws(() => openFinanceBackup(scope,key,{...backup,tag:randomBytes(16).toString("base64")}));
    await assert.rejects(run([...args.slice(0,4),JSON.stringify([{...summary[0],closing:301}])]), /reconciliation mismatch/);
    assert.deepEqual(await snapshot(), before);
    await assert.rejects(run([...args.slice(0,4),JSON.stringify([{...summary[0],receivable:"CASH"}])]), /receivable account mismatch/);
    await assert.rejects(run([peer,...args.slice(1)]), /reviewer authority/);
    assert.equal((await run()).rows[0].count,3);
    assert.equal((await run()).rows[0].count,0);
    await assert.rejects(run([...args.slice(0,4),JSON.stringify([{...summary[0],closing:305}])]), /digest conflict/);
    const facts = (await db.query(
      "select count(*)::int as entries, count(*) filter(where historical_passport_case=$2)::int as linked, count(*) filter(where historical_refund_of=$3)::int as refunds, min(posted_at)::text as first_posted, min(reconciled_at)::text as first_reconciled, max(encode(historical_digest,'hex')) digest from public.finance_entries where org_id=$1",
      [org,passport,payment],
    )).rows[0];
    assert.equal(facts.linked,3);
    assert.equal(facts.refunds,1);
    assert.match(facts.first_posted,/2026-01-01 11:00:00/);
    assert.match(facts.first_reconciled,/2026-01-01 12:00:00/);
    assert.deepEqual(await snapshot(), {entries:"3",journals:"3"});
    const excessive = {...lines[2],id:randomUUID(),amount:"-750.00",reference:"synthetic-over-refund"};
    await assert.rejects(run([org,randomUUID(),args[2],JSON.stringify([excessive]),args[4]]), /exceeds its source payment/);
    await assert.rejects(db.query("update public.finance_entries set reference='changed' where id=$1",[payment]), /immutable/);
    await assert.rejects(db.query(
      "insert into public.finance_entries(org_id,policy_id,policy_version,book,currency,amount,reference,retry_key,reversal_of,maker) values($1,$2,'1','recruitment','BDT',-800,'synthetic correction',gen_random_uuid(),$3,$4)",
      [org,paymentPolicy,payment,maker],
    ), /reviewed historical adjustment/);
    await db.query("begin");
    try {
      await db.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify({sub:maker,aal:"aal2"})]);
      await db.query("set local role authenticated");
      const desk = (await db.query("select public.global_finance_desk($1) as desk",[org])).rows[0].desk;
      assert.equal(desk.entries.length,3);
      assert.ok(desk.entries.every(entry=>entry.historical && !entry.canReverse));
      assert.equal((await db.query("select (public.global_journal_desk($1)->'journals') as journals",[org])).rows[0].journals.length,3);
      assert.equal((await db.query("select has_function_privilege('global_private.import_historical_finance(uuid,uuid,uuid[],jsonb,jsonb)','execute') as can_import")).rows[0].can_import,false);
    } finally { await db.query("rollback"); }
    await db.query("begin");
    try {
      await db.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify({sub:otherReviewer,aal:"aal2"})]);
      await db.query("set local role authenticated");
      await assert.rejects(db.query("select public.global_journal_desk($1)",[org]), {code:"42501"});
    } finally { await db.query("rollback"); }
    await assert.rejects(db.query("select global_private.rollback_historical_finance($1,$2,$3,$4)",[org,batch,randomBytes(32),reconciler]), /digest conflict/);
    const digest=Buffer.from(facts.digest,"hex");
    await assert.rejects(db.query("select global_private.rollback_historical_finance($1,$2,$3,$4)",[org,batch,digest,maker]), /independent reviewer/);
    assert.equal((await db.query("select global_private.rollback_historical_finance($1,$2,$3,$4) as count",[org,batch,digest,reconciler])).rows[0].count,3);
    assert.equal((await db.query("select global_private.rollback_historical_finance($1,$2,$3,$4) as count",[org,batch,digest,reconciler])).rows[0].count,0);
    assert.deepEqual({counts:await snapshot(),batch:await batchSnapshot()},openFinanceBackup(scope,key,backup));
    const audit = await db.query("select event from public.activity_log where org_id=$1 and resource=$2 order by id",[org,batch]);
    assert.deepEqual(audit.rows.map(row=>row.event),["finance.historical_import","finance.historical_rollback"]);
  } finally {
    await db.end();
    if (created) await admin.query("drop database " + scratch);
    await admin.end();
  }
});
