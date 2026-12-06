import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";

// The worker connections need committed fixtures. Clone the native rehearsal database
// into a disposable database so application records and migrations remain untouched.
test("two connections competing for the final contractual seat, branch and stored bytes admit exactly one", async () => {
  const config = { host: "127.0.0.1", port: 55435, user: "global_dev_owner",
    password: await readFile(".local/db-admin.password","utf8") };
  const admin = new pg.Client({ ...config, database: "template1" });
  await admin.connect();
  const database = "plg_capacity_qa_" + randomUUID().replaceAll("-","");
  const clients = [];
  let created = false;
  try {
    const directory = (await admin.query("show data_directory")).rows[0].data_directory;
    assert.equal(directory.replaceAll("\\","/").toLowerCase(),"d:/probash-link-global/.local/postgres");
    await admin.query("create database " + database + " template postgres");
    created = true;
    for (let i=0; i<3; i++) {
      const client = new pg.Client({ ...config, database });
      await client.connect();
      clients.push(client);
      await client.query("set statement_timeout='8s'");
    }
    const [setup, first, second] = clients;
    for (const file of ["013_corporate_hiring","016_organization_structure","034_subscription_packages","043_subscription_capacity"]) {
      await setup.query(await readFile("supabase/migrations/202612040"+file+".sql","utf8"));
    }
    await setup.query("create schema if not exists storage");
    await setup.query("create table storage.objects(bucket_id text,name text,metadata jsonb,unique(bucket_id,name))");
    await setup.query("create table storage.buckets(id text primary key,file_size_limit bigint)");
    await setup.query(await readFile("supabase/migrations/202612040044_subscription_document_capacity.sql","utf8"));
    const actors = Array.from({length:5},()=>randomUUID());
    await setup.query("insert into auth.users(id,email,email_confirmed_at) select id,id::text || '@example.invalid',now() from unnest($1::uuid[]) t(id)",[actors]);
    const org = randomUUID();
    await setup.query("insert into public.organizations(id,code,display_name,active) values($1,'QA-CAPACITY','QA capacity',true)",[org]);
    const offer = (await setup.query(`insert into global_private.subscription_offers
      (plan,version,label,period,amount,currency,modules,policy_ref,maker,publisher,published_at,seat_limit,branch_limit,storage_byte_limit)
      values('QA','1','Synthetic contract','monthly',0,'BDT',array['M03'],'QA contract',$1,$2,now(),1,1,12) returning id`,actors.slice(0,2))).rows[0].id;
    await setup.query(`insert into global_private.subscription_requests
      (id,org_id,offer,plan,trial,requester,agreement_ref,state,proposer,reviewer,start_at,end_at)
      values(gen_random_uuid(),$1,$2,'QA',false,$3,'QA agreement','active',$4,$5,now(),now()+interval '1 day')`,
      [org,offer,actors[2],actors[0],actors[1]]);
    async function contend(insert, pair) {
      await first.query("begin");
      await first.query(insert,[org,pair[0]]);
      const attempt = second.query(insert,[org,pair[1]]).then(()=>null,error=>error.code);
      // Observe actual blocking before allowing the first writer to commit.
      let blocked = false;
      const deadline = Date.now()+4500;
      while (!blocked && Date.now()<deadline) {
        blocked = (await setup.query("select $1::int=any(pg_blocking_pids($2::int)) waiting",
          [first.processID,second.processID])).rows[0].waiting;
        if (!blocked) await new Promise(resolve=>setTimeout(resolve,20));
      }
      await first.query("commit");
      assert.equal(await attempt,"23514");
      assert.ok(blocked,"The two growth transactions must overlap");
    }
    await contend("insert into public.memberships(org_id,person_id,active) values($1,$2,true)",actors.slice(3));
    await contend("insert into global_private.organization_units(id,org_id,kind,name) values(gen_random_uuid(),$1,'branch',$2)",["First branch","Second branch"]);
    const opportunity = randomUUID(), app = randomUUID();
    await setup.query("insert into public.opportunities(id,org_id,kind,title,location,summary) values($1,$2,'jobs','QA','QA','Synthetic intake')",[opportunity,org]);
    await setup.query("insert into public.applications(id,org_id,opportunity_id,applicant_id,statement) values($1,$2,$3,$4,'Synthetic statement')",[app,org,opportunity,actors[0]]);
    const prefix = actors[0]+"/"+app+"/";
    await contend("insert into storage.objects select 'global-private-applications',$2,jsonb_build_object('size',8) where $1::uuid is not null",
      [prefix+"a.pdf",prefix+"b.pdf"]);
    assert.equal((await setup.query("select count(*)::int n from storage.objects")).rows[0].n,1);
    assert.deepEqual((await setup.query(`select
      (select count(*)::int from public.memberships where org_id=$1 and active) seats,
      (select count(*)::int from global_private.organization_units where org_id=$1 and active) branches`,[org])).rows[0],
      {seats:1,branches:1});
  } finally {
    await Promise.allSettled(clients.map(client=>client.end()));
    try { if (created) await admin.query("drop database " + database); }
    finally { await admin.end(); }
  }
});
