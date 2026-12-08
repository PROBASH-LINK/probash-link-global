import test, { before, after, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import pg from "pg";

const tenant = "10000000-0000-4000-8000-000000000001";
const job = "20000000-0000-4000-8000-000000000001";
const career = "20000000-0000-4000-8000-000000000002";
const [clientA, clientB, reviewer, md, dmd, secondTenant] = Array.from(
  { length: 6 },
  () => randomUUID(),
);
let db;
before(async () => {
  db = new pg.Client({
    host: "127.0.0.1",
    port: 55435,
    database: "postgres",
    user: "global_dev_owner",
    password: await readFile(".local/db-admin.password", "utf8"),
  });
  await db.connect();
  const path = (await db.query("show data_directory")).rows[0].data_directory
    .replaceAll("\\", "/")
    .toLowerCase();
  assert.equal(path, "d:/probash-link-global/.local/postgres");
});
after(async () => {
  await db?.end();
});
beforeEach(async () => {
  await db.query("begin");
  await db.query(
    "insert into auth.users(id,email,email_confirmed_at) select uid,address,now() from unnest($1::uuid[],$2::text[]) f(uid,address)",
    [
      [clientA, clientB, reviewer, md, dmd],
      ["recipient@example.invalid", "other@example.invalid", "issuer@example.invalid", "first@example.invalid", "second@example.invalid"],
    ],
  );
  await db.query(
    "insert into public.organizations(id,code,display_name,active) values($1,$2,$2,true)",
    [secondTenant, secondTenant],
  );
  await db.query(
    "insert into public.executive_assignments values($1,'MD',true),($2,'DMD',true)",
    [md, dmd],
  );
  await db.query(
    "insert into public.memberships(org_id,person_id,active) values($1,$2,true)",
    [tenant, reviewer],
  );
  await db.query(
    "insert into public.entitlements values($1,'M10',now(),null)",
    [tenant],
  );
  await db.query(
    "insert into public.permission_grants values($1,$2,'recruitment.review',null)",
    [tenant, reviewer],
  );
});
afterEach(() => db.query("rollback"));
async function as(id, aal = "aal1") {
  await db.query("reset role");
  await db.query("select set_config('request.jwt.claims',$1,true)", [
    JSON.stringify({ sub: id, aal }),
  ]);
  await db.query("set local role authenticated");
}
async function submit(listing = job) {
  return (
    await db.query(
      "select public.global_apply($1,'Synthetic application statement') as id",
      [listing],
    )
  ).rows[0].id;
}
async function denied(sql, params = [], code = "42501") {
  await db.query("savepoint expected_denial");
  await assert.rejects(
    () => db.query(sql, params),
    (e) => e.code === code,
  );
  await db.query("rollback to savepoint expected_denial");
}
async function propose() {
  await as(md, "aal2");
  return (
    await db.query(
      "select public.global_propose($1,'M21',now()+interval '7 days') as id",
      [tenant],
    )
  ).rows[0].id;
}

test("public catalog only shows active published profiles", async () => {
  await db.query("set local role anon");
  const value = (await db.query("select public.global_catalog() c")).rows[0].c;
  assert.deepEqual(
    value.organizations.map((x) => x.name),
    ["Development Training Agency"],
  );
  assert.equal(value.listings.length, 2);
});
test("anonymous role cannot read applications or execute privileged actions", async () => {
  await db.query("set local role anon");
  await denied("select * from public.applications");
  await denied("select public.global_approve($1)", [randomUUID()]);
});
test("submission retries retain one application and one audit event", async () => {
  await as(clientA);
  const id = await submit();
  assert.equal(await submit(), id);
  await db.query("reset role");
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from public.activity_log where resource=$1",
        [id],
      )
    ).rows[0].n,
    1,
  );
});
test("applicants see only their own tracking", async () => {
  await as(clientA);
  await submit();
  assert.equal(
    (await db.query("select public.global_tracking() t")).rows[0].t.length,
    1,
  );
  await as(clientB);
  assert.equal(
    (await db.query("select public.global_tracking() t")).rows[0].t.length,
    0,
  );
});
test("unverified identity cannot apply", async () => {
  await db.query("update auth.users set email_confirmed_at=null where id=$1", [
    clientA,
  ]);
  await as(clientA);
  await denied(
    "select public.global_apply($1,'Synthetic application statement')",
    [job],
  );
});
test("organization queue separates overseas and corporate review permissions", async () => {
  await as(clientA);
  await submit();
  await submit(career);
  await as(reviewer);
  const rows = (
    await db.query("select public.global_review_queue($1) q", [tenant])
  ).rows[0].q;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].kind, "jobs");
  await denied("select public.global_review_queue($1)", [secondTenant]);
});
test("authorized decisions are current-state checked and visible in tracking", async () => {
  await as(clientA);
  const id = await submit();
  await as(reviewer);
  await db.query(
    "select public.global_review($1,$2,'submitted','under_review')",
    [tenant, id],
  );
  await denied(
    "select public.global_review($1,$2,'submitted','rejected')",
    [tenant, id],
    "P0001",
  );
  await as(clientA);
  assert.equal(
    (await db.query("select public.global_tracking() t")).rows[0].t[0].status,
    "under_review",
  );
});
test("membership revocation takes effect before next operation", async () => {
  await as(reviewer);
  await db.query("select public.global_review_queue($1)", [tenant]);
  await db.query("reset role");
  await db.query(
    "update public.memberships set active=false where person_id=$1",
    [reviewer],
  );
  await as(reviewer);
  await denied("select public.global_review_queue($1)", [tenant]);
});
test("complaint intake is private and works without organization subscription", async () => {
  await as(clientA);
  const key = randomUUID(),
    args = [
      key,
      "complaint",
      "Synthetic complaint",
      "Confidential training case",
    ];
  const sql = "select public.global_request($1,$2,$3,$4) id";
  const first = await db.query(sql, args);
  assert.equal((await db.query(sql, args)).rows[0].id, first.rows[0].id);
  await denied(
    sql,
    [key, "travel", "Synthetic enquiry", "Different request payload"],
    "P0001",
  );
  await as(clientB);
  assert.equal(
    (await db.query("select * from public.service_requests")).rowCount,
    0,
  );
});
test("AAL1 executive cannot open the approval queue", async () => {
  await as(md);
  await denied("select public.global_executive_queue()");
});
test("proposer cannot approve their own protected request", async () => {
  const id = await propose();
  await denied("select public.global_approve($1)", [id]);
});
test("independent verified executive activates once and records both actors", async () => {
  const id = await propose();
  await as(dmd, "aal2");
  await db.query("select public.global_approve($1)", [id]);
  await denied("select public.global_approve($1)", [id]);
  await db.query("reset role");
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from public.entitlements where org_id=$1 and module='M21'",
        [tenant],
      )
    ).rows[0].n,
    1,
  );
  assert.equal(
    (
      await db.query(
        "select count(distinct actor)::int n from public.activity_log where resource=$1",
        [id],
      )
    ).rows[0].n,
    2,
  );
});
test("expired approval cannot execute", async () => {
  const id = await propose();
  await db.query("reset role");
  await db.query(
    "update public.governance_changes set expires_at=now()-interval '1 minute' where id=$1",
    [id],
  );
  await as(dmd, "aal2");
  await denied("select public.global_approve($1)", [id]);
});
test("revoking proposer blocks the outstanding protected change", async () => {
  const id = await propose();
  await db.query("reset role");
  await db.query(
    "update public.executive_assignments set active=false where person_id=$1",
    [md],
  );
  await as(dmd, "aal2");
  await denied("select public.global_approve($1)", [id]);
});
test("restricted web login can record, retry and rate-limit synthetic intake without reading it", async () => {
  await db.query("set local role global_public_web");
  const key = randomUUID(),
    bucket = "a".repeat(64),
    sql =
      "select global_private.contact_submit($1,$2,'support','fixture@example.invalid','Synthetic subject')";
  await db.query(sql, [key, bucket]);
  await db.query(sql, [key, bucket]);
  for (let i = 0; i < 4; i++) await db.query(sql, [randomUUID(), bucket]);
  await denied(sql, [randomUUID(), bucket], "PL429");
  await denied("select * from global_private.contact_intake");
  await db.query("reset role");
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from global_private.contact_intake where throttle_key=$1",
        [bucket],
      )
    ).rows[0].n,
    5,
  );
});
async function grant(org, person, domain, capability) {
  await db.query("reset role");
  await db.query(
    "insert into public.memberships(org_id,person_id,active) values ($1,$2,true) on conflict do nothing",
    [org, person],
  );
  await db.query(
    "insert into public.entitlements values($1,$2,now(),null) on conflict do nothing",
    [org, domain],
  );
  await db.query(
    "insert into public.permission_grants values($1,$2,$3,null) on conflict do nothing",
    [org, person, capability],
  );
}
test("CRM allocates eligible staff evenly and retains the assignee on duplicate intake", async () => {
  await grant(tenant, reviewer, "M09", "crm.intake");
  for (const person of [clientA, clientB]) {
    await grant(tenant, person, "M09", "crm.assigned");
    await as(person);
    await db.query("select public.global_crm_availability($1,true)", [tenant]);
  }
  await as(reviewer);
  const intake = "select public.global_crm_intake($1,$2,'Training lead') id";
  const a = (await db.query(intake, [tenant, "fixture-A"])).rows[0].id;
  await db.query(intake, [tenant, "fixture-B"]);
  assert.equal((await db.query(intake, [tenant, "fixture-A"])).rows[0].id, a);
  for (const person of [clientA, clientB]) {
    await as(person);
    const rows = (
      await db.query("select public.global_crm_queue($1) q", [tenant])
    ).rows[0].q.leads;
    assert.equal(rows.length, 1);
    assert.equal(rows[0].mine, true);
    await db.query(
      "select public.global_crm_progress($1,$2,'new','contacted')",
      [tenant, rows[0].id],
    );
  }
  await as(reviewer);
  await denied("select public.global_crm_queue($1)", [secondTenant]);
});
test("CRM retains pending enquiry when no eligible agent is available", async () => {
  await grant(tenant, reviewer, "M09", "crm.intake");
  await as(reviewer);
  await db.query(
    "select public.global_crm_intake($1,'test-source','New enquiry')",
    [tenant],
  );
  const row = (await db.query("select public.global_crm_queue($1) q", [tenant]))
    .rows[0].q.leads[0];
  assert.equal(row.assigned, false);
});
async function custodyFixture() {
  await as(clientA);
  const application = await submit();
  await db.query("reset role");
  await db.query(
    "update public.applications set status='shortlisted' where id=$1",
    [application],
  );
  await grant(tenant, reviewer, "M14", "processing.send");
  await grant(secondTenant, clientB, "M14", "processing.receive");
  const agreement = (
    await db.query(
      "insert into public.processing_agreements(source_org,processing_org,licensed_agency,designated_officer,valid_from,valid_until,approved) values($1,$2,$2,$3,now(),now()+interval '30 days',true) returning id",
      [tenant, secondTenant, clientB],
    )
  ).rows[0].id;
  await as(reviewer);
  const id = (
    await db.query(
      "select public.global_processing_request($1,$2,$3,now()+interval '5 days','request-01') as id",
      [tenant, application, agreement],
    )
  ).rows[0].id;
  return { id, application, agreement };
}
test("processing acceptance, handover, receiving and return preserve original ownership and six receipts", async () => {
  const { id, application } = await custodyFixture();
  const step = "select public.global_custody_step($1,$2,$3,$4)";
  await denied(step, [tenant, id, "received", "invalid-receipt"]);
  for (const [person, org, status] of [
    [clientB, secondTenant, "accepted"],
    [reviewer, tenant, "offered"],
    [clientB, secondTenant, "received"],
    [clientB, secondTenant, "return_offered"],
    [reviewer, tenant, "returned"],
  ]) {
    await as(person);
    await db.query(step, [org, id, status, "receipt-" + status]);
  }
  const item = (
    await db.query("select public.global_processing_desk($1) q", [tenant])
  ).rows[0].q.cases[0];
  assert.equal(item.mine, true);
  assert.equal(item.history.length, 6);
  assert.equal(item.status, "returned");
  await db.query("reset role");
  assert.equal(
    (
      await db.query("select org_id from public.applications where id=$1", [
        application,
      ])
    ).rows[0].org_id,
    tenant,
  );
});
test("external officer access is case-bound and ends with the agreement", async () => {
  const { id, agreement } = await custodyFixture();
  await grant(secondTenant, dmd, "M14", "processing.receive");
  await as(dmd);
  assert.equal(
    (
      await db.query("select public.global_processing_desk($1) q", [
        secondTenant,
      ])
    ).rows[0].q.cases.length,
    0,
  );
  await denied(
    "select public.global_custody_step($1,$2,'accepted','receipt-other')",
    [secondTenant, id],
  );
  await db.query("reset role");
  await db.query(
    "update public.processing_agreements set approved=false where id=$1",
    [agreement],
  );
  await as(clientB);
  await denied(
    "select public.global_custody_step($1,$2,'accepted','receipt-revoked')",
    [secondTenant, id],
  );
});
async function financeFixture() {
  await grant(tenant, clientA, "M20", "finance.enter");
  await grant(tenant, clientB, "M20", "finance.approve");
  await grant(tenant, reviewer, "M20", "finance.reconcile");
  const policy = (
    await db.query(
      "insert into public.finance_policies(org_id,book,label,version,currency,amount,effective_from,approved) values($1,'recruitment','Synthetic fixture','TEST-1','BDT',123.45,now(),true) returning id",
      [tenant],
    )
  ).rows[0].id;
  await as(clientA);
  return policy;
}
test("posting and reconciliation require three separate identities; a reversal nets the amount to zero", async () => {
  const policy = await financeFixture(),
    key = randomUUID();
  const enter = "select public.global_finance_enter($1,$2,$3,$4,$5) id";
  const args = [tenant, policy, null, "fixture-receipt", key],
    entry = (await db.query(enter, args)).rows[0].id;
  assert.equal((await db.query(enter, args)).rows[0].id, entry);
  await grant(tenant, clientA, "M20", "finance.approve");
  await as(clientA);
  await denied("select public.global_finance_confirm($1,$2,'post')", [
    tenant,
    entry,
  ]);
  await as(clientB);
  await db.query("select public.global_finance_confirm($1,$2,'post')", [
    tenant,
    entry,
  ]);
  await grant(tenant, clientB, "M20", "finance.reconcile");
  await as(clientB);
  await denied("select public.global_finance_confirm($1,$2,'reconcile')", [
    tenant,
    entry,
  ]);
  await as(reviewer);
  await db.query("select public.global_finance_confirm($1,$2,'reconcile')", [
    tenant,
    entry,
  ]);
  await as(clientA);
  const reversal = (
    await db.query(enter, [
      tenant,
      null,
      entry,
      "fixture-correction",
      randomUUID(),
    ])
  ).rows[0].id;
  await as(clientB);
  await db.query("select public.global_finance_confirm($1,$2,'post')", [
    tenant,
    reversal,
  ]);
  await db.query("reset role");
  const posted = await db.query(
    "select sum(amount)::text balance,count(*)::int n from public.finance_entries where org_id=$1 and posted_at is not null",
    [tenant],
  );
  assert.equal(posted.rows[0].balance, "0.00");
  assert.equal(posted.rows[0].n, 2);
});
test("revoking policy prevents posting a pending entry and finance access remains tenant scoped", async () => {
  const policy = await financeFixture(),
    entry = (
      await db.query(
        "select public.global_finance_enter($1,$2,null,'fixture-receipt',$3) as id",
        [tenant, policy, randomUUID()],
      )
    ).rows[0].id;
  await db.query("reset role");
  await db.query(
    "update public.finance_policies set approved=false where id=$1",
    [policy],
  );
  await as(clientB);
  await denied("select public.global_finance_confirm($1,$2,'post')", [
    tenant,
    entry,
  ]);
  await denied("select public.global_finance_desk($1)", [secondTenant]);
});
test("country workflow requires independently verified employment, contract, reconciliation and resolved dispute before closure", async () => {
  await as(clientA);
  const application = await submit();
  await db.query("reset role");
  await db.query(
    "update public.applications set status='shortlisted' where id=$1",
    [application],
  );
  await grant(tenant, reviewer, "M19", "case.manage");
  await grant(tenant, reviewer, "M19", "case.close");
  for (const domain of ["M17", "M18", "M20"]) {
    await grant(tenant, clientB, domain, "stage.record");
    await grant(tenant, md, domain, "stage.verify");
  }
  await grant(tenant, reviewer, "M22", "dispute.resolve");
  await grant(tenant, dmd, "M22", "dispute.resolve");
  const w = (
    await db.query(
      "insert into public.country_workflows(country,version,approved) values('ZZ','TEST-1',true) returning id",
    )
  ).rows[0].id;
  const stages = [
    ["arrival", "M17"],
    ["employment_verified", "M18"],
    ["contract_verified", "M18"],
    ["financial_reconciliation", "M20"],
  ];
  for (const [i, [code, domain]] of stages.entries())
    await db.query("insert into public.country_stages values($1,$2,$3,$3,$4)", [
      w,
      i + 1,
      code,
      domain,
    ]);
  await as(reviewer);
  const id = (
    await db.query(
      "select public.global_case_open($1,$2,$3,$4,now()+interval '10 days') id",
      [tenant, application, w, clientB],
    )
  ).rows[0].id;

  await rehearseAccountMigration();
  const assignmentMigration = (await readFile("supabase/migrations/202612040021_stage_assignments.sql", "utf8")).trim();
  await db.query(assignmentMigration.slice(6,-7));
  await grant(tenant,reviewer,"M17","stage.record");
  await as(reviewer);
  const assignments = (await db.query("select public.global_stage_assignments($1) rows",[tenant])).rows[0].rows;
  const first = assignments.find(row => row.item===id && row.step===1);
  assert.ok(first.choices.some(choice => choice.id===reviewer));
  const assign = "select public.global_assign_stage($1,$2,1,$3,$4,$5,$6)";
  const nextDue = "2099-12-01T12:00:00Z";
  await denied(assign,[tenant,id,dmd,nextDue,first.officer,first.due]);
  await db.query(assign,[tenant,id,reviewer,nextDue,first.officer,first.due]);
  await db.query(assign,[tenant,id,reviewer,nextDue,first.officer,first.due]);
  await denied(assign,[tenant,id,clientB,first.due,first.officer,first.due],"40001");
  await db.query(assign,[tenant,id,clientB,first.due,reviewer,nextDue]);
  await as(clientA);
  assert.deepEqual((await db.query("select public.global_stage_assignments($1) rows",[tenant])).rows[0].rows,[]);
  await db.query("reset role");
  const arrivalSql = (await readFile("supabase/migrations/202612040025_post_arrival.sql","utf8")).trim();
  await db.query(arrivalSql.slice(6,-7));
  const report = "select public.global_post_arrival($1,$2,$3,$4)";
  const review = "select public.global_review_arrival($1,$2,$3,$4)";
  const attempt = randomUUID(), wrong = randomUUID();
  await as(clientB);await denied(report,[id,wrong,"arrival","TEST-ARRIVAL"]);
  await as(clientA);
  assert.equal((await db.query("select public.global_my_arrival_options() o")).rows[0].o.length,4);
  await db.query(report,[id,attempt,"arrival","TEST-ARRIVAL"]);
  await db.query(report,[id,attempt,"arrival","TEST-ARRIVAL"]);
  await denied(review,[tenant,attempt,"verified","TEST-CHECK"]);
  await as(md);
  await denied(review,[secondTenant,attempt,"verified","TEST-CHECK"]);
  await db.query(review,[tenant,attempt,"returned","TEST-CORRECTION"]);
  await as(clientA);
  const correction=randomUUID();
  await db.query(report,[id,correction,"arrival","TEST-CORRECTED"]);
  await as(md);await db.query(review,[tenant,correction,"verified","TEST-CHECK"]);
  await as(clientA);
  assert.equal((await db.query("select public.global_arrival_reports(null) r")).rows[0].r.length,2);
  const pending = randomUUID(), joining = randomUUID();
  await db.query(report,[id,pending,"employment_pending","TEST-PENDING"]);
  await db.query("reset role");
  await denied("update public.employment_cases set status='closed_successfully' where id=$1",[id],"23514");
  await as(clientA);await db.query(report,[id,joining,"joined","TEST-JOINED"]);
  await db.query("reset role");
  await denied("update public.employment_cases set status='closed_successfully' where id=$1",[id],"23514");
  await as(md);await db.query(review,[tenant,joining,"verified","TEST-JOINING-CHECK"]);
  await as(clientA);
  assert.equal((await db.query("select public.global_my_cases() q")).rows[0].q[0].status,"active");

  await as(clientA);
  assert.equal(
    (await db.query("select public.global_my_cases() q")).rows[0].q[0].stages
      .length,
    4,
  );
  const dispute = (
    await db.query(
      "select public.global_case_dispute($1,$2,'Synthetic confidential complaint') id",
      [id, reviewer],
    )
  ).rows[0].id;
  await as(clientB);
  await denied(
    "select public.global_stage_record($1,$2,3,'out-of-sequence',false)",
    [tenant, id],
  );
  for (let step = 1; step <= stages.length; step++) {
    await as(clientB);
    await db.query(
      "select public.global_stage_record($1,$2,$3,'synthetic-evidence',false)",
      [tenant, id, step],
    );
    await as(md, "aal2");
    await db.query("select public.global_stage_record($1,$2,$3,null,true)", [
      tenant,
      id,
      step,
    ]);
    if (step === 1) {
      await as(reviewer);
      await denied(
        "select public.global_case_close($1,$2)",
        [tenant, id],
        "P0001",
      );
    }
  }
  await as(reviewer);
  await denied("select public.global_case_close($1,$2)", [tenant, id], "P0001");
  await denied(
    "select public.global_resolve_dispute($1,$2,'resolved_with_compensation','test-resolution')",
    [tenant, dispute],
  );
  await as(dmd, "aal2");
  const desk = (
    await db.query("select public.global_case_desk($1) q", [tenant])
  ).rows[0].q;
  assert.equal(desk.cases[0].disputes.length, 1);
  await db.query(
    "select public.global_resolve_dispute($1,$2,'resolved_with_compensation','test-resolution')",
    [tenant, dispute],
  );
  await as(reviewer);
  await db.query("select public.global_case_close($1,$2)", [tenant, id]);
  await as(clientA);
  assert.equal(
    (await db.query("select public.global_my_cases() q")).rows[0].q[0].status,
    "closed_successfully",
  );
  await db.query(
    "select public.global_case_dispute($1,null,'Subsequent training concern')",
    [id],
  );
  assert.equal(
    (await db.query("select public.global_my_cases() q")).rows[0].q[0].status,
    "active",
  );
});

test("service request is matched to the chosen entitled provider and requires client acceptance before delivery", async () => {
  await grant(tenant, reviewer, "M23", "order.fulfil");
  const offer = (
    await db.query(
      "insert into public.service_offers(org_id,category,title,agreement_ref,approved,valid_until) values($1,'travel','Synthetic travel service','test-contract',true,now()+interval '30 days') returning id",
      [tenant],
    )
  ).rows[0].id;
  await as(clientA);
  const req = (
    await db.query(
      "select public.global_request($1,'travel','Trip enquiry','Synthetic group itinerary') id",
      [randomUUID()],
    )
  ).rows[0].id;
  const options = (await db.query("select public.global_order_options() q"))
    .rows[0].q;
  assert.equal(options.offers.length, 1);
  const order = (
    await db.query("select public.global_order_open($1,$2) id", [req, offer])
  ).rows[0].id;
  await as(clientB);
  await denied("select public.global_order_step($1,'accepted',null)", [order]);
  await as(reviewer);
  await db.query(
    "select public.global_order_quote($1,$2,'Synthetic itinerary details',100.25,'BDT',now()+interval '5 days')",
    [tenant, order],
  );
  await denied("select public.global_order_step($1,'delivered','receipt')", [
    order,
  ]);
  await as(clientA);
  await db.query("select public.global_order_step($1,'accepted',null)", [
    order,
  ]);
  await as(reviewer);
  await db.query(
    "select public.global_order_step($1,'delivered','training-delivery-ref')",
    [order],
  );
  await as(clientA);
  await db.query("select public.global_order_step($1,'completed',null)", [
    order,
  ]);
  const row = (await db.query("select public.global_orders(null) q")).rows[0]
    .q[0];
  assert.equal(row.status, "completed");
  assert.equal(row.amount, "100.25");
  await as(clientB);
  assert.equal(
    (await db.query("select public.global_orders(null) q")).rows[0].q.length,
    0,
  );
});

test("private document policy predicate binds verified owner and application", async () => {
  await as(clientA);
  const application = await submit();
  const filename = randomUUID() + ".pdf";
  const path = clientA + "/" + application + "/" + filename;
  const check = async (name) =>
    (
      await db.query("select global_private.own_application_file($1) allowed", [
        name,
      ])
    ).rows[0].allowed;
  assert.equal(await check(path), true);
  assert.equal(
    await check(clientA + "/" + randomUUID() + "/" + filename),
    false,
  );
  await as(clientB);
  assert.equal(await check(path), false);
  assert.equal(
    await check(clientB + "/" + application + "/" + filename),
    false,
  );
});

test("independent executive verifies organization legal identity without activating rights", async () => {
  await as(md, "aal2");
  const key = randomUUID(),
    submit = "select public.global_org_submit($1,$2,$3,$4) id",
    args = [key, "bd", "Synthetic Agency", "TST-91"];
  const id = (await db.query(submit, args)).rows[0].id;
  assert.equal((await db.query(submit, args)).rows[0].id, id);
  await denied(
    "select public.global_org_decide($1,'verified','independent-record')",
    [id],
  );
  await as(clientA);
  assert.equal(
    (await db.query("select public.global_org_registry() q")).rows[0].q.rows
      .length,
    0,
  );
  await as(dmd, "aal2");
  await db.query(
    "select public.global_org_decide($1,'verified','independent-record')",
    [id],
  );
  await db.query("reset role");
  const org = (
    await db.query(
      "select o.id,o.active,o.directory_visible from public.organizations o join public.organization_registrations r on r.org_id=o.id where r.id=$1",
      [id],
    )
  ).rows[0];
  assert.equal(org.active, false);
  assert.equal(org.directory_visible, false);
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from public.memberships where org_id=$1",
        [org.id],
      )
    ).rows[0].n,
    0,
  );
});
async function issueInvitation() {
  await grant(tenant, reviewer, "M04", "staff.invite");
  await as(reviewer);
  return (
    await db.query(
      "select public.global_staff_invite($1,'recipient@example.invalid','Field officer','membership.only') id",
      [tenant],
    )
  ).rows[0].id;
}
test("staff invitation binds only the intended verified existing identity and grants the stated scope once", async () => {
  const id = await issueInvitation();
  await as(clientB);
  await denied("select public.global_staff_accept($1)", [id]);
  await as(clientA);
  assert.equal(
    (await db.query("select public.global_staff_desk() q")).rows[0].q.invites
      .length,
    1,
  );
  await db.query("select public.global_staff_accept($1)", [id]);
  await denied("select public.global_staff_accept($1)", [id]);
  assert.equal(
    (await db.query("select public.global_workspaces() q")).rows[0].q
      .organizations.length,
    1,
  );
  await denied("select public.global_crm_queue($1)", [tenant]);
});
test("revoking issuer membership before invitation acceptance prevents activation", async () => {
  const id = await issueInvitation();
  await db.query("reset role");
  await db.query(
    "update public.memberships set active=false where org_id=$1 and person_id=$2",
    [tenant, reviewer],
  );
  await as(clientA);
  await denied("select public.global_staff_accept($1)", [id]);
});
test("revoked invitation cannot be accepted", async () => {
  const id = await issueInvitation();
  await db.query("select public.global_staff_revoke($1,$2)", [tenant, id]);
  await as(clientA);
  await denied("select public.global_staff_accept($1)", [id]);
});

const hiringStep = "select public.global_hiring_step($1,$2,$3,$4,$5,$6)";
async function shortlistCareer() {
  await db.query("reset role");
  // Exercise a pending migration inside this test's rollback transaction.
  const installed = await db.query("select to_regprocedure('public.global_hiring_desk(uuid)') is not null installed");
  if (!installed.rows[0].installed) {
    const sql = (await readFile("supabase/migrations/202612040013_corporate_hiring.sql", "utf8")).trim();
    assert.match(sql, /^begin;[\s\S]*commit;$/i);
    await db.query(sql.slice(6, -7));
  }
  await grant(tenant, reviewer, "M21", "careers.review");
  await as(clientA);
  const id = await submit(career);
  await as(reviewer);
  await db.query("select public.global_review($1,$2,'submitted','under_review')", [tenant, id]);
  await db.query("select public.global_review($1,$2,'under_review','shortlisted')", [tenant, id]);
  return id;
}
async function hiringDesk(org = null) {
  return (await db.query("select public.global_hiring_desk($1) entries", [org])).rows[0].entries;
}
test("corporate hiring separates assessor, approver, applicant and employee access", async () => {
  const id = await shortlistCareer();
  const future = "2099-12-01T10:00:00Z";
  await grant(tenant, reviewer, "M21", "careers.approve");
  await grant(tenant, dmd, "M21", "careers.approve");
  await grant(tenant, dmd, "M21", "careers.onboard");
  await as(reviewer);
  assert.equal((await hiringDesk(tenant))[0].stage, "shortlisted");
  await db.query(hiringStep, [tenant, id, 0, "schedule", "Video interview", future]);
  await denied(hiringStep, [tenant, id, 0, "schedule", "Meeting room", future], "40001");
  await denied(hiringStep, [tenant, id, 1, "recommend", "Synthetic assessment", null]);
  await db.query("reset role");
  await db.query("update global_private.career_hiring set interview_at=now()-interval '1 hour' where application_id=$1", [id]);
  await as(reviewer);
  await db.query(hiringStep, [tenant, id, 1, "recommend", "Synthetic assessment", null]);
  assert.equal((await hiringDesk(tenant))[0].approve, false);
  await denied(hiringStep, [tenant, id, 2, "offer", "Synthetic offer terms", future]);
  await as(dmd);
  await db.query(hiringStep, [tenant, id, 2, "offer", "Synthetic offer terms", future]);
  await denied(hiringStep, [tenant, id, 3, "onboard", "TEST-REF", null]);
  await as(clientB);
  assert.deepEqual(await hiringDesk(), []);
  await denied(hiringStep, [null, id, 3, "accept", null, null]);
  await as(clientA);
  const offer = (await hiringDesk())[0];
  assert.equal(offer.assessment, null);
  assert.equal(offer.terms, "Synthetic offer terms");
  await db.query(hiringStep, [null, id, 3, "accept", null, null]);
  await as(dmd);
  await db.query(hiringStep, [tenant, id, 4, "onboard", "TEST-REF", null]);
  await denied(hiringStep, [tenant, id, 5, "onboard", "TEST-REF", null]);
  await as(clientA);
  assert.equal((await hiringDesk())[0].stage, "onboarded");
  assert.deepEqual((await db.query("select public.global_workspaces() w")).rows[0].w.organizations, []);
  await db.query("reset role");
  assert.equal((await db.query("select count(*)::int n from global_private.corporate_employees where application_id=$1", [id])).rows[0].n, 1);
  assert.equal((await db.query("select count(*)::int n from public.activity_log where resource=$1 and event like 'careers.%'", [id])).rows[0].n, 5);
  const migration = (await readFile("supabase/migrations/202612040019_hire_membership.sql", "utf8")).trim();
  await db.query(migration.slice(6,-7));
  const inviteHire = "select public.global_invite_hire($1,$2)";
  await as(dmd);
  await denied(inviteHire,[tenant,id]);
  await grant(tenant,dmd,"M04","staff.invite");
  await as(dmd);
  await db.query(inviteHire,[tenant,id]);
  await db.query(inviteHire,[tenant,id]);
  await db.query("reset role");
  const invites = (await db.query("select invitation_id from global_private.hire_invitations where application_id=$1",[id])).rows;
  assert.equal(invites.length,1);
  const invite = invites[0].invitation_id;
  await denied("update public.staff_invitations set status='accepted',recipient=$2 where id=$1",[invite,clientB]);
  await as(clientB);
  await denied("select public.global_staff_accept($1)",[invite]);
  await as(clientA);
  await db.query("select public.global_staff_accept($1)",[invite]);
  assert.equal((await db.query("select public.global_workspaces() w")).rows[0].w.organizations[0].id,tenant);
  await db.query("reset role");
  assert.equal((await db.query("select count(*)::int n from public.permission_grants where person_id=$1",[clientA])).rows[0].n,0);

});
test("corporate hiring enforces tenant scope, offer expiry and applicant withdrawal", async () => {
  const id = await shortlistCareer();
  await grant(secondTenant, clientB, "M21", "careers.review");
  await as(clientB);
  await denied("select public.global_hiring_desk($1)", [tenant]);
  assert.deepEqual(await hiringDesk(secondTenant), []);
  await denied(hiringStep, [secondTenant, id, 0, "schedule", "Interview room", "2099-01-01"]);
  await db.query("reset role");
  await db.query("insert into global_private.career_hiring(application_id,stage,offer_until) values($1,'offered',now()-interval '1 day')", [id]);
  await as(clientA);
  assert.equal((await hiringDesk())[0].stage, "expired");
  await denied(hiringStep, [null, id, 1, "accept", null, null]);
  await db.query("reset role");
  await db.query("update global_private.career_hiring set stage='scheduled' where application_id=$1", [id]);
  await as(clientA);
  await db.query(hiringStep, [null, id, 1, "withdraw", null, null]);
  assert.equal((await hiringDesk())[0].stage, "withdrawn");
  await as(reviewer);
  await denied(hiringStep, [tenant, id, 2, "schedule", "Interview room", "2099-01-01"]);
});

async function rehearseAccountMigration() {
  await db.query("reset role");
  const check = await db.query("select to_regprocedure('public.global_my_account()') is not null installed");
  if (!check.rows[0].installed) {
    const sql = (await readFile("supabase/migrations/202612040014_account_identity.sql", "utf8")).trim();
    assert.match(sql, /^begin;[\s\S]*commit;$/i);
    await db.query(sql.slice(6,-7));
  }
}
test("account settings are owner-scoped and peer authority is protected", async () => {
  await rehearseAccountMigration();
  await as(md, "aal2");
  await db.query("select public.global_save_my_profile('Founder fixture','+8801234567890',0)");
  const desk=async()=> (await db.query("select public.global_my_account() a")).rows[0].a;
  assert.equal((await desk()).office, "platform_founder");
  await denied("select public.global_save_my_profile('Stale','',0)", [], "40001");
  await denied("select * from global_private.account_profiles");
  await denied("update public.executive_assignments set active=false where person_id=$1",[dmd]);
  await as(dmd,"aal2");
  assert.equal((await desk()).office,"platform_executive");
  assert.equal((await desk()).name,null);
  assert.deepEqual((await desk()).events,[]);

  await as(md,"aal2");
  assert.equal((await desk()).office,"platform_founder");
  assert.equal((await desk()).revision,1);
  assert.equal((await desk()).events[0].event,"account.profile_saved");
});
test("executive bootstrap requires two distinct verified factors and cannot replace a binding", async () => {
  await rehearseAccountMigration();
  await db.query("delete from public.executive_assignments where person_id=any($1::uuid[])",[[md,dmd]]);
  await db.query("create table if not exists auth.mfa_factors(user_id uuid,factor_type text,status text)");
  const command="select global_private.provision_executives($1,$2)";
  const emails=["first@example.invalid","second@example.invalid"];
  await denied(command,emails,"P0002");
  await db.query("insert into auth.mfa_factors(user_id,factor_type,status) select p,'totp','verified' from unnest($1::uuid[]) p",[[md,dmd]]);
  await db.query(command,emails);
  await db.query(command,emails);
  await denied(command,[emails[1],emails[0]],"P0001");
  assert.equal((await db.query("select count(*)::int n from global_private.executive_binding_audit")).rows[0].n,2);
  await as(md,"aal2");
  await denied(command,emails);
});

test("verified email change requires recent primary authentication, fresh MFA and the matching pending address", async () => {
  await rehearseAccountMigration();
  await db.query("alter table auth.users add column if not exists email_change text");
  if (!(await db.query("select to_regprocedure('public.global_request_my_email(text)') is not null ready")).rows[0].ready) {
    const sql=(await readFile("supabase/migrations/202612040015_secure_email.sql","utf8")).trim();
    assert.match(sql,/^begin;[\s\S]*commit;$/i);
    await db.query(sql.slice(6,-7));
  }
  const email="new-executive@example.invalid";
  const request="select public.global_request_my_email($1)";
  await as(md,"aal2");
  await denied(request,[email]);
  const now=Math.floor(Date.now()/1000);
  const claims=(primaryAt,totpAt)=>JSON.stringify({sub:md,aal:"aal2",amr:[{method:"password",timestamp:primaryAt},{method:"totp",timestamp:totpAt}]});
  await db.query("select set_config('request.jwt.claims',$1,true)",[claims(now-1200,now)]);
  await denied(request,[email]);
  await db.query("select set_config('request.jwt.claims',$1,true)",[claims(now,now)]);
  await db.query(request,[email]);
  await db.query("reset role");
  await denied("update auth.users set email=$2 where id=$1",[md,email]);
  await denied("update auth.users set email_change=$2 where id=$1",[dmd,email]);
  await db.query("update auth.users set email_change=$2 where id=$1",[md,email]);
  await denied("update auth.users set email='wrong@example.invalid' where id=$1",[md]);
  await db.query("update auth.users set email=$2,email_change='' where id=$1",[md,email]);
  await as(md,"aal2");
  const self=(await db.query("select public.global_my_account() a")).rows[0].a;
  assert.equal(self.office,"platform_founder");
  assert.ok(self.events.some(e=>e.event==="account.email_changed"));
});

test("organization structure isolates branches, prevents stale changes and protects active departments", async () => {
  await db.query("reset role");
  for (const [rpc,file] of [
    ["public.global_hiring_desk(uuid)","202612040013_corporate_hiring.sql"],
    ["public.global_structure_desk(uuid)","202612040016_organization_structure.sql"],
  ]) {
    if (!(await db.query("select to_regprocedure($1) is not null installed", [rpc])).rows[0].installed) {
      const sql=(await readFile("supabase/migrations/"+file,"utf8")).trim();
      assert.match(sql,/^begin;[\s\S]*commit;$/i);
      await db.query(sql.slice(6,-7));
    }
  }
  const branch=randomUUID(), dept=randomUUID();
  const step="select public.global_structure_change($1,$2,$3,$4,$5,$6)";
  await grant(tenant,reviewer,"M03","organization.structure");
  await grant(secondTenant,clientB,"M03","organization.structure");
  await as(reviewer);
  const create=[tenant,branch,"branch","Training HQ",null,0];
  await db.query(step,create);await db.query(step,create);
  await as(clientB);
  await denied("select public.global_structure_desk($1)",[tenant]);
  await denied(step,[secondTenant,dept,"department","Operations",branch,0]);
  await as(reviewer);
  await db.query(step,[tenant,dept,"department","Operations",branch,0]);
  await denied(step,[tenant,branch,"archive",null,null,1],"P0001");
  await db.query(step,[tenant,dept,"rename","Client services",null,1]);
  await denied(step,[tenant,dept,"rename","Stale update",null,1],"40001");
  await db.query(step,[tenant,dept,"archive",null,null,2]);
  await db.query(step,[tenant,branch,"archive",null,null,1]);
  const units=(await db.query("select public.global_structure_desk($1) u",[tenant])).rows[0].u;
  assert.equal(units.length,2);assert.ok(units.every(u=>u.active===false));
  await db.query("reset role");
  await db.query("update public.memberships set active=false where org_id=$1 and person_id=$2",[tenant,reviewer]);
  await as(reviewer);await denied("select public.global_structure_desk($1)",[tenant]);
});

async function rehearseStaffPlacement() {
  await rehearseAccountMigration();
  for (const [rpc, file] of [
    ["public.global_hiring_desk(uuid)", "202612040013_corporate_hiring.sql"],
    ["public.global_structure_desk(uuid)", "202612040016_organization_structure.sql"],
    ["public.global_placement_desk(uuid)", "202612040017_employee_placement.sql"],
  ]) {
    if (!(await db.query("select to_regprocedure($1) is not null installed", [rpc])).rows[0].installed) {
      const sql = (await readFile("supabase/migrations/" + file, "utf8")).trim();
      assert.match(sql, /^begin;[\s\S]*commit;$/i);
      await db.query(sql.slice(6, -7));
    }
  }
}
test("employee placement follows active membership and limits roster and workspace visibility", async () => {
  await rehearseStaffPlacement();
  const branch = randomUUID(), dept = randomUUID(), foreign = randomUUID();
  await grant(tenant, reviewer, "M04", "staff.place");
  await grant(tenant, reviewer, "M03", "organization.structure");
  await grant(tenant, clientA, "M09", "crm.assigned");
  await grant(tenant, md, "M09", "crm.assigned");
  await grant(secondTenant, clientB, "M03", "organization.structure");
  const structure = "select public.global_structure_change($1,$2,$3,$4,$5,$6)";
  const move = "select public.global_place_employee($1,$2,$3,$4)";
  const desk = "select public.global_placement_desk($1) d";
  const rights = async () => (await db.query("select public.global_workspace_access($1) d", [tenant])).rows[0].d;
  await as(clientB);
  await db.query(structure, [secondTenant, foreign, "branch", "Elsewhere", null, 0]);
  await as(reviewer);
  await db.query(structure, [tenant, branch, "branch", "North", null, 0]);
  await db.query(structure, [tenant, dept, "department", "Operations", branch, 0]);
  const roster = (await db.query(desk, [tenant])).rows[0].d;
  assert.equal(roster.employees.length, 1);
  await denied(move, [tenant, reviewer, branch, 0]);
  assert.equal((await rights()).placement, true);
  await denied(move, [tenant, md, dept, 0]);
  await denied(move, [tenant, clientB, dept, 0]);
  await denied(move, [tenant, clientA, foreign, 0]);
  await db.query(move, [tenant, clientA, branch, 0]);
  await db.query(move, [tenant, clientA, dept, 1]);
  await db.query(move, [tenant, clientA, dept, 1]);
  await denied(move, [tenant, clientA, null, 0], "40001");
  await denied(structure, [tenant, dept, "archive", null, null, 1], "23514");
  await as(clientA);
  await denied(desk, [tenant]);
  await denied(move, [tenant, clientA, null, 2]);
  assert.equal((await rights()).unitName, "North / Operations");
  assert.equal((await rights()).placement, false);
  await as(clientB);
  assert.equal((await rights()).unitName, null);
  await as(reviewer);
  await db.query(move, [tenant, clientA, null, 2]);
  await db.query(structure, [tenant, dept, "archive", null, null, 1]);
  await denied(move, [tenant, clientA, dept, 3]);
  await db.query("reset role");
  await db.query("update public.memberships set active=false where org_id=$1 and person_id=$2", [tenant,clientA]);
  await as(reviewer);
  await denied(move, [tenant, clientA, branch, 3]);
  assert.equal((await db.query(desk, [tenant])).rows[0].d.employees.length, 0);
});

test("central CRM balances eligible organizations, retains ownership and requires referral consent", async () => {
  const sql = (await readFile("supabase/migrations/202612040018_central_crm.sql","utf8")).trim();
  await db.query(sql.slice(6,-7));
  const route = "select public.global_central_crm('phone',$1,$2,$3) id";
  const title = "Synthetic central enquiry";
  for (const [org, worker] of [[tenant,clientA],[secondTenant,clientB]]) {
    await grant(org, reviewer, "M08", "crm.route");
    await grant(org, reviewer, "M09", "crm.intake");
    await grant(org, worker, "M09", "crm.assigned");
  }
  await as(reviewer);
  await denied(route,["ref-one", title, true],"P0002");
  await denied(route,["ref-one", title, false]);
  for (const [org, worker] of [[tenant,clientA],[secondTenant,clientB]]) {
    await as(worker);
    await db.query("select public.global_crm_availability($1,true)",[org]);
  }
  await as(reviewer);
  const original = (await db.query(route,["ref-one",title,true])).rows[0].id;
  assert.equal((await db.query(route,["ref-one",title,true])).rows[0].id,original);
  await denied(route,["ref-one","Different enquiry",true],"23505");
  await db.query(route,["ref-two",title,true]);
  await db.query("reset role");
  const leads = (await db.query("select org_id,assignee from public.crm_leads where subject=$1",[title])).rows;
  assert.deepEqual(new Map(leads.map(l=>[l.org_id,l.assignee])),new Map([[tenant,clientA],[secondTenant,clientB]]));
  await as(clientA);
  await denied(route,["ref-one",title,true]);
  await denied("select * from global_private.central_crm_routes");
  assert.equal((await db.query("select public.global_central_crm_access() ok")).rows[0].ok,false);
});

test("medical and visa stage payments require the configured policy and reconciled evidence", async () => {
  const sql = (await readFile("supabase/migrations/202612040020_case_stage_fees.sql","utf8")).trim();
  await db.query(sql.slice(6,-7));
  await as(clientA);
  const application = await submit();
  await grant(tenant,reviewer,"M20","finance.enter");
  await grant(tenant,md,"M20","finance.approve");
  await grant(tenant,dmd,"M20","finance.reconcile");
  for (const module of ["M13","M15"]) {
    await grant(tenant,clientB,module,"stage.record");
    await grant(tenant,md,module,"stage.verify");
  }
  const workflow = randomUUID(), item = randomUUID(), policy = randomUUID();
  await db.query("insert into public.country_workflows(id,country,version,approved) values($1,'ZZ','payment-fixture',true)",[workflow]);
  await db.query("insert into public.country_stages values($1,1,'medical','Medical','M13'),($1,2,'visa','Visa','M15')",[workflow]);
  await db.query("insert into public.finance_policies(id,org_id,book,label,version,currency,amount,effective_from,approved) values($1,$2,'recruitment','Fixture only','TEST','BDT',12.34,now(),true)",[policy,tenant]);
  await db.query("insert into global_private.workflow_stage_fees values($1,$2,1,$3),($1,$2,2,$3)",[tenant,workflow,policy]);
  await db.query("insert into public.employment_cases(id,application_id,workflow_id,owner_org) values($1,$2,$3,$4)",[item,application,workflow,tenant]);
  await db.query("insert into public.case_stages(case_id,owner_org,position,code,label,domain,responsible,due_at) select $1,$2,position,code,label,domain,$3,now()+interval '1 day' from public.country_stages where workflow_id=$4",[item,tenant,clientB,workflow]);
  const enter = "select public.global_case_fee_enter($1,$2,$3,$4,$5) id";
  const record = "select public.global_stage_record($1,$2,$3,$4,$5)";
  const key = randomUUID(), args = [tenant,item,1,"TEST-RECEIPT",key];
  await as(clientB);
  await denied(enter,args);
  await db.query(record,[tenant,item,1,"MEDICAL-REF",false]);
  await as(md);
  await denied(record,[tenant,item,1,null,true],"23514");
  await as(reviewer);
  assert.equal((await db.query("select public.global_case_fee_desk($1) d",[tenant])).rows[0].d.length,2);
  const receipt = (await db.query(enter,args)).rows[0].id;
  assert.equal((await db.query(enter,args)).rows[0].id,receipt);
  await denied(enter,[tenant,item,2,"TEST-RECEIPT",key],"23505");
  await as(md);
  await db.query("select public.global_finance_confirm($1,$2,'post')",[tenant,receipt]);
  await denied(record,[tenant,item,1,null,true],"23514");
  await as(dmd);
  await db.query("select public.global_finance_confirm($1,$2,'reconcile')",[tenant,receipt]);
  await as(md);
  await db.query(record,[tenant,item,1,null,true]);
  await db.query("reset role");
  const clearanceSql = (await readFile("supabase/migrations/202612040024_clearance_results.sql","utf8")).trim();
  await db.query(clearanceSql.slice(6,-7));
  const clearance = "select public.global_clearance_result($1,$2,2,$3,$4,$5)";
  const attempt = randomUUID(), refused = [tenant,item,attempt,"refused","VISA-REF"];
  await as(clientA);
  await denied(clearance,refused);
  await as(clientB);
  await db.query(clearance,refused);
  await db.query(clearance,refused);
  await denied(clearance,[tenant,item,attempt,"cleared","VISA-REF"],"40001");
  await denied(record,[tenant,item,2,"VISA-REF",false],"23514");
  const status = (await db.query("select public.global_clearance_desk($1) results",[tenant])).rows[0].results;
  assert.equal(status[0].result,"refused");
  await db.query(clearance,[tenant,item,randomUUID(),"cleared","VISA-FINAL-REF"]);
  await as(md);
  await denied(record,[tenant,item,2,null,true],"23514");
  await as(reviewer);
  await db.query("select public.global_finance_enter($1,null,$2,'TEST-REVERSAL',$3)",[tenant,receipt,randomUUID()]);
  assert.equal((await db.query("select public.global_case_fee_desk($1) d",[tenant])).rows[0].d[0].settled,false);
  await db.query("reset role");
  await denied("update public.employment_cases set status='closed_successfully' where id=$1",[item],"23514");
});

test("unit CRM supervision returns only counts for the assigned branch or department", async () => {
  await rehearseStaffPlacement();
  const sql=(await readFile("supabase/migrations/202612040022_unit_crm_scope.sql","utf8")).trim();
  await db.query(sql.slice(6,-7));
  for(const permission of ["organization.structure","staff.place","crm.intake"]) {
    await grant(tenant,reviewer,{"organization.structure":"M03","staff.place":"M04","crm.intake":"M09"}[permission],permission);
  }
  await grant(tenant,clientA,"M09","crm.assigned");
  await grant(tenant,clientB,"M09","crm.unit_view");
  const branch=randomUUID(), dept=randomUUID(), other=randomUUID();
  await as(reviewer);
  const change="select public.global_structure_change($1,$2,$3,$4,$5,0)";
  await db.query(change,[tenant,branch,"branch","North",null]);
  await db.query(change,[tenant,dept,"department","Intake",branch]);
  await db.query(change,[tenant,other,"branch","South",null]);
  const place="select public.global_place_employee($1,$2,$3,$4)";
  await db.query(place,[tenant,clientA,dept,0]);
  await db.query(place,[tenant,clientB,branch,0]);
  await as(clientA);
  await db.query("select public.global_crm_availability($1,true)",[tenant]);
  await as(reviewer);
  await db.query("select public.global_crm_intake($1,'SYNTH-1','Private synthetic enquiry')",[tenant]);
  await db.query(place,[tenant,clientA,other,1]);
  await db.query("select public.global_crm_intake($1,'SYNTH-2','Another private enquiry')",[tenant]);
  await as(clientB);
  const report = async () => (await db.query("select public.global_unit_crm_summary($1) q",[tenant])).rows[0].q;
  assert.deepEqual(await report(),[{name:"Intake",status:"new",count:1}]);
  assert.equal((await db.query("select public.global_crm_access($1) ok",[tenant])).rows[0].ok,true);
  await denied("select public.global_crm_queue($1)",[tenant]);
  await denied("select public.global_unit_crm_summary($1)",[secondTenant]);
  await as(reviewer);await db.query(place,[tenant,clientB,other,1]);
  await as(clientB);assert.deepEqual(await report(),[{name:"South",status:"new",count:1}]);
  await as(reviewer);await db.query(place,[tenant,clientB,null,2]);
  await as(clientB);await denied("select public.global_unit_crm_summary($1)",[tenant]);
});

test("workspace assistant changes only the caller's CRM availability under both grants", async () => {
  const sql=(await readFile("supabase/migrations/202612040023_assistant_availability.sql","utf8")).trim();
  await db.query(sql.slice(6,-7));
  const change="select public.global_assistant_availability($1,$2,$3) value";
  await grant(tenant,clientA,"M09","crm.assigned");
  await as(clientA);await denied(change,[tenant,false,true]);
  await grant(tenant,clientA,"M27","assistant.use");
  await as(clientA);
  assert.equal((await db.query(change,[tenant,false,true])).rows[0].value,true);
  await db.query(change,[tenant,false,true]);
  assert.equal((await db.query("select public.global_assistant_status($1) accepting",[tenant])).rows[0].accepting,true);
  await denied(change,[secondTenant,true,false]);
  await grant(tenant,clientB,"M27","assistant.use");
  await as(clientB);await denied(change,[tenant,true,false]);
  await db.query("reset role");
  assert.equal((await db.query("select count(*)::int n from public.activity_log where actor=$1 and event='assistant.crm_available'",[clientA])).rows[0].n,1);
});

test("delegated operational permissions expire within issuer authority and activate workspace links", async () => {
  await rehearseStaffPlacement();
  const sql = (await readFile("supabase/migrations/202612040026_delegated_scopes.sql","utf8")).trim();
  await db.query(sql.slice(6,-7));
  await grant(tenant,reviewer,"M04","staff.delegate");
  await grant(tenant,reviewer,"M09","crm.assigned");
  await grant(tenant,clientA,"M04","membership.only");
  await grant(tenant,dmd,"M04","staff.delegate");
  await grant(tenant,md,"M04","membership.only");
  await db.query("update public.permission_grants set expires_at=now()+interval '2 days' where org_id=$1 and person_id=$2 and permission='crm.assigned'",[tenant,reviewer]);
  const issue="select public.global_delegate_scope($1,$2,$3,now()+interval '1 day')";
  const revoke="select public.global_revoke_scope($1,$2,$3)";
  const args=[tenant,clientA,"crm.assigned"];
  await as(reviewer);
  await denied(issue,[tenant,md,"crm.assigned"]);
  await denied(issue,[tenant,clientA,"organization.structure"]);
  await denied(issue,[tenant,reviewer,"crm.assigned"]);
  await denied(issue,[secondTenant,clientA,"crm.assigned"]);
  await denied("select public.global_delegate_scope($1,$2,$3,now()+interval '3 days')",args);
  await db.query(issue,args);await db.query(issue,args);
  assert.equal((await db.query("select public.global_delegation_desk($1) d",[tenant])).rows[0].d.issued.length,1);
  await as(clientA);assert.equal((await db.query("select public.global_crm_access($1) ok",[tenant])).rows[0].ok,true);
  await denied(issue,[tenant,clientB,"crm.assigned"]);
  await as(dmd);await denied(revoke,args);
  await as(reviewer);await db.query(revoke,args);
  await as(clientA);assert.equal((await db.query("select public.global_crm_access($1) ok",[tenant])).rows[0].ok,false);
});

test("corporate vacancies require independent publication before verified applicants can apply", async () => {
  const sql = (await readFile("supabase/migrations/202612040027_career_requisitions.sql","utf8")).trim();
  await db.query(sql.slice(6,-7));
  await grant(tenant,reviewer,"M21","careers.request");
  await grant(tenant,reviewer,"M21","careers.publish");
  await grant(tenant,md,"M21","careers.publish");
  const attempt=randomUUID(), approve="select public.global_review_vacancy($1,$2,'publish','TEST-DECISION')";
  await as(reviewer);
  const request="select public.global_request_vacancy($1,$2,'Test coordinator','Fixture city','Synthetic description for a corporate vacancy','2099-01-01T00:00:00Z')";
  await db.query(request,[tenant,attempt]);await db.query(request,[tenant,attempt]);
  await denied(approve,[tenant,attempt]);
  await as(md);
  await denied(approve,[secondTenant,attempt]);
  await db.query(approve,[tenant,attempt]);await db.query(approve,[tenant,attempt]);
  const desk=(await db.query("select public.global_requisition_desk($1) q",[tenant])).rows[0].q;
  assert.equal(desk.requests.length,1);
  const listing=desk.requests[0].opportunity;
  await as(clientA);
  const catalog=(await db.query("select public.global_catalog() q")).rows[0].q;
  assert.ok(catalog.listings.some(l=>l.id===listing && l.kind==="careers"));
  assert.ok(await submit(listing));
  await denied("select public.global_requisition_desk($1)",[tenant]);
});

test("private object policies isolate two verified owners for applications and profile photos", async () => {
  // Native PostgreSQL has no Storage HTTP service. Exercise the checked-in RLS policies against metadata rows.
  await db.query("create schema if not exists storage");
  assert.equal((await db.query("select to_regclass('storage.objects') x")).rows[0].x,null);
  await db.query("create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[])");
  await db.query("create table storage.objects(bucket_id text references storage.buckets(id),name text,primary key(bucket_id,name))");
  await db.query("alter table storage.objects enable row level security");
  await db.query("grant usage on schema storage to authenticated; grant select,insert,update on storage.objects to authenticated");
  for(const file of ["202612040010_private_documents.sql","202612040014_account_identity.sql"]) {
    const source=(await readFile("supabase/migrations/"+file,"utf8")).trim();
    const policyBlock=source.slice(source.lastIndexOf("\ndo $$"),-7);
    assert.match(policyBlock,/storage\.objects/);
    await db.query(policyBlock);
  }
  const insert="insert into storage.objects(bucket_id,name) values($1,$2)";
  const docs="global-private-applications", photos="global-private-avatars";
  await as(clientA);const appA=await submit(), fileA=clientA+"/"+appA+"/"+randomUUID()+".pdf";
  await db.query(insert,[docs,fileA]);await db.query(insert,[photos,clientA+"/profile"]);
  await as(clientB);const appB=await submit(), fileB=clientB+"/"+appB+"/"+randomUUID()+".pdf";
  await db.query(insert,[docs,fileB]);await db.query(insert,[photos,clientB+"/profile"]);
  for (const [office, peer] of [[md, dmd], [dmd, md]]) {
    await as(office, "aal2");
    await db.query(insert, [photos, office + "/profile"]);
    assert.deepEqual((await db.query("select name from storage.objects")).rows.map(row => row.name), [office + "/profile"]);
    await denied(insert, [photos, peer + "/profile"]);
  }
  for(const [owner,ownFile,peer,peerApp] of [[clientA,fileA,clientB,appB],[clientB,fileB,clientA,appA]]) {
    await as(owner);
    const visible=(await db.query("select name from storage.objects")).rows.map(row=>row.name).sort();
    assert.deepEqual(visible,[ownFile,owner+"/profile"].sort());
    await denied(insert,[docs,owner+"/"+peerApp+"/"+randomUUID()+".pdf"]);
    await denied(insert,[photos,peer+"/profile"]);
    assert.equal((await db.query("update storage.objects set name=name where bucket_id=$1 and name=$2",[photos,peer+"/profile"])).rowCount,0);
    assert.equal((await db.query("update storage.objects set name=name where bucket_id=$1 and name=$2",[photos,owner+"/profile"])).rowCount,1);
  }
});

test("managed Saudi activation requires separate payment controls and one verified executive", async () => {
  const migration = await readFile("supabase/migrations/202612040028_managed_saudi_activation.sql", "utf8");
  await db.query(migration.trim().slice(6, -7));
  const [workflow, policy, agreement] = Array.from({ length: 3 }, () => randomUUID());
  for (const [actor, domain, permission] of [
    [reviewer, "M10", "recruitment.intake"], [reviewer, "M19", "case.manage"], [reviewer, "M20", "finance.enter"],
    [clientB, "M20", "finance.approve"], [clientB, "M20", "activation.accounts"],
    [dmd, "M20", "finance.reconcile"], [dmd, "M20", "activation.admin"],
  ]) await grant(tenant, actor, domain, permission);
  await db.query("insert into public.memberships(org_id,person_id,active) values($1,$2,true)", [secondTenant,clientB]);
  await db.query("insert into public.country_workflows(id,country,version,approved) values($1,'SA','TEST-ACTIVATION',true)",[workflow]);
  await db.query("insert into public.country_stages values($1,1,'employment_verified','Employment','M18'),($1,2,'contract_verified','Contract','M18'),($1,3,'financial_reconciliation','Finance','M20')",[workflow]);
  await db.query("insert into public.processing_agreements(id,source_org,processing_org,licensed_agency,designated_officer,valid_from,valid_until,approved) values($1,$2,$3,$2,$4,now(),now()+interval '1 month',true)",[agreement,tenant,secondTenant,clientB]);
  await db.query("insert into public.organization_registrations(applicant,retry_key,country,legal_name,licence,status,reviewer,decision_ref,decision_at,org_id) values($1,$2,'BD','Synthetic agency','TEST-SA','verified',$3,'TEST-REG',now(),$4)",[clientA,randomUUID(),reviewer,tenant]);
  await db.query("insert into public.finance_policies(id,org_id,book,label,version,currency,amount,effective_from,approved) values($1,$2,'recruitment','Test medical','TEST-SA','BDT',12.34,now(),true)",[policy,tenant]);
  await db.query("insert into global_private.saudi_activation_rules values($1,$2,$3,$4,$5,'TEST-CONTRACT')",[job,tenant,workflow,agreement,policy]);
  await as(clientA);
  const application = await submit();
  await db.query("reset role");
  await db.query("update public.applications set status='shortlisted' where id=$1",[application]);
  const sql = "select public.global_activation_step($1,$2,$3,$4,$5,now()+interval '1 day')";
  const args = (name, proof=null, docs=null) => [application,name,proof,docs,reviewer];
  const step = (...values) => db.query(sql,args(...values));
  await as(reviewer);
  await denied("select public.global_case_open($1,$2,$3,$4,now()+interval '1 day')",[tenant,application,workflow,reviewer]);
  await step("interview","TEST-INTERVIEW");
  await denied(sql,args("preliminary","TEST-IDENTITY"));
  await step("preliminary","TEST-IDENTITY","TEST-DOCUMENTS");
  await as(clientB);
  await denied(sql,args("submit","TEST-RECEIPT"));
  assert.deepEqual((await db.query("select public.global_activation_desk($1) items",[secondTenant])).rows[0].items,[]);
  await as(clientA);
  await step("submit","TEST-RECEIPT");
  await as(md,"aal2");
  await denied(sql,args("activate"));
  await as(reviewer);
  await step("enter");
  await as(clientB);
  await step("accounts");
  await as(md,"aal2");
  await denied(sql,args("activate"));
  await as(dmd,"aal2");
  await step("confirm");
  await denied(sql,args("activate"));
  await as(md);
  await denied(sql,args("activate"));
  await as(md,"aal2");
  await db.query("savepoint before_suspension");
  await db.query("reset role");
  await db.query("update public.processing_agreements set approved=false where id=$1",[agreement]);
  await as(md,"aal2");
  await denied(sql,args("activate"));
  await db.query("rollback to savepoint before_suspension");
  await step("activate");
  await denied(sql,args("activate"));
  await db.query("reset role");
  assert.equal((await db.query("select count(*)::int n from public.employment_cases where application_id=$1",[application])).rows[0].n,1);
  assert.equal((await db.query("select count(*)::int n from public.activity_log where resource=$1 and event like 'activation.%'",[application])).rows[0].n,7);
  assert.equal((await db.query("select amount::text price from public.finance_entries where policy_id=$1",[policy])).rows[0].price,"12.34");
});

test("model suggestions reserve a bounded allowance and change only confirmed own availability", async () => {
  for (const migration of ["023_assistant_availability","029_model_assistant"]) {
    const source = await readFile("supabase/migrations/202612040"+migration+".sql","utf8");
    await db.query(source.trim().slice(6,-7));
  }
  for (const actor of [reviewer,clientB]) {
    await grant(tenant,actor,"M27","assistant.use");
    await grant(tenant,actor,"M09","crm.assigned");
  }
  const id = randomUUID();
  const reserve = "select public.global_model_reserve($1,$2) config";
  const confirm = "select public.global_model_confirm($1,$2) enabled";
  await as(reviewer);
  await denied(reserve,[tenant,id]);
  await db.query("reset role");
  await db.query("insert into global_private.assistant_model_policies values($1,'fixture:model',1,true)",[tenant]);
  await as(reviewer);
  assert.deepEqual((await db.query(reserve,[tenant,id])).rows[0].config,{ model:"fixture:model",previous:false });
  await denied(reserve,[tenant,id],"40001");
  await denied(reserve,[tenant,randomUUID()],"54000");
  await denied("select public.global_model_proposal($1,$2,'arbitrary')",[tenant,id]);
  await db.query("select public.global_model_proposal($1,$2,'accept')",[tenant,id]);
  assert.equal((await db.query("select public.global_assistant_status($1) active",[tenant])).rows[0].active,false);
  await as(clientB);
  assert.deepEqual((await db.query("select public.global_model_history($1) history",[tenant])).rows[0].history,[]);
  await denied(confirm,[tenant,id]);
  await as(reviewer);
  await denied(confirm,[secondTenant,id]);
  await db.query("savepoint before_revocation");
  await db.query("reset role");
  await db.query("delete from public.permission_grants where org_id=$1 and person_id=$2 and permission='assistant.use'",[tenant,reviewer]);
  await as(reviewer);
  await denied(confirm,[tenant,id]);
  await db.query("rollback to savepoint before_revocation");
  assert.equal((await db.query(confirm,[tenant,id])).rows[0].enabled,true);
  await denied(confirm,[tenant,id]);
  assert.equal((await db.query("select public.global_assistant_status($1) active",[tenant])).rows[0].active,true);
  const history = (await db.query("select public.global_model_history($1) history",[tenant])).rows[0].history;
  assert.equal(history[0].state,"confirmed");
  assert.equal(history[0].confirmable,false);
});

test("staff readiness requires the assigned employee and an independent tenant reviewer",async()=>{
  const profiles=await db.query("select to_regclass('global_private.account_profiles') name");
  if(!profiles.rows[0].name) {
    const source=await readFile("supabase/migrations/202612040014_account_identity.sql","utf8");
    await db.query(source.trim().slice(6,-7));
  }
  const sql=await readFile("supabase/migrations/202612040030_staff_training.sql","utf8");
  await db.query(sql.trim().slice(6,-7));
  await grant(tenant,reviewer,"M21","training.manage");
  for(const learner of [clientA,clientB,md]) await grant(tenant,learner,"M21","training.learn");
  const assign="select public.global_training_assign($1,$2,'TEST-OFFICE-1',current_date+7) id";
  const desk="select public.global_training_desk($1) desk";
  const step="select public.global_training_step($1,$2,$3,$4,'TEST-EVIDENCE')";
  await as(reviewer);
  await denied(assign,[tenant,md]);
  const item=(await db.query(assign,[tenant,clientA])).rows[0].id;
  assert.equal((await db.query(assign,[tenant,clientA])).rows[0].id,item);
  assert.equal((await db.query(desk,[tenant])).rows[0].desk.learners.length,2);
  await as(clientB);
  assert.deepEqual((await db.query(desk,[tenant])).rows[0].desk.tasks,[]);
  await denied(step,[tenant,item,0,"submit"]);
  await as(clientA);
  await denied(step,[secondTenant,item,0,"submit"]);
  await denied(step,[tenant,item,4,"submit"],"40001");
  await db.query(step,[tenant,item,0,"submit"]);
  await denied(step,[tenant,item,1,"ready"]);
  await as(reviewer);
  await db.query(step,[tenant,item,1,"return"]);
  await as(clientA);
  await db.query(step,[tenant,item,2,"submit"]);
  await as(reviewer);
  await db.query(step,[tenant,item,3,"ready"]);
  const record=(await db.query(desk,[tenant])).rows[0].desk.tasks[0];
  assert.equal(record.state,"ready");
  assert.equal(record.revision,4);
  await denied(step,[tenant,item,4,"return"]);
});

test("configured medical and Takamol assessments require authorized visits and independently verified outcomes",async()=>{
  const sql=await readFile("supabase/migrations/202612040031_provider_assessments.sql","utf8");
  await db.query(sql.trim().slice(6,-7));
  const [workflow,site,item,attempt]=Array.from({length:4},()=>randomUUID());
  await grant(tenant,reviewer,"M13","stage.record");
  await grant(tenant,clientB,"M13","stage.verify");
  await as(clientA);
  const application=await submit();
  await db.query("reset role");
  await db.query("insert into public.country_workflows(id,country,version,approved) values($1,'SA','TEST-PROVIDER',true)",[workflow]);
  await db.query("insert into public.country_stages values($1,1,'takamol','Takamol','M13')",[workflow]);
  await db.query("insert into public.employment_cases(id,application_id,workflow_id,owner_org) values($1,$2,$3,$4)",[item,application,workflow,tenant]);
  await db.query("insert into public.case_stages(case_id,owner_org,position,code,label,domain,responsible,due_at) values($1,$2,1,'takamol','Takamol','M13',$3,now()+interval '1 day')",[item,tenant,reviewer]);
  await db.query("insert into global_private.assessment_providers values($1,$2,$3,1,'takamol','Synthetic assessment office',true)",[site,tenant,workflow]);
  const book="select public.global_assessment_book($1,$2,1,$3,$4,$5,'TEST-BOOKING')";
  const result="select public.global_assessment_result($1,$2,$3,'TEST-OUTCOME')";
  const verify="select public.global_stage_record($1,$2,1,$3,$4)";
  const past="2020-01-01T12:00:00Z",future="2099-01-01T12:00:00Z";
  await as(reviewer);
  await denied(verify,[tenant,item,"UNVERIFIED-REF",false],"23514");
  await denied(book,[secondTenant,item,site,attempt,past]);
  await denied(book,[tenant,item,randomUUID(),attempt,past]);
  await db.query(book,[tenant,item,site,attempt,future]);
  await db.query(book,[tenant,item,site,attempt,future]);
  await denied(result,[tenant,attempt,"cleared"]);
  await db.query(result,[tenant,attempt,"cancelled"]);
  const follow=randomUUID();
  await db.query(book,[tenant,item,site,follow,past]);
  await db.query(result,[tenant,follow,"follow_up"]);
  await denied(verify,[tenant,item,"UNVERIFIED-REF",false],"23514");
  const complete=randomUUID();
  await db.query(book,[tenant,item,site,complete,past]);
  await as(clientB);
  await denied(result,[tenant,complete,"cleared"]);
  await as(reviewer);
  await db.query(result,[tenant,complete,"cleared"]);
  await denied(verify,[tenant,item,null,true]);
  await as(clientB);
  await db.query(verify,[tenant,item,null,true]);
  const desk=(await db.query("select public.global_assessment_desk($1) rows",[tenant])).rows[0].rows;
  assert.equal(desk.length,1);
  assert.equal(desk[0].verified,true);
  assert.equal(desk[0].reference,"TEST-OUTCOME");
  await as(clientA);
  assert.deepEqual((await db.query("select public.global_assessment_desk($1) rows",[tenant])).rows[0].rows,[]);
});

test("departure requires BMET evidence, an independent release and the assigned airport receiver",async()=>{
  await rehearseAccountMigration();
  const sql=await readFile("supabase/migrations/202612040032_departure_receiving.sql","utf8");
  await db.query(sql.trim().slice(6,-7));
  const contactMigration=await readFile("supabase/migrations/202612040046_traveler_receiving_contacts.sql","utf8");
  await db.query(contactMigration.trim().slice(6,-7));
  const arrangements = await readFile("supabase/migrations/202612040089_receiving_arrangements.sql", "utf8");
  await db.query(arrangements.trim().slice(6,-7));
  const [workflow,item,leg]=Array.from({length:3},()=>randomUUID());
  await grant(tenant,reviewer,"M16","stage.record");
  await grant(tenant,md,"M16","stage.verify");
  for(const rep of [clientB,dmd]) await grant(tenant,rep,"M17","receiving.accept");
  await as(clientA);
  const application=await submit();
  await db.query("reset role");
  await db.query("insert into public.country_workflows(id,country,version,approved) values($1,'ZZ','TEST-FLIGHT',true)",[workflow]);
  await db.query("insert into public.country_stages values($1,1,'departure','Departure','M16')",[workflow]);
  await db.query("insert into public.employment_cases(id,application_id,workflow_id,owner_org) values($1,$2,$3,$4)",[item,application,workflow,tenant]);
  await db.query("insert into public.case_stages(case_id,owner_org,position,code,label,domain,responsible,due_at) values($1,$2,1,'departure','Departure','M16',$3,now()+interval '1 day')",[item,tenant,reviewer]);
  await db.query("insert into global_private.departure_rules(org_id,workflow,position,bmet_required,receiver_required) values($1,$2,1,true,true)",[tenant,workflow]);
  const plan="select public.global_flight_plan($1,$2,1,$3,'TEST01','DAC','RUH',now()-interval '8 hours',now()-interval '2 hours','TEST-ISSUED',$4,$5)";
  const control="select public.global_flight_step($1,$2,$3,'TEST-PROOF')";
  const desk="select public.global_flight_desk($1) items";
  await as(reviewer);
  await denied(plan,[tenant,item,leg,null,clientB]);
  await denied(plan,[tenant,item,leg,"TEST-BMET",null]);
  await denied(plan,[tenant,item,leg,"TEST-BMET",clientA]);
  await db.query(plan,[tenant,item,leg,"TEST-BMET",clientB]);
  await db.query(plan,[tenant,item,leg,"TEST-BMET",clientB]);
  await denied(control,[tenant,leg,"depart"]);
  await denied("select public.global_stage_record($1,$2,1,'TEST-COPY',false)",[tenant,item],"23514");
  await as(md);
  await denied(control,[tenant,leg,"approve"]);
  await as(dmd);
  assert.deepEqual((await db.query(desk,[tenant])).rows[0].items,[]);
  await denied(control,[tenant,leg,"accept"]);
  await as(clientB);
  assert.equal((await db.query(desk,[tenant])).rows[0].items[0].ticket,null);
  await denied(control,[secondTenant,leg,"accept"]);
  await db.query(control,[tenant,leg,"accept"]);
  await denied(control,[tenant,leg,"receive"]);
  await as(md);
  await denied(control,[tenant,leg,"approve"],"23514");
  const contact="select public.global_receiving_contact($1,$2,$3,$4,$5,$6,$7)";
  const share=[tenant,leg,0,"share","QA Airport Desk","+12025550121",null];
  const verify=[tenant,leg,1,"verify",null,null,"QA callback"];
  const visible=async()=> (await db.query("select public.global_my_receiving_contacts($1) contacts",[item])).rows[0].contacts;
  await denied(contact,share);
  await as(clientB);await db.query(contact,share);await db.query(contact,share);
  await denied(contact,verify);
  await as(md);await db.query(contact,verify);await db.query(contact,verify);
  await as(clientA);assert.deepEqual(await visible(),[]);
  await as(md);await db.query(control,[tenant,leg,"approve"]);
  await as(clientA);assert.equal((await visible())[0].phone,share[5]);
  await as(dmd);assert.deepEqual(await visible(),[]);
  const arrange = "select public.global_receiving_contact_v2($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)";
  const logistics = [tenant,leg,1,"share","QA Airport Desk","+12025550122",null,"Gate 2 shuttle","QA reception lodging","+12025550123"];
  await as(dmd);
  await denied(arrange,logistics);
  await as(clientB);
  await denied(arrange,[...logistics.slice(0,9),"invalid"],"23514");
  await db.query(arrange,logistics);
  await db.query(arrange,logistics);
  await db.query(contact,[tenant,leg,2,"share","QA Airport Desk","+12025550122",null]);
  await as(clientA);assert.deepEqual(await visible(),[]);
  await as(reviewer);await denied(control,[tenant,leg,"depart"],"23514");
  await as(md);
  const revision = (await db.query("select public.global_flight_contact_desk($1) as desk",[tenant])).rows[0].desk[0];
  assert.equal(revision.receivingArrangements.pickup,"Gate 2 shuttle");
  await denied(contact,verify,"40001");
  await db.query(contact,[tenant,leg,2,"verify",null,null,"QA second callback"]);
  await as(clientA);
  assert.deepEqual((await visible())[0].receivingArrangements,{
    pickup:"Gate 2 shuttle",accommodation:"QA reception lodging",emergencyPhone:"+12025550123",
  });
  await as(dmd);assert.deepEqual(await visible(),[]);
  await as(reviewer);
  await db.query(control,[tenant,leg,"depart"]);
  await db.query("reset role");
  await denied("update public.employment_cases set status='closed_successfully' where id=$1",[item],"23514");
  await as(dmd);
  await denied(control,[tenant,leg,"receive"]);
  await as(clientB);
  await db.query(control,[tenant,leg,"receive"]);
  await denied(control,[tenant,leg,"receive"]);
  const arrival=(await db.query(desk,[tenant])).rows[0].items[0];
  assert.equal(arrival.state,"received");
  assert.equal(arrival.arrival,"TEST-PROOF");
  await as(clientA);assert.deepEqual(await visible(),[]);
  await as(md);
  await db.query("select public.global_stage_record($1,$2,1,null,true)",[tenant,item]);
});

const contractFixture = {
  employer:"Example employer", location:"Site A", joining_date:"2025-04-10", profession:"Technician",
  salary:"2000.00", currency:"SAR", pay_period:"month", weekly_hours:"40", overtime:"Approved overtime schedule",
  food:"Meal allowance", accommodation:"Shared housing", transport:"Employer bus", insurance:"Contract plan A",
  other_benefits:"Annual leave", iqama:"required", work_authorization:"required",
};
const permitEvidence = {iqama:{status:"verified",reference:"TEST-RESIDENCE"},work_authorization:{status:"verified",reference:"TEST-PERMIT"}};
async function employmentFixture() {
  const migration=await readFile("supabase/migrations/202612040033_employment_comparison.sql","utf8");
  await db.query(migration.trim().slice(6,-7));
  const workflow=randomUUID(), item=randomUUID();
  for (const [actor,domain,cap] of [[reviewer,"M18","stage.record"],[md,"M18","stage.verify"],[md,"M19","case.close"],[dmd,"M20","finance.reconcile"]])
    await grant(tenant,actor,domain,cap);
  await grant(secondTenant,clientB,"M18","stage.verify");
  await as(clientA); const application=await submit(); await db.query("reset role");
  await db.query("insert into public.country_workflows(id,country,version,approved) values($1,'ZZ','TEST-COMPARE',true)",[workflow]);
  await db.query("insert into public.employment_cases(id,application_id,workflow_id,owner_org) values($1,$2,$3,$4)",[item,application,workflow,tenant]);
  await db.query("insert into public.case_stages(case_id,owner_org,position,code,label,domain,responsible,due_at) values($1,$2,1,'employment_verified','Employment','M18',$3,now()),($1,$2,2,'contract_verified','Contract','M18',$3,now()),($1,$2,3,'financial_reconciliation','Finance','M20',$3,now())",[item,tenant,reviewer]);
  const sql="select public.global_employment_step($1,$2,$3,$4,$5,$6,$7,$8,$9)";
  const args=(rev,op,values=null,joined=null,rep=null,remedy=null,permits=permitEvidence)=>[item,rev,op,"SYNTHETIC-"+op,values,joined,rep,remedy,op==="report"?permits:null];
  const go=(...a)=>db.query(sql,args(...a));
  const no=(...a)=>denied(sql,args(...a));
  const view=async()=>(await db.query("select public.global_employment_review($1) r",[item])).rows[0].r;
  const stages=async()=>{await db.query("reset role");await db.query("update public.case_stages set evidence='TEST-STAGE',recorded_at=now(),reviewed_by=$2,verified_at=now() where case_id=$1",[item,md]);};
  return {item,sql,args,go,no,view,stages};
}
test("employment comparison requires independent contract, actual terms and client acknowledgement before success",async()=>{
  const {item,sql,args,go,no,view,stages}=await employmentFixture();
  await as(clientB); await denied("select public.global_employment_review($1)",[item]);
  await as(reviewer);
  await denied(sql,args(0,"contract",{...contractFixture,weekly_hours:"999"}),"22023");
  await go(0,"contract",contractFixture);
  await no(1,"approve");
  await as(md); await go(1,"approve");
  await as(reviewer); await go(2,"report",{...contractFixture,salary:"1800"},true,"TEST-REP");
  await as(md); await no(3,"verify");
  await as(clientA); await go(3,"dispute");
  await as(md); await no(4,"verify"); assert.deepEqual((await view()).differences,["salary"]);
  await go(4,"correct");
  await as(reviewer); await go(5,"report",{...contractFixture,salary:"2000"},true,"TEST-CORRECTED-REP");
  await as(clientA); await go(6,"acknowledge");
  await as(md); await denied(sql,args(6,"verify"),"40001");
  await stages(); await as(md);await denied("select public.global_case_close($1,$2)",[tenant,item],"23514");
  await go(7,"verify"); await db.query("select public.global_case_close($1,$2)",[tenant,item]);
  const success=await view();assert.equal(success.caseStatus,"closed_successfully");
  assert.deepEqual(success.history.find(h=>h.operation==="correct").differences,["salary"]);
  assert.equal(success.history.find(h=>h.operation==="correct").note,"SYNTHETIC-correct");
});
test("required employment permits need current independent evidence",async()=>{
  const {go,no,view,sql,args}=await employmentFixture();
  await as(reviewer);await go(0,"contract",contractFixture);await as(md);await go(1,"approve");await as(reviewer);
  await denied(sql,args(2,"report",contractFixture,true,"TEST-REP",null,{}),"22023");
  const expired={...permitEvidence,iqama:{...permitEvidence.iqama,expires:"2020-01-01"}};
  await go(2,"report",contractFixture,true,"TEST-REP",null,expired);
  await as(clientA);await go(3,"acknowledge");await as(md);await no(4,"verify");await go(4,"correct");
  await as(reviewer);await go(5,"report",contractFixture,true,"TEST-REP");
  await as(clientA);await go(6,"acknowledge");await as(md);await go(7,"verify");
  assert.equal((await view()).employment,"verified");
});
for(const remedy of ["compensation","refund","alternative","replacement"]) {
  test("employment resolution keeps failed employment separate from "+remedy,async()=>{
    const {item,go,no,view,sql,args,stages}=await employmentFixture();
    await as(reviewer);await go(0,"contract",contractFixture);
    await as(md);await go(1,"approve");
    await as(reviewer);await go(2,"report",{...contractFixture,joining_date:"pending"},false,"TEST-REP");
    await as(clientA);await go(3,"acknowledge");await as(md);await no(4,"verify");await go(4,"fail");
    await as(reviewer);await go(5,"propose",null,null,null,remedy);
    await as(clientA);await go(6,"accept");
    let revision=7;
    if(["refund","compensation"].includes(remedy)){
      await as(md);await no(revision,"resolve");
      await as(dmd);
      const f=await view();assert.equal(f.terms,undefined);assert.equal(f.employerRef,undefined);
      await go(revision++,"settle");
    }
    await as(md);
    if(remedy!=="replacement") await denied(sql,args(revision,"resolve"),"23514");
    await stages();await as(md);
    await denied("select public.global_case_close($1,$2)",[tenant,item],"23514");
    if(remedy!=="replacement"){
      await db.query("reset role");
      await db.query("insert into public.case_disputes(case_id,raised_by,description) values($1,$2,'Synthetic unresolved complaint')",[item,clientA]);
      await as(md);await denied(sql,args(revision,"resolve"),"23514");
      await db.query("reset role");await db.query("update public.case_disputes set resolved_by=$2,disposition='resolved_without_compensation',resolution_ref='SYNTHETIC' where case_id=$1",[item,reviewer]);await as(md);
    }
    await go(revision++,"resolve");const completed=await view();assert.equal(completed.employment,"failed");
    assert.equal(completed.caseStatus,remedy==="replacement"?"active":"closed_with_resolution");
    if(remedy==="replacement"){
      await as(reviewer);await go(revision,"contract",{...contractFixture,employer:"Replacement employer"});
      assert.equal((await view()).state,"contract");await db.query("reset role");
      assert.equal((await db.query("select snapshot->>'employment_outcome' outcome from global_private.employment_review_history where case_id=$1 and operation='resolve'",[item])).rows[0].outcome,"failed");
    }
  });
}

test("live configured model proposes and confirms a scoped availability tool",{
  skip:process.env.PLG_AI_LIVE_ACCEPTANCE!=="1" && "Requires explicit opt-in and the approved running model",
},async()=>{
  const {approvedModel,proposeAvailability}=await import("../../app/.server/model-assistant.ts");
  const model=approvedModel();
  assert.ok(model && !model.startsWith("openai:"),"This rollback-only check is for local inference. Cloud tests require durable budget reservations.");
  for(const migration of ["023_assistant_availability","029_model_assistant"]){
    const source=await readFile("supabase/migrations/202612040"+migration+".sql","utf8");
    await db.query(source.trim().slice(6,-7));
  }
  await grant(tenant,reviewer,"M27","assistant.use");await grant(tenant,reviewer,"M09","crm.assigned");
  await db.query("insert into global_private.assistant_model_policies values($1,$2,1,true)",[tenant,model]);
  await as(reviewer);const id=randomUUID();
  const reservation=(await db.query("select public.global_model_reserve($1,$2) settings",[tenant,id])).rows[0].settings;
  assert.equal(reservation.previous,false);
  const choice=await proposeAvailability(reservation.model,"Start accepting new lead assignments for me.",reservation.previous);
  assert.equal(choice,"accept");
  await db.query("select public.global_model_proposal($1,$2,$3)",[tenant,id,choice]);
  assert.equal((await db.query("select public.global_assistant_status($1) enabled",[tenant])).rows[0].enabled,false);
  await db.query("select public.global_model_confirm($1,$2)",[tenant,id]);
  assert.equal((await db.query("select public.global_assistant_status($1) enabled",[tenant])).rows[0].enabled,true);
  assert.equal((await db.query("select public.global_model_history($1) jobs",[tenant])).rows[0].jobs[0].state,"confirmed");
});

test("subscription packages require independent publication, finance and executive activation",async()=>{
  const source=await readFile("supabase/migrations/202612040034_subscription_packages.sql","utf8");
  await db.query(source.trim().slice(6,-7));
  await grant(tenant,clientA,"M04","subscription.request");await grant(tenant,reviewer,"M20","finance.reconcile");
  const offer="select public.global_subscription_offer('QA-PACK',$1,'Fixture package',$2,$3,$4,'BDT',array['M10','M17'],'QA-POLICY') id";
  const publish="select public.global_subscription_publish($1)";
  const request="select public.global_subscription_request($1,$2,$3,'QA-AGREEMENT')";
  const decide="select public.global_subscription_decide($1,$2,'QA-EVIDENCE')";
  const grantsBefore=(await db.query("select count(*)::int n from public.permission_grants")).rows[0].n;
  await as(md);await denied(offer,["r1","trial",5,0]);
  await as(md,"aal2");const trial=(await db.query(offer,["r1","trial",5,0])).rows[0].id;
  await denied(publish,[trial]);await as(dmd,"aal2");await db.query(publish,[trial]);
  await db.query("reset role");await db.query("set local role anon");
  const shown=(await db.query("select public.global_subscription_catalog() p")).rows[0].p;
  assert.equal(shown[0].amount,"0.00");assert.equal(shown[0].proof,undefined);
  const enrollment=randomUUID();await as(clientB);await denied(request,[tenant,trial,enrollment]);
  await as(clientA);await denied(request,[secondTenant,trial,enrollment]);await db.query(request,[tenant,trial,enrollment]);await db.query(request,[tenant,trial,enrollment]);
  await as(md,"aal2");await db.query(decide,[enrollment,"propose"]);await denied(decide,[enrollment,"activate"]);
  await as(dmd,"aal2");await db.query(decide,[enrollment,"activate"]);
  await as(clientA);await denied(request,[tenant,trial,randomUUID()],"23505");
  await as(md,"aal2");const paid=(await db.query(offer,["r1","monthly",null,250])).rows[0].id;
  await as(dmd,"aal2");await db.query(publish,[paid]);const renewal=randomUUID();
  await as(clientA);await db.query(request,[tenant,paid,renewal]);
  await as(md,"aal2");await denied(decide,[renewal,"propose"]);
  await as(reviewer);await db.query(decide,[renewal,"finance"]);
  await as(md,"aal2");await db.query(decide,[renewal,"propose"]);
  await as(dmd,"aal2");await db.query(decide,[renewal,"activate"]);await denied(decide,[renewal,"activate"]);
  await db.query("reset role");
  const dates=(await db.query("select a.end_at=b.start_at contiguous,b.end_at=b.start_at+interval '1 month' monthly from global_private.subscription_requests a,global_private.subscription_requests b where a.id=$1 and b.id=$2",[enrollment,renewal])).rows[0];
  assert.deepEqual(dates,{contiguous:true,monthly:true});
  assert.equal((await db.query("select ends_at from public.entitlements where org_id=$1 and module='M10'",[tenant])).rows[0].ends_at,null);
  assert.equal((await db.query("select count(*)::int n from public.permission_grants")).rows[0].n,grantsBefore);
  await as(md,"aal2");const newer=(await db.query(offer,["r2","monthly",null,260])).rows[0].id;
  await as(dmd,"aal2");await db.query(publish,[newer]);
  await as(clientA);await denied(request,[tenant,paid,randomUUID()]);
  assert.equal((await db.query("select public.global_subscription_desk($1) desk",[tenant])).rows[0].desk.requests.length,2);
});

test("cloud spend reservations enforce tenant policy, cumulative budget, expiry and daily quota",async()=>{
  for(const migration of ["023_assistant_availability","029_model_assistant","035_cloud_model_budget"]){
    const sql=await readFile("supabase/migrations/202612040"+migration+".sql","utf8");await db.query(sql.trim().slice(6,-7));
  }
  const model="openai:fixture-model";await grant(tenant,reviewer,"M27","assistant.use");await grant(tenant,reviewer,"M09","crm.assigned");
  await db.query("insert into global_private.assistant_model_policies values($1,$2,10,true)",[tenant,model]);
  await db.query("insert into global_private.model_spending_limits values($1,1,3,0.005,0.005,now()+interval '1 day')",[model]);
  const sql="select public.global_cloud_model_reserve($1,$2,$3) settings",id=randomUUID();
  await as(clientB);await denied(sql,[tenant,id,model]);
  await as(reviewer);await denied(sql,[secondTenant,id,model]);await denied(sql,[tenant,id,"openai:other"]);
  assert.equal((await db.query(sql,[tenant,id,model])).rows[0].settings.cloudReserved,true);
  await db.query("select public.global_model_proposal($1,$2,'failed')",[tenant,id]);
  await denied(sql,[tenant,randomUUID(),model],"54000");
  await db.query("reset role");
  assert.equal((await db.query("select reserved_usd::text charge from global_private.model_cost_reservations where job=$1",[id])).rows[0].charge,"0.004480000");
  await db.query("update global_private.model_cost_reservations set booked_at=now()-interval '2 days' where job=$1",[id]);await as(reviewer);
  await denied(sql,[tenant,randomUUID(),model],"54000");
  await db.query("reset role");await db.query("update global_private.model_spending_limits set valid_until=now()-interval '1 hour' where model=$1",[model]);
  await as(reviewer);await denied(sql,[tenant,randomUUID(),model]);
});

test("complaint appeal preserves original decision, enforces reviewer separation, escalates and reconciles a refund",async()=>{
  const {item}=await employmentFixture();
  await db.query("reset role");
  const sql=await readFile("supabase/migrations/202612040036_dispute_appeals.sql","utf8");
  await db.query(sql.trim().slice(6,-7));
  const independent=randomUUID();
  await db.query("insert into auth.users(id,email,email_confirmed_at) values($1,'appeals@example.invalid',now())",[independent]);
  for(const id of [reviewer,md,independent]) await grant(tenant,id,"M22","dispute.resolve");
  await grant(tenant,clientB,"M22","dispute.resolve");
  await as(clientA);
  const complaint=(await db.query("select public.global_case_dispute($1,$2,'Synthetic grievance for appeal') id",[item,clientB])).rows;
  const id=complaint[0].id;
  await as(reviewer); await db.query("select public.global_resolve_dispute($1,$2,'resolved_without_compensation','INITIAL-REF')",[tenant,id]);
  const step="select public.global_appeal_step($1,$2,$3,$4,$5,$6,$7)";
  const args=(org,rev,op,detail=null,date=null)=>[org,id,rev,op,"TEST-"+op,detail,date];
  const future=new Date(Date.now()+86400000);
  await as(clientA);await db.query(step,args(null,0,"submit","Original remedy disputed"));
  await as(reviewer);await denied(step,args(tenant,1,"claim",null,future));
  await as(clientB);await denied(step,args(secondTenant,1,"claim",null,future));
  await as(md);await db.query(step,args(tenant,1,"claim",null,future));
  await denied(step,args(tenant,1,"decide","refund"),"40001");
  await db.query("reset role");await db.query("update global_private.dispute_appeals set due_at=now()-interval '1 minute' where dispute_id=$1",[id]);
  await as(md);await denied(step,args(tenant,2,"decide","refund"));
  await as(clientA);await db.query(step,args(null,2,"escalate"));
  await as(md);await denied(step,args(tenant,3,"claim",null,future));
  await as(independent);await db.query(step,args(tenant,3,"claim",null,future));await db.query(step,args(tenant,4,"decide","refund"));
  await db.query(step,args(tenant,5,"correct"));await denied(step,args(tenant,6,"finalize"));
  await as(dmd);const finance=(await db.query("select public.global_appeals($1) rows",[tenant])).rows[0].rows;
  assert.deepEqual(finance[0].actions,["finance"]);assert.equal(finance[0].reason,null);
  await db.query(step,args(tenant,6,"finance"));await as(independent);await db.query(step,args(tenant,7,"finalize"));
  await as(clientA);const [result]=(await db.query("select public.global_appeals(null) rows")).rows[0].rows;
  assert.equal(result.originalRef,"INITIAL-REF");assert.equal(result.state,"final");assert.equal(result.history.length,8);
});

for (const successful of [true,false]) {
  test("appeal blocks and releases "+(successful?"successful":"exceptional")+" case closure", async()=>{
    const {item,stages}=await employmentFixture();
    await stages();
    await db.query((await readFile("supabase/migrations/202612040036_dispute_appeals.sql","utf8")).trim().slice(6,-7));
    await db.query("insert into global_private.employment_reviews(case_id,state,terms,actual_permits,contract_ref,author,employment_outcome) values($1,$2,$3,$4,'ORIGINAL-CONTRACT',$5,$6)",
      [item,successful?"verified":"resolved",contractFixture,permitEvidence,reviewer,successful?"verified":"failed"]);
    const close="select public.global_case_finish($1,$2)";
    const status=async()=>(await db.query("select status from public.employment_cases where id=$1",[item])).rows[0].status;
    const initial=successful?"closed_successfully":"closed_with_resolution";
    await as(md);await db.query(close,[tenant,item]);await db.query("reset role");assert.equal(await status(),initial);
    await grant(tenant,clientB,"M22","dispute.resolve");await grant(tenant,md,"M22","dispute.resolve");await grant(tenant,dmd,"M22","dispute.resolve");
    await as(clientA);const id=(await db.query("select public.global_case_dispute($1,$2,'Synthetic closure dispute') id",[item,clientB])).rows[0].id;
    await db.query("reset role");assert.equal(await status(),"active");
    await as(dmd);await db.query("select public.global_resolve_dispute($1,$2,'resolved_without_compensation','ORIGINAL')",[tenant,id]);
    await as(md);await db.query(close,[tenant,item]);
    const step="select public.global_appeal_step($1,$2,$3,$4,'SYNTHETIC-REF',$5,$6)";
    await as(clientA);await db.query(step,[null,id,0,"submit","Request independent review",null]);
    await as(md);await denied(close,[tenant,item],"23514");
    await db.query(step,[tenant,id,1,"claim",null,new Date(Date.now()+86400000)]);
    await db.query(step,[tenant,id,2,"decide","uphold",null]);await denied(close,[tenant,item],"23514");
    await db.query(step,[tenant,id,3,"finalize",null,null]);await db.query(close,[tenant,item]);
    await db.query("reset role");assert.equal(await status(),initial);
  });
}

test("executive report snapshots isolate organizations, preserve independent currencies, and require an active MFA executive",async()=>{
  const migration=await readFile("supabase/migrations/202612040037_executive_reports.sql","utf8");
  await db.query(migration.trim().slice(6,-7));
  const fixture = JSON.parse(await readFile(new URL("./report-reconciliation-fixture.json", import.meta.url), "utf8"));
  const { firstDay, lastDay } = fixture.period;
  for (const entry of fixture.ledgerSource) {
    const organization = entry.tenant === "peer" ? secondTenant : tenant;
    const policy = randomUUID();
    await db.query(
      "insert into public.finance_policies(id,org_id,book,label,version,currency,amount,effective_from) values($1::uuid,$2,$3,$1::uuid::text,'test',$4,$5,'2026-01-01T00:00:00Z')",
      [policy, organization, entry.book, entry.currency, entry.amount],
    );
    await db.query(
      "insert into public.finance_entries(org_id,policy_id,policy_version,book,currency,amount,reference,retry_key,maker,checker,reconciler,entered_at,posted_at,reconciled_at) values($1,$2,'test',$3,$4,$5,'REPORT-FIXTURE',$6,$7,$8,$9,$10,$10,$11)",
      [organization, policy, entry.book, entry.currency, entry.amount, randomUUID(), reviewer, md,
        entry.reconciledAt ? dmd : null, entry.postedAt, entry.reconciledAt],
    );
  }
  const call = "select public.global_create_executive_report($1,$2,$3,$4) id", id = randomUUID();
  const reportArgs = [tenant, firstDay, lastDay, id];
  const read="select public.global_executive_reports($1,$2) result";
  await as(md);await denied(call,reportArgs);await as(reviewer,"aal2");await denied(read,[tenant,null]);
  await as(md,"aal2");await db.query(call,reportArgs);await db.query(call,reportArgs);
  await denied(call,[secondTenant,firstDay,lastDay,id]);await denied(read,[secondTenant,id]);
  const report=(await db.query(read,[tenant,id])).rows[0].result[0];
  assert.equal(report.first_day, firstDay);
  assert.equal(report.last_day, lastDay);
  assert.deepEqual(report.metrics, fixture.expected);
  await db.query("reset role");await db.query("update public.finance_entries set amount=amount+1 where org_id=$1",[tenant]);
  await as(dmd,"aal2");assert.deepEqual((await db.query(read,[tenant,id])).rows[0].result[0],report);
  assert.equal((await db.query(read,[tenant,null])).rows[0].result[0].metrics,null);
  await denied("select * from global_private.executive_reports");
});

test("waiting CRM leads use the intake allocator once and retain their tenant and handler",async()=>{
  const m=await readFile("supabase/migrations/202612040038_waiting_crm_leads.sql","utf8");
  await db.query(m.trim().slice(6,-7));
  await grant(tenant,reviewer,"M09","crm.intake");await grant(secondTenant,md,"M09","crm.intake");
  await grant(tenant,clientA,"M09","crm.assigned");await as(reviewer);
  const id=(await db.query("select public.global_crm_intake($1,'waiting-test','Synthetic waiting enquiry') id",[tenant])).rows[0].id;
  const call="select public.global_assign_waiting_lead($1,$2) assigned";
  assert.equal((await db.query(call,[tenant,id])).rows[0].assigned,false);
  await as(md);await denied(call,[secondTenant,id]);await as(clientA);await denied(call,[tenant,id]);
  await db.query("select public.global_crm_availability($1,true)",[tenant]);await as(reviewer);
  assert.equal((await db.query(call,[tenant,id])).rows[0].assigned,true);
  await db.query(call,[tenant,id]);await db.query("reset role");
  assert.equal((await db.query("select assignee from public.crm_leads where id=$1",[id])).rows[0].assignee,clientA);
  assert.equal((await db.query("select count(*)::int n from public.activity_log where resource=$1 and event='crm.waiting_assigned'",[id])).rows[0].n,1);
});

test("unnamed-subject complaint requires independent triage and routes original decisions through appeals",async()=>{
  const {item}=await employmentFixture();
  await db.query("reset role");
  if(!(await db.query("select to_regclass('global_private.account_profiles') present")).rows[0].present)
    await db.query((await readFile("supabase/migrations/202612040014_account_identity.sql","utf8")).trim().slice(6,-7));
  for(const migration of ["036_dispute_appeals","039_dispute_triage"])
    await db.query((await readFile("supabase/migrations/202612040"+migration+".sql","utf8")).trim().slice(6,-7));
  await grant(tenant,md,"M22","dispute.resolve");await grant(tenant,reviewer,"M22","dispute.resolve");await grant(secondTenant,dmd,"M22","dispute.resolve");
  await as(clientA);const id=(await db.query("select public.global_case_dispute($1,null,'Concern without a named subject') id",[item])).rows[0].id;
  const claim="select public.global_assign_dispute($1,$2,$3,null,'CONFLICT-CHECK')";
  const decide="select public.global_resolve_assigned_dispute($1,$2,'resolved_without_compensation','DECISION-REF')";
  await as(md);await denied(claim,[tenant,id,md]);await denied(claim,[tenant,id,dmd]);await denied(claim,[tenant,id,clientA]);
  const choices=(await db.query("select public.global_dispute_triage($1) list",[tenant])).rows[0].list[0].choices;
  assert.ok(choices.some(person=>person.id===reviewer));
  await db.query(claim,[tenant,id,reviewer]);await denied(decide,[tenant,id]);await as(dmd);await denied(decide,[secondTenant,id]);
  await as(reviewer);await db.query(decide,[tenant,id]);await as(clientA);
  assert.deepEqual((await db.query("select public.global_appeals(null) list")).rows[0].list[0].actions,["submit"]);
});

test("client case history scopes custody, fees and flights to the verified applicant", async () => {
  await rehearseAccountMigration();
  for (const [table, file] of [
    ["case_stage_receipts","020_case_stage_fees"], ["post_arrival_reports","025_post_arrival"],
    ["flight_legs","032_departure_receiving"], ["employment_review_history","033_employment_comparison"],
  ]) {
    if (!(await db.query("select to_regclass($1) as existing", ["global_private." + table])).rows[0].existing) {
      const sql = await readFile("supabase/migrations/202612040" + file + ".sql", "utf8");
      await db.query(sql.trim().slice(6,-7));
    }
  }
  const migration = await readFile("supabase/migrations/202612040040_client_case_history.sql","utf8");
  await db.query(migration.trim().slice(6,-7));
  const [workflow, item, policy, receipt, agreement, processing] = Array.from({length:6}, () => randomUUID());
  await as(clientA);
  const application = await submit();
  await db.query("reset role");
  await db.query("insert into public.country_workflows(id,country,version,approved) values($1,'ZZ','history',true)",[workflow]);
  await db.query("insert into public.employment_cases(id,application_id,workflow_id,owner_org) values($1,$2,$3,$4)",[item,application,workflow,tenant]);
  await db.query("insert into public.case_stages(case_id,owner_org,position,code,label,domain,responsible,due_at) values ($1,$2,1,'medical','Medical','M13',$3,now()),($1,$2,2,'flight','Flight','M16',$3,now())",[item,tenant,reviewer]);
  await db.query("insert into public.finance_policies(id,org_id,book,label,version,currency,amount,effective_from,approved) values($1,$2,'recruitment','Medical','v1','BDT',100,now(),true)",[policy,tenant]);
  await db.query("insert into public.finance_entries(id,org_id,policy_id,policy_version,book,currency,amount,reference,retry_key,maker) values($1,$2,$3,'v1','recruitment','BDT',100,'PRIVATE-PROOF',gen_random_uuid(),$4)",[receipt,tenant,policy,reviewer]);
  await db.query("insert into global_private.case_stage_receipts values ($1,1,$2)",[item,receipt]);
  await db.query("insert into public.finance_entries(org_id,policy_id,policy_version,book,currency,amount,reference,retry_key,maker,reversal_of) values($1,$2,'v1','recruitment','BDT',-100,'PRIVATE-REVERSAL',gen_random_uuid(),$3,$4)",[tenant,policy,reviewer,receipt]);
  await db.query("insert into global_private.flight_legs(id,case_id,position,flight,origin,destination,depart_at,arrive_at,ticket_ref,booked_by) values(gen_random_uuid(),$1,2,'ZZ123','DAC','JED',now(),now()+interval '6 hours','PRIVATE-TICKET',$2)",[item,reviewer]);
  await db.query("insert into public.memberships(org_id,person_id,active) values($1,$2,true)",[secondTenant,clientB]);
  await db.query("insert into public.processing_agreements(id,source_org,processing_org,licensed_agency,designated_officer,valid_from,valid_until,approved) values($1,$2,$3,$2,$4,now(),now()+interval '1 day',true)",[agreement,tenant,secondTenant,clientB]);
  await db.query("insert into public.processing_cases(id,application_id,agreement_id,source_officer,custodian,due_at) values($1,$2,$3,$4,$4,now())",[processing,application,agreement,reviewer]);
  await db.query("insert into public.custody_history(case_id,to_status,actor,custodian,receipt) values($1,'requested',$2,$2,'PRIVATE-CUSTODY')",[processing,reviewer]);
  const history = async id => (await db.query("select public.global_my_case_history($1) as history",[id])).rows[0].history;
  await as(clientA);
  const owned = await history(item);
  assert.deepEqual(owned.flights.map(f => [f.number,f.origin,f.destination,f.state]), [["ZZ123","DAC","JED","scheduled"]]);
  assert.ok(owned.events.some(e => e.label === "Payment entered" && e.detail.includes("BDT 100.00")));
  assert.ok(owned.events.some(e => e.label === "Reversal entered" && e.detail.includes("BDT -100.00")));
  assert.ok(owned.events.some(e => e.label === "Passport processing" && e.detail === secondTenant + " · requested"));
  assert.ok(!owned.events.some(e => e.label === "Departure recorded"));
  assert.ok(!JSON.stringify(owned).includes("PRIVATE-"));
  assert.equal(await history(randomUUID()),null);
  await as(clientB);
  assert.equal(await history(item),null);
  await as(md,"aal2");
  assert.equal(await history(item),null);
  await db.query("reset role");
  await db.query("set local role anon");
  await denied("select public.global_my_case_history($1)",[item]);
});

test("self-service attendance is tenant-scoped, idempotent and stops on grant expiry", async () => {
  await rehearseAccountMigration();
  if (!(await db.query("select to_regclass('global_private.operational_delegations') as present")).rows[0].present) {
    const delegation = await readFile("supabase/migrations/202612040026_delegated_scopes.sql", "utf8");
    await db.query(delegation.trim().slice(6,-7));
  }
  const sql = await readFile("supabase/migrations/202612040041_employee_attendance.sql", "utf8");
  await db.query(sql.trim().slice(6,-7));
  const item = randomUUID(), another = randomUUID();
  const record = "select public.global_record_attendance($1,$2,$3)";
  const desk = "select public.global_my_attendance($1) as rows";
  await grant(tenant,reviewer,"M21","attendance.record");
  await grant(tenant,reviewer,"M04","staff.delegate");
  await db.query("insert into public.memberships(org_id,person_id,active) values($1,$2,true)",[tenant,clientA]);
  await as(reviewer);
  const options = (await db.query("select public.global_delegation_desk($1) as desk",[tenant])).rows[0].desk.options;
  assert.ok(options.includes("attendance.record"));
  await db.query("select public.global_delegate_scope($1,$2,'attendance.record',now()+interval '1 day')",[tenant,clientA]);
  await as(clientA);
  await db.query(record,[tenant,item,"in"]);
  await db.query(record,[tenant,item,"in"]);
  await denied(record,[tenant,another,"in"],"23505");
  await denied(record,[secondTenant,item,"out"]);
  const started = (await db.query(desk,[tenant])).rows[0].rows;
  assert.equal(started.length,1);
  assert.equal(started[0].ended_at,null);
  await as(reviewer);
  assert.deepEqual((await db.query(desk,[tenant])).rows[0].rows,[]);
  await denied(record,[tenant,item,"out"]);
  await as(clientA);
  await db.query(record,[tenant,item,"out"]);
  await db.query(record,[tenant,item,"out"]);
  await db.query(record,[tenant,item,"in"]);
  const finished = (await db.query(desk,[tenant])).rows[0].rows;
  assert.equal(finished.length,1);
  assert.ok(Date.parse(finished[0].ended_at)>=Date.parse(finished[0].started_at));
  await db.query("reset role");
  assert.equal((await db.query("select count(*) n from public.activity_log where org_id=$1 and resource=$2 and event in ('attendance.in','attendance.out')",[tenant,item])).rows[0].n,"2");
  await db.query("update public.permission_grants set expires_at=now() where org_id=$1 and person_id=$2 and permission='attendance.record'",[tenant,clientA]);
  await as(clientA);
  await denied(record,[tenant,another,"in"]);
  await denied(desk,[tenant]);
  await denied("select * from global_private.attendance_intervals");
});

test("subscription usage reports only active units and the organization's linked file bytes", async () => {
  for (const [table, file] of [["career_hiring","013_corporate_hiring"],["organization_units","016_organization_structure"],["subscription_offers","034_subscription_packages"]]) {
    if (!(await db.query("select to_regclass($1) obj",["global_private."+table])).rows[0].obj) {
      const sql = await readFile("supabase/migrations/202612040"+file+".sql","utf8");
      await db.query(sql.trim().slice(6,-7));
    }
  }
  await db.query("create schema if not exists storage");
  await db.query("create table if not exists storage.objects(bucket_id text, name text, metadata jsonb)");
  const sql = await readFile("supabase/migrations/202612040042_subscription_usage.sql","utf8");
  await db.query(sql.trim().slice(6,-7));
  await as(clientA);
  const application = await submit();
  await grant(tenant,clientB,"M05","subscription.request");
  await db.query("insert into global_private.organization_units(id,org_id,kind,name,active) values(gen_random_uuid(),$1,'branch','Open',true),(gen_random_uuid(),$1,'branch','Archived',false),(gen_random_uuid(),$2,'branch','Other',true)",[tenant,secondTenant]);
  await db.query("insert into storage.objects(bucket_id,name,metadata) values('global-private-applications',$1,'{\"size\":51}'),('global-private-avatars',$1,'{\"size\":700}'),('global-private-applications',$2,'{\"size\":400}')",[clientA+"/"+application+"/sample.pdf",clientB+"/"+application+"/other.pdf"]);
  const query = "select public.global_subscription_usage($1) val";
  await as(clientB);
  const value = (await db.query(query,[tenant])).rows[0].val;
  assert.deepEqual(value,{ seats:2, branches:1, files:1, bytes:"51" });
  await denied(query,[secondTenant]);
  await as(reviewer);
  await denied(query,[tenant]);
  await as(md,"aal2");
  assert.deepEqual((await db.query(query,[secondTenant])).rows[0].val,{seats:0,branches:1,files:0,bytes:"0"});
  await denied(query,[null]);
  await db.query("reset role");
  await db.query("update storage.objects set metadata='{}' where name=$1",[clientA+"/"+application+"/sample.pdf"]);
  await as(clientB);
  assert.equal((await db.query(query,[tenant])).rows[0].val.bytes,null);
  await db.query("reset role");
  await db.query("set local role anon");
  await denied(query,[tenant]);
});

test("contract capacity protects growth without revoking existing memberships or branches", async () => {
  for (const file of ["013_corporate_hiring","016_organization_structure","034_subscription_packages","043_subscription_capacity"]) {
    const source = await readFile("supabase/migrations/202612040"+file+".sql","utf8");
    await db.query(source.trim().slice(6,-7));
  }
  await grant(tenant,clientA,"M05","subscription.request");
  const offer = "select public.global_subscription_offer_with_limits($1,'v1','QA contract','trial',5,0,'BDT',array['M03'],'QA-POLICY',$2,$3) id";
  const desk = "select public.global_subscription_terms_desk($1) val";
  const decide = "select public.global_subscription_decide($1,$2,'QA-EVIDENCE')";
  async function proposeContract(code, seats, branches) {
    await as(md,"aal2");
    const plan = (await db.query(offer,[code,seats,branches])).rows[0].id;
    assert.equal((await db.query(desk,[tenant])).rows[0].val.drafts.find(o=>o.id===plan).seats,seats);
    await as(dmd,"aal2");
    await db.query("select public.global_subscription_publish($1)",[plan]);
    await as(clientA);
    const request = randomUUID();
    await db.query("select public.global_subscription_request($1,$2,$3,'QA-AGREEMENT')",[tenant,plan,request]);
    await as(md,"aal2");
    await db.query(decide,[request,"propose"]);
    await as(dmd,"aal2");
    return request;
  }
  const seat = "insert into public.memberships(org_id,person_id,active) values($1,$2,true)";
  const branch = "insert into global_private.organization_units(id,org_id,kind,name) values(gen_random_uuid(),$1,'branch',$2)";
  await db.query(branch,[tenant,"Existing"]);
  await as(clientA); await denied(offer,["QA-LIMIT",0,0]);
  const contract = await proposeContract("QA-LIMIT",2,0);
  await db.query(decide,[contract,"activate"]);
  await as(clientA);
  assert.equal((await db.query(desk,[tenant])).rows[0].val.requests[0].branches,0);
  await denied(desk,[secondTenant]);
  await db.query("reset role");
  await denied(seat,[tenant,clientB],"23514");
  await denied(branch,[tenant,"Additional"],"23514");
  await db.query("update global_private.organization_units set active=true where org_id=$1",[tenant]);
  await db.query("update public.memberships set active=false where person_id=$1",[reviewer]);
  await db.query(seat,[tenant,clientB]);
  await denied("update public.memberships set active=true where org_id=$1 and person_id=$2",[tenant,reviewer],"23514");
  await db.query(branch,[secondTenant,"Independent"]);
  const conflict = await proposeContract("QA-OTHER",3,0);
  await denied(decide,[conflict,"activate"],"23514");
  await db.query("reset role");
  assert.equal((await db.query("select state from global_private.subscription_requests where id=$1",[conflict])).rows[0].state,"proposed");
  await db.query("update global_private.subscription_requests set start_at=now()-interval '6 days', end_at=now()-interval '1 day' where id=$1",[contract]);
  await db.query(branch,[tenant,"After expiry"]);
  await db.query("set local role anon");
  await denied(desk,[tenant]);
});

test("contract document capacity enforces byte growth and keeps existing case evidence accessible", async () => {
  for (const file of ["013_corporate_hiring","016_organization_structure","034_subscription_packages","043_subscription_capacity"]) {
    await db.query((await readFile("supabase/migrations/202612040"+file+".sql","utf8")).trim().slice(6,-7));
  }
  await db.query("create schema if not exists storage");
  await db.query("create table storage.objects(bucket_id text,name text,metadata jsonb,unique(bucket_id,name))");
  await db.query("create table storage.buckets(id text primary key,file_size_limit bigint)");
  await db.query("insert into storage.buckets values('global-private-applications',5242880)");
  const source = await readFile("supabase/migrations/202612040044_subscription_document_capacity.sql","utf8");
  await db.query(source.trim().slice(6,-7));
  await as(md,"aal2");
  const plan = (await db.query(`select public.global_subscription_offer_with_storage('QA-BYTES','1','QA terms','trial',7,0,
    'BDT',array['M10'],'QA policy',null,null,25) id`)).rows[0].id;
  await as(dmd,"aal2"); await db.query("select public.global_subscription_publish($1)",[plan]);
  assert.equal((await db.query("select public.global_subscription_catalog() p")).rows[0].p[0].storageBytes,"25");
  await db.query("reset role");
  await db.query(`insert into global_private.subscription_requests
    (id,org_id,offer,plan,trial,requester,agreement_ref,state,proposer,reviewer,start_at,end_at)
    values(gen_random_uuid(),$1,$2,'QA-BYTES',true,$3,'QA agreement','active',$4,$5,now()-interval '1 minute',now()+interval '1 day')`,
    [tenant,plan,reviewer,md,dmd]);
  await as(clientA); const application=await submit();
  const query="select public.global_application_upload_allowed($1,$2) ok";
  assert.equal((await db.query(query,[application,25])).rows[0].ok,true);
  await as(clientB); await denied(query,[application,1]);
  await db.query("reset role");
  const write="insert into storage.objects values('global-private-applications',$1,$2)";
  const path=clientA+"/"+application+"/";
  await db.query(write,[path+"a.pdf",{size:24}]);
  await denied(write,[path+"b.pdf",{size:2}],"23514");
  await denied(write,[path+"b.pdf",{}],"23514");
  await db.query(write,[path+"b.pdf",{size:1}]);
  await denied("update storage.objects set metadata='{\"size\":2}' where name=$1",[path+"b.pdf"],"23514");
  await as(clientA); assert.equal((await db.query(query,[application,1])).rows[0].ok,false);
  await db.query("reset role");
  await db.query("update public.applications set status='under_review' where id=$1",[application]);
  await db.query(write,[path+"case-evidence.pdf",{size:100}]);
  await db.query("update public.applications set status='submitted',created_at=now()-interval '2 days' where id=$1",[application]);
  await db.query(write,[path+"prior-obligation.pdf",{size:100}]);
  await db.query("set local role anon"); await denied(query,[application,1]);
});

test("registered organization activation requires two current independent executives and preserves access boundaries",async()=>{
  const sql=await readFile("supabase/migrations/202612040045_registered_organization_activation.sql","utf8");
  await db.query(sql.trim().slice(6,-7));
  const action="select public.global_org_activation($1,$2,$3,$4)";
  const desk="select public.global_org_activation_desk() val";
  await as(clientA);
  const reg=(await db.query("select public.global_org_submit($1,'BD','Synthetic partner','QA-045') id",[randomUUID()])).rows[0].id;
  const attempt=randomUUID(), request=[reg,attempt,"propose","QA signed agreement"];
  await as(md,"aal2"); await denied(action,request);
  await db.query("select public.global_org_decide($1,'verified','QA legal evidence')",[reg]);
  await as(md); await denied(action,request);
  await as(md,"aal2"); await db.query(action,request); await db.query(action,request);
  await denied(action,[reg,attempt,"approved","QA approval"]);
  await as(clientB); assert.deepEqual((await db.query(desk)).rows[0].val,[]);
  await as(clientA);
  assert.equal((await db.query(desk)).rows[0].val[0].agreement,null);
  await denied(action,[reg,attempt,"approved","QA approval"]);
  await as(dmd,"aal2");
  assert.equal((await db.query(desk)).rows[0].val[0].decide,true);
  await db.query("reset role");
  await db.query("update global_private.organization_activation_reviews set expires_at=now()-interval '1 second' where id=$1",[attempt]);
  await as(dmd,"aal2"); await denied(action,[reg,attempt,"approved","QA late approval"]);
  const fresh=randomUUID();
  await as(md,"aal2"); await db.query(action,[reg,fresh,"propose","QA renewed agreement"]);
  await db.query("reset role");
  const org=(await db.query("select org_id from public.organization_registrations where id=$1",[reg])).rows[0].org_id;
  await db.query("insert into public.memberships(org_id,person_id,active) values($1,$2,true)",[org,clientB]);
  await as(dmd,"aal2"); await denied(action,[reg,fresh,"approved","QA approval"],"23514");
  await db.query("reset role"); await db.query("update public.memberships set active=false where org_id=$1",[org]);
  await as(dmd,"aal2"); await db.query(action,[reg,fresh,"approved","QA approval"]);
  await db.query(action,[reg,fresh,"approved","QA approval"]);
  await db.query("reset role");
  const final=(await db.query(`select active,directory_visible,
    (select count(*)::int from public.memberships where org_id=$1 and active) members,
    (select count(*)::int from public.entitlements where org_id=$1) modules,
    (select count(*)::int from public.activity_log where org_id=$1 and event='organization.activation_approved') approvals
    from public.organizations where id=$1`,[org])).rows[0];
  assert.deepEqual(final,{active:true,directory_visible:false,members:0,modules:0,approvals:1});
  await db.query("set local role anon");await denied(desk);
});

test("reviewing counterparty evidence provisions one usable dated processing agreement",async()=>{
  await db.query((await readFile("supabase/migrations/202612040047_processing_contract_review.sql","utf8")).trim().slice(6,-7));
  await grant(tenant,reviewer,"M14","processing.send"); await grant(secondTenant,clientB,"M14","processing.receive");
  for(const org of [tenant,secondTenant]) await db.query(`insert into public.organization_registrations
    (applicant,retry_key,country,legal_name,licence,status,reviewer,decision_ref,decision_at,org_id)
    values($1,gen_random_uuid(),'ZZ','QA partner',$2,'verified',$3,'QA legal',now(),$4)`,[clientA,randomUUID(),md,org]);
  const desk="select public.global_processing_contract_desk() val";
  const propose=`select public.global_processing_contract_propose($1,$2,$3,$4,$5,now()-interval '1 day',now()+interval '7 days',
    'QA agreement v1','QA sending signature','QA office signature','QA licence and mandate')`;
  const decide="select public.global_processing_contract_decide($1,'approved','QA independent review')";
  const attempt=randomUUID(),args=[attempt,tenant,secondTenant,tenant,clientB];
  await as(md);await denied(propose,args);
  await as(md,"aal2");await db.query(propose,args);await db.query(propose,args);await denied(decide,[attempt]);
  await as(clientB);await denied(desk);await denied(decide,[attempt]);
  await db.query("reset role");await db.query("update public.permission_grants set expires_at=now() where org_id=$1 and person_id=$2 and permission='processing.receive'",[secondTenant,clientB]);
  await as(dmd,"aal2");await denied(decide,[attempt]);
  await db.query("reset role");await db.query("update public.permission_grants set expires_at=null where org_id=$1 and person_id=$2 and permission='processing.receive'",[secondTenant,clientB]);
  await as(dmd,"aal2");assert.equal((await db.query(desk)).rows[0].val.reviews[0].decide,true);
  await db.query(decide,[attempt]);await db.query(decide,[attempt]);
  await as(reviewer);assert.equal((await db.query("select public.global_processing_desk($1) val",[tenant])).rows[0].val.agreements.length,1);
  await db.query("reset role");
  assert.equal((await db.query("select count(*)::int n from public.activity_log where event='processing.contract_approved' and resource=$1",[attempt])).rows[0].n,1);
  await db.query("set local role anon");await denied(desk);
});

test("expired processing terms allow only the assigned custody return and receipt", async () => {
  const sql = await readFile("supabase/migrations/202612040048_custody_return.sql", "utf8");
  await db.query(sql.trim().slice(6,-7));
  const { id, agreement, application } = await custodyFixture();
  const step = "select public.global_custody_step($1,$2,$3,$4)";
  const access = "select public.global_processing_access($1) as ok";
  const desk = "select public.global_processing_desk($1) as desk";
  for (const [person, org, next] of [[clientB, secondTenant, "accepted"], [reviewer, tenant, "offered"], [clientB, secondTenant, "received"]]) {
    await as(person);
    await db.query(step, [org, id, next, "receipt-" + next]);
  }
  await db.query("reset role");
  await db.query("update public.processing_agreements set valid_from=now()-interval '30 days', valid_until=now()-interval '1 day' where id=$1", [agreement]);
  await db.query("update public.entitlements set starts_at=now()-interval '30 days', ends_at=now()-interval '1 day' where module='M14' and org_id in ($1,$2)", [tenant, secondTenant]);
  await as(dmd);
  assert.equal((await db.query(access,[secondTenant])).rows[0].ok,false);
  await denied(desk, [secondTenant]);
  await as(clientB);
  const view = (await db.query(desk,[secondTenant])).rows[0].desk;
  assert.equal(view.cases.length,1);
  assert.equal(view.cases[0].returnOnly,true);
  assert.equal(view.cases[0].canReturn,true);
  assert.deepEqual(view.candidates,[]);
  assert.deepEqual(view.agreements,[]);
  await denied(step,[tenant,id,"return_offered","wrong-org"]);
  await denied(step,[secondTenant,id,"accepted","no-new-work"]);
  await db.query("reset role");
  await db.query("update public.memberships set active=false where org_id=$1 and person_id=$2",[secondTenant,clientB]);
  await as(clientB);
  await denied(step,[secondTenant,id,"return_offered","inactive-holder"]);
  await db.query("reset role");
  await db.query("update public.memberships set active=true where org_id=$1 and person_id=$2",[secondTenant,clientB]);
  await as(clientB);
  await db.query(step,[secondTenant,id,"return_offered","handover-slip"]);
  await db.query(step,[secondTenant,id,"return_offered","handover-slip"]);
  await denied(step,[secondTenant,id,"returned","wrong-signer"]);
  await as(reviewer);
  await denied("select public.global_processing_request($1,$2,$3,now()+interval '1 day','request-again')",[tenant,application,agreement]);
  await db.query(step,[tenant,id,"returned","signed-receipt"]);
  await db.query(step,[tenant,id,"returned","signed-receipt"]);
  assert.equal((await db.query(access,[tenant])).rows[0].ok,false);
  await as(clientB);
  await denied(desk,[secondTenant]);
  await db.query("reset role");
  const outcome = (await db.query("select c.status,c.custodian,(select count(*)::int from public.custody_history where case_id=c.id) as receipts from public.processing_cases c where c.id=$1",[id])).rows[0];
  assert.deepEqual(outcome,{status:"returned",custodian:reviewer,receipts:6});
});

test("digital delivery requires client review of the submitted milestone revision", async () => {
  await db.query((await readFile("supabase/migrations/202612040049_digital_delivery_milestones.sql","utf8")).trim().slice(6,-7));
  await grant(tenant,reviewer,"M25","order.fulfil");
  const offer=(await db.query("insert into public.service_offers(org_id,category,title,agreement_ref,approved,valid_until) values($1,'digital','QA website','QA terms',true,now()+interval '30 days') returning id",[tenant])).rows[0].id;
  await as(clientA);
  const request=(await db.query("select public.global_request($1,'digital','Website project','QA design and delivery') id",[randomUUID()])).rows[0].id;
  const order=(await db.query("select public.global_order_open($1,$2) id",[request,offer])).rows[0].id;
  const milestone=randomUUID(), work="select public.global_delivery_milestone($1,$2,$3,$4,$5,$6,$7)", step="select public.global_order_step($1,$2,$3)";
  const plan=[tenant,order,milestone,0,"planned","Design proof","2099-12-01"];
  await as(reviewer);
  await db.query(work,plan);
  await db.query(work,plan);
  await db.query("select public.global_order_quote($1,$2,'Website design scope',40,'USD',now()+interval '5 days')",[tenant,order]);
  await denied(work,[tenant,order,randomUUID(),0,"planned","Late addition","2099-12-01"]);
  await as(clientA);
  await db.query(step,[order,"accepted",null]);
  await as(reviewer);
  await denied(step,[order,"delivered","early delivery"],"23514");
  await db.query(work,[tenant,order,milestone,0,"submitted","proof V1",null]);
  await denied(work,[tenant,order,milestone,1,"accepted","self review",null]);
  await as(clientB);
  await denied(work,[null,order,milestone,1,"accepted","other client",null]);
  assert.equal((await db.query("select public.global_orders(null) q")).rows[0].q.length,0);
  await as(clientA);
  await db.query(work,[null,order,milestone,1,"changes_requested","Correct spelling",null]);
  await as(reviewer);
  await db.query(work,[tenant,order,milestone,2,"submitted","proof V2",null]);
  await as(clientA);
  await denied(work,[null,order,milestone,1,"accepted","stale review",null]);
  const accept=[null,order,milestone,3,"accepted","approved V2",null];
  await db.query(work,accept);
  await db.query(work,accept);
  const milestoneView=(await db.query("select public.global_orders(null) q")).rows[0].q[0].milestones[0];
  assert.equal(milestoneView.history.length,4);
  assert.equal(milestoneView.state,"accepted");
  await as(reviewer);
  await db.query(step,[order,"delivered","final package"]);
  await as(clientA);
  await db.query(step,[order,"completed",null]);
});

test("digital order changes preserve original terms until the independent customer confirms", async () => {
  for (const file of ["202612040049_digital_delivery_milestones.sql","202612040050_digital_order_changes.sql"]) {
    await db.query((await readFile("supabase/migrations/"+file,"utf8")).trim().slice(6,-7));
  }
  await grant(tenant,reviewer,"M25","order.fulfil");
  const offer=(await db.query("insert into public.service_offers(org_id,category,title,agreement_ref,approved,valid_until) values($1,'digital','QA website','QA agreement',true,now()+interval '30 days') returning id",[tenant])).rows[0].id;
  await as(clientA);
  const req=(await db.query("select public.global_request($1,'digital','QA revisions','Website delivery enquiry') id",[randomUUID()])).rows[0].id;
  const order=(await db.query("select public.global_order_open($1,$2) id",[req,offer])).rows[0].id;
  await as(reviewer);
  const milestone=randomUUID();
  await db.query("select public.global_delivery_milestone($1,$2,$3,0,'planned','QA homepage','2099-01-01')",[tenant,order,milestone]);
  await db.query("select public.global_order_quote($1,$2,'First accepted scope',100,'USD',now()+interval '5 days')",[tenant,order]);
  await as(clientA);
  await db.query("select public.global_order_step($1,'accepted',null)",[order]);
  const propose="select public.global_order_change_propose($1,$2,$3,'Second agreed scope',120.75,'Amendment QA',current_date+10,$4,'2099-02-01')";
  const decide="select public.global_order_change_decide($1,$2,$3,$4,'Decision receipt')";
  let change=randomUUID();
  await as(reviewer);
  await db.query(propose,[tenant,order,change,milestone]);
  await denied(decide,[tenant,order,change,"accepted"]);
  await as(clientB);
  await denied(decide,[null,order,change,"accepted"]);
  await as(clientA);
  await db.query(decide,[null,order,change,"declined"]);
  const summary=async ()=>(await db.query("select public.global_orders(null) q")).rows[0].q[0];
  assert.equal((await summary()).amount,"100.00");
  change=randomUUID();
  await as(reviewer);
  await db.query(propose,[tenant,order,change,milestone]);
  await db.query(propose,[tenant,order,change,milestone]);
  await denied(propose,[tenant,order,randomUUID(),milestone],"23505");
  await as(clientA);
  assert.equal((await summary()).milestones[0].due,"2099-01-01");
  await db.query("reset role");
  await db.query("update public.memberships set active=false where org_id=$1 and person_id=$2",[tenant,reviewer]);
  await as(clientA);
  await denied(decide,[null,order,change,"accepted"]);
  await db.query("reset role");
  await db.query("update public.memberships set active=true where org_id=$1 and person_id=$2",[tenant,reviewer]);
  await as(clientA);
  await db.query(decide,[null,order,change,"accepted"]);
  await db.query(decide,[null,order,change,"accepted"]);
  const final=await summary();
  assert.equal(final.amount,"120.75");
  assert.equal(final.scope,"Second agreed scope");
  assert.equal(final.milestones[0].due,"2099-02-01");
  assert.equal(final.changes.length,2);
  assert.equal(final.changes.find((c)=>c.id===change).beforePrice,"100.00");
  assert.equal(final.changes.find((c)=>c.id===change).receipt,"Decision receipt");
});

test("approved policy mappings produce balanced journals and exact opposite reversals", async () => {
  await db.query((await readFile("supabase/migrations/202612040051_finance_journals.sql","utf8")).trim().slice(6,-7));
  const policy=await financeFixture();
  const mapping=randomUUID(), propose="select public.global_journal_mapping_propose($1,$2,$3,'QA-CLEARING','QA-RECEIVABLE','QA policy reference')";
  const decide="select public.global_journal_mapping_decide($1,$2,'approved','QA independent review')";
  const enter="select public.global_finance_enter($1,$2,$3,$4,$5) id", post="select public.global_finance_confirm($1,$2,'post')";
  const desk="select public.global_journal_desk($1) q";
  const legacy=(await db.query(enter,[tenant,policy,null,"older receipt",randomUUID()])).rows[0].id;
  await as(clientB);await db.query(post,[tenant,legacy]);
  await as(clientA);await db.query(propose,[tenant,policy,mapping]);
  await grant(tenant,clientA,"M20","finance.approve");
  await as(clientA);await denied(decide,[tenant,mapping]);
  await as(clientB);await db.query(decide,[tenant,mapping]);await db.query(decide,[tenant,mapping]);
  await as(clientA);
  const original=(await db.query(enter,[tenant,policy,null,"mapped receipt",randomUUID()])).rows[0].id;
  const legacyReversal=(await db.query(enter,[tenant,null,legacy,"older correction",randomUUID()])).rows[0].id;
  await as(clientB);await db.query(post,[tenant,original]);await db.query(post,[tenant,legacyReversal]);
  await as(clientA);
  const reverse=(await db.query(enter,[tenant,null,original,"mapped correction",randomUUID()])).rows[0].id;
  await as(clientB);await db.query(post,[tenant,reverse]);
  await as(reviewer);
  await db.query("select public.global_finance_confirm($1,$2,'reconcile')",[tenant,original]);
  const result=(await db.query(desk,[tenant])).rows[0].q;
  assert.equal(result.journals.length,2);
  assert.equal(result.mappings.length,1);
  const asLines=result.journals.map(j=>[j.debit,j.credit,j.amount,j.currency,j.book,j.reversal]);
  assert.ok(asLines.some(l=>JSON.stringify(l)===JSON.stringify(["QA-CLEARING","QA-RECEIVABLE","123.45","BDT","recruitment",false])));
  assert.ok(asLines.some(l=>JSON.stringify(l)===JSON.stringify(["QA-RECEIVABLE","QA-CLEARING","123.45","BDT","recruitment",true])));
  await denied(desk,[secondTenant]);
  await denied("select * from global_private.posted_journals");
});

test("ticket order delivery requires supplier evidence and only its customer can read the itinerary",async()=>{
  await db.query((await readFile("supabase/migrations/202612040052_ticket_itineraries.sql","utf8")).trim().slice(6,-7));
  await grant(tenant,reviewer,"M23","order.fulfil");
  const offer=(await db.query("insert into public.service_offers(org_id,category,title,agreement_ref,approved,valid_until) values($1,'ticketing','QA ticket','QA terms',true,now()+interval '30 days') returning id",[tenant])).rows[0].id;
  await as(clientA);
  const req=(await db.query("select public.global_request($1,'ticketing','Flight quote','QA issued ticket enquiry') id",[randomUUID()])).rows[0].id;
  const order=(await db.query("select public.global_order_open($1,$2) id",[req,offer])).rows[0].id;
  const record="select public.global_ticket_record($1,$2,$3,'Traveler A','QA Supplier','QA1234','QA-TKT-001','ZZ123','DAC','JED',$4,$5,'QA evidence')";
  const args=[tenant,order,randomUUID(),"2099-02-01T01:00:00Z","2099-02-01T07:00:00Z"];
  const step="select public.global_order_step($1,$2,$3)",read="select public.global_ticket_itineraries($1) q";
  await as(reviewer);await denied(record,args);
  await db.query("select public.global_order_quote($1,$2,'One QA ticket',20,'USD',now()+interval '5 days')",[tenant,order]);
  await as(clientA);await db.query(step,[order,"accepted",null]);await denied(record,args);
  await as(reviewer);await denied(step,[order,"delivered","delivery"],"23514");
  await denied(record,[...args.slice(0,3),args[4],args[3]],"23514");
  await db.query(record,args);await db.query(record,args);
  await db.query(step,[order,"delivered","ticket package"]);
  await as(clientB);assert.deepEqual((await db.query(read,[null])).rows[0].q,[]);
  await denied("select * from global_private.ticket_segments");
  await as(clientA);const itinerary=(await db.query(read,[null])).rows[0].q[0];
  assert.equal(itinerary.required,true);assert.equal(itinerary.segments.length,1);
  assert.equal(itinerary.segments[0].ticket,"QA-TKT-001");assert.equal(itinerary.segments[0].destination,"JED");
  assert.equal(itinerary.segments[0].evidence,undefined);
  await db.query(step,[order,"completed",null]);
});

test("ticket servicing retains consent, reissues or cancels a leg and independently reconciles signed fee and refund", async () => {
  for (const file of ["051_finance_journals", "052_ticket_itineraries", "053_ticket_servicing"]) {
    await db.query((await readFile("supabase/migrations/202612040" + file + ".sql", "utf8")).trim().slice(6,-7));
  }
  await grant(tenant, reviewer, "M23", "order.fulfil");
  await grant(tenant, clientB, "M20", "finance.enter");
  await grant(tenant, md, "M20", "finance.approve");
  await grant(tenant, dmd, "M20", "finance.reconcile");
  const offer = (await db.query("insert into public.service_offers(org_id,category,title,agreement_ref,approved,valid_until) values($1,'ticketing','Synthetic flight','QA contract',true,now()+interval '30 days') returning id",[tenant])).rows[0].id;
  const policies = {};
  for (const [kind, amount] of [["fee", 5], ["refund", 14]]) {
    policies[kind] = (await db.query("insert into public.finance_policies(org_id,book,label,version,currency,amount,effective_from,approved) values($1,'partner',$2,'QA-v1','USD',$3,now(),true) returning id", [tenant, kind, amount])).rows[0].id;
  }
  for (const kind of ["fee", "refund"]) {
    const key = randomUUID();
    await as(clientB);
    await db.query("select public.global_journal_mapping_propose($1,$2,$3,$4,$5,'QA mapping')", [tenant,policies[kind],key,kind === "fee" ? "CASH" : "REFUNDS",kind === "fee" ? "FEES" : "CASH"]);
    await as(md); await db.query("select public.global_journal_mapping_decide($1,$2,'approved','QA approval')",[tenant,key]);
  }
  await as(clientA);
  const request = (await db.query("select public.global_request($1,'ticketing','Flight quote','Synthetic itinerary enquiry') id",[randomUUID()])).rows[0].id;
  const order = (await db.query("select public.global_order_open($1,$2) id",[request,offer])).rows[0].id;
  const leg = randomUUID(), change = randomUUID(), cancel = randomUUID();
  const desk = async target => (await db.query("select public.global_ticket_service_desk($1,$2) q", [target,order])).rows[0].q;
  const open = "select public.global_ticket_service_open($1,$2,$3,$4,$5)";
  const decide = "select public.global_ticket_service_decide($1,$2,$3)";
  const quote = "select public.global_ticket_service_quote($1,$2,$3,now()+interval '1 day',$4,$5,$6,$7,$8,$9,$10)";
  const supply = "select public.global_ticket_supplier_result($1,$2,$3,$4,$5)";
  const enter = "select public.global_ticket_finance_enter($1,$2,$3,$4,$5)";
  const confirm = "select public.global_finance_confirm($1,$2,$3)";
  await as(reviewer);
  await db.query("select public.global_order_quote($1,$2,'One QA flight',40,'USD',now()+interval '5 days')", [tenant,order]);
  await as(clientA); await db.query("select public.global_order_step($1,'accepted',null)",[order]);
  await as(reviewer);
  await db.query("select public.global_ticket_record($1,$2,$3,'Traveler','QA Air','QA1234','QA-ORIG','ZZ123','DAC','JED','2099-01-01T00:00Z','2099-01-01T04:00Z','QA issued')",[tenant,order,leg]);
  const args = [order,leg,change,"change","Later departure"];
  await as(clientB); await denied(open,args);
  await denied("select public.global_ticket_service_desk(null,$1)",[order]);
  await as(clientA); await db.query(open,args); await db.query(open,args);
  await denied(decide,[change,"accepted","early consent"]);
  await as(reviewer); await denied(supply,[tenant,change,"unapproved","QA5678","QA-NEW"]);
  const terms = [tenant,change,"Reissue the agreed flight",policies.fee,policies.refund,"ZZ456","DAC","RUH","2099-02-01T00:00Z","2099-02-01T04:00Z"];
  await db.query(quote,terms);
  await denied(quote,[...terms.slice(0,2),"altered terms",...terms.slice(3)]);
  await as(clientB); await denied(decide,[change,"accepted","not owner"]);
  await as(clientA);
  let view = (await desk(null)).requests[0];
  assert.equal(view.flight,"ZZ456");assert.deepEqual(view.costs.map(c=>c.amount),["5.00","14.00"]);
  await db.query(decide,[change,"accepted","customer acceptance"]);
  await as(reviewer);
  await denied(supply,[secondTenant,change,"supplier receipt","QA5678","QA-NEW"]);
  await db.query(supply,[tenant,change,"supplier receipt","QA5678","QA-NEW"]);
  await db.query(supply,[tenant,change,"supplier receipt","QA5678","QA-NEW"]);
  await as(clientA);
  const trip = await desk(null);
  assert.equal(trip.segments.find(t=>t.id===leg).status,"reissued");
  const next = trip.segments.find(t=>t.status==="issued");
  assert.equal(next.ticket,"QA-NEW");assert.equal(next.destination,"RUH");
  await db.query(open,[order,next.id,cancel,"cancel","Cancel the reissued flight"]);
  await as(reviewer);await db.query(quote,[tenant,cancel,"No cancellation costs",null,null,null,null,null,null,null]);
  await as(clientA);await db.query(decide,[cancel,"accepted","cancel consent"]);
  await as(reviewer);await db.query(supply,[tenant,cancel,"supplier cancelled",null,null]);
  await denied("select public.global_order_step($1,'delivered','delivery')",[order],"23514");
  await as(clientA);assert.equal((await desk(null)).requests.find(r=>r.id===cancel).settled,true);
  const entries = {};
  for (const kind of ["fee","refund"]) {
    const key=randomUUID(), args=[tenant,change,kind,key,"QA bank "+kind];
    await as(clientB);
    if (kind==="refund") await denied(enter,[tenant,change,kind,key,"QA bank fee"],"23505");
    await db.query(enter,args);await db.query(enter,args);
    await db.query("reset role");
    const entry=(await db.query("select id,amount from public.finance_entries where retry_key=$1",[key])).rows[0];
    entries[kind]=entry.id;
    assert.equal(entry.amount,kind==="fee"?"5.00":"-14.00");
    await as(clientB);await denied(confirm,[tenant,entry.id,"post"]);
    await as(md);await db.query(confirm,[tenant,entry.id,"post"]);await denied(confirm,[tenant,entry.id,"reconcile"]);
    await as(clientA);assert.equal((await desk(null)).requests.find(r=>r.id===change).settled,false);
    await as(dmd);await db.query(confirm,[tenant,entry.id,"reconcile"]);
  }
  await as(clientA);assert.equal((await desk(null)).requests.find(r=>r.id===change).settled,true);
  await as(clientB);
  const reverse=(await db.query("select public.global_finance_enter($1,null,$2,'QA refund reversal',$3) id",[tenant,entries.refund,randomUUID()])).rows[0].id;
  await as(md);await db.query(confirm,[tenant,reverse,"post"]);
  await as(dmd);await db.query(confirm,[tenant,reverse,"reconcile"]);
  await as(clientA);view=(await desk(null)).requests.find(r=>r.id===change);
  assert.equal(view.settled,false);assert.equal(view.costs.find(c=>c.kind==="refund").state,"awaiting_receipt");
  await db.query("reset role");
  const journals=(await db.query("select debit,credit,amount from global_private.posted_journals where entry_id=any($1::uuid[]) order by debit",[[entries.refund,reverse]])).rows;
  assert.deepEqual(journals,[{debit:"CASH",credit:"REFUNDS",amount:"14.00"},{debit:"REFUNDS",credit:"CASH",amount:"14.00"}]);
});

test("document revisions keep originals, reject forks and isolate applicant history", async () => {
  await db.query("create schema if not exists storage");
  await db.query("create table storage.objects(bucket_id text,name text,unique(bucket_id,name))");
  await db.query((await readFile("supabase/migrations/202612040054_application_document_versions.sql","utf8")).trim().slice(6,-7));
  await as(clientA); const item=await submit();
  await as(clientB); const peer=await submit();
  const files=Array.from({length:4},()=>randomUUID()+".pdf");
  await db.query("reset role");
  for (const f of files.slice(0,3)) await db.query("insert into storage.objects values('global-private-applications',$1)",[clientA+"/"+item+"/"+f]);
  await db.query("insert into storage.objects values('global-private-applications',$1)",[clientB+"/"+peer+"/"+files[3]]);
  const revise="select public.global_document_version($1,$2,$3,'Employment letter',$4)";
  const read="select public.global_document_versions($1) q";
  const args=[item,files[0],files[1],"Correct date"];
  await as(clientB);await denied(revise,args);await denied(read,[item]);
  await as(clientA);await denied(revise,[item,files[0],files[3],"Foreign file"]);
  await db.query(revise,args);await db.query(revise,args);
  await denied(revise,[item,files[0],files[2],"Stale fork"],"23514");
  await db.query(revise,[item,files[1],files[2],"Confirm dates"]);
  await denied(revise,[item,files[2],files[0],"Invalid cycle"],"23514");
  const rows=(await db.query(read,[item])).rows[0].q;
  assert.deepEqual(rows.map(r=>[r.revision,r.name,r.note]),[[3,files[2],"Confirm dates"],[2,files[1],"Correct date"],[1,files[0],"Original file"]]);
  assert.equal(new Set(rows.map(r=>r.series)).size,1);
  await denied("select * from global_private.application_document_versions");
  await as(clientB);assert.deepEqual((await db.query(read,[peer])).rows[0].q,[]);
});

test("fee policy versions require independent executive MFA and cannot overlap an approved rate",async()=>{
  await db.query((await readFile("supabase/migrations/202612040055_fee_policy_versions.sql","utf8")).trim().slice(6,-7));
  const old=(await db.query("insert into public.finance_policies(org_id,book,label,version,currency,amount,effective_from,approved) values($1,'partner','QA fee','v1','USD',5,now(),true) returning id",[tenant])).rows[0].id;
  const propose="select public.global_fee_policy_propose($1,$2,'partner','QA fee',$3,'USD',6.75,$4,$5,$6,'QA mandate')";
  const decide="select public.global_fee_policy_decide($1,$2,$3,'QA decision')";
  const desk="select public.global_fee_policy_desk($1) q";
  const args=[tenant,randomUUID(),"v2","2099-04-01T00:00Z","2099-05-01T00:00Z",old];
  await as(md);await denied(propose,args);
  await as(reviewer,"aal2");await denied(propose,args);
  await as(md,"aal2");await db.query(propose,args);await db.query(propose,args);
  await denied(decide,[tenant,args[1],"approved"]);
  await as(dmd,"aal2");await denied(decide,[secondTenant,args[1],"approved"]);
  await db.query(decide,[tenant,args[1],"approved"]);await db.query(decide,[tenant,args[1],"approved"]);
  let state=(await db.query(desk,[tenant])).rows[0].q;
  assert.equal(state.policies.length,2);assert.equal(state.policies.find(p=>p.version==="v1").end,state.policies.find(p=>p.version==="v2").start);
  assert.equal(state.proposals[0].receipt,"QA decision");
  await as(md,"aal2");const overlap=[tenant,randomUUID(),"v3","2099-04-30T00:00Z","2099-06-01T00:00Z",null];
  await db.query(propose,overlap);await as(dmd,"aal2");await denied(decide,[tenant,overlap[1],"approved"],"23514");
  await db.query(decide,[tenant,overlap[1],"declined"]);
  await as(md,"aal2");const adjacent=[tenant,randomUUID(),"v3","2099-05-01T00:00Z","2099-06-01T00:00Z",null];
  await db.query(propose,adjacent);await as(dmd,"aal2");await db.query(decide,[tenant,adjacent[1],"approved"]);
  state=(await db.query(desk,[tenant])).rows[0].q;assert.equal(state.policies.length,3);
  await as(clientB,"aal2");await denied(desk,[tenant]);await denied("select * from global_private.fee_policy_proposals");
});

test("retained agreements survive expiry with category-limited read and independently granted MFA export",async()=>{
  for (const file of ["034_subscription_packages","051_finance_journals","056_retained_records"]) {
    await db.query((await readFile("supabase/migrations/202612040"+file+".sql","utf8")).trim().slice(6,-7));
  }
  await grant(tenant,clientA,"M05","subscription.request");
  await grant(tenant,reviewer,"M20","finance.reconcile");
  await as(md,"aal2");
  const offer=(await db.query("select public.global_subscription_offer('QA-RET','v1','Retained plan','trial',5,0,'BDT',array['M05'],'QA-terms') id")).rows[0].id;
  await as(dmd,"aal2");await db.query("select public.global_subscription_publish($1)",[offer]);
  await as(clientA);
  const id=randomUUID();
  await db.query("select public.global_subscription_request($1,$2,$3,'QA-retained-contract')",[tenant,offer,id]);
  await as(md,"aal2");await db.query("select public.global_subscription_decide($1,'propose','QA propose')",[id]);
  await as(dmd,"aal2");await db.query("select public.global_subscription_decide($1,'activate','QA accept')",[id]);
  await db.query("reset role");
  await db.query("update global_private.subscription_requests set start_at=now()-interval '10 days',end_at=now()-interval '5 days' where id=$1",[id]);
  await db.query("update public.entitlements set starts_at=now()-interval '10 days',ends_at=now()-interval '5 days' where org_id=$1 and module in ('M05','M20')",[tenant]);
  const read="select public.global_retained_records($1,$2,0,null) q",exp="select public.global_retained_export($1,$2,$3) q";
  await as(clientA);const row=(await db.query(read,[tenant,"contracts"])).rows[0].q[0];
  assert.equal(row.state,"expired");assert.equal(row.agreement_ref,"QA-retained-contract");
  await denied(read,[tenant,"journals"]);await denied(read,[secondTenant,"contracts"]);
  await as(clientA,"aal2");await denied(exp,[tenant,"contracts",id]);
  await grant(tenant,clientA,"M04","records.export");
  await as(clientA);await denied(exp,[tenant,"contracts",id]);
  await as(clientA,"aal2");assert.deepEqual((await db.query(exp,[tenant,"contracts",id])).rows[0].q.record,row);
  await denied(exp,[tenant,"journals",id]);await denied(exp,[secondTenant,"contracts",id]);await denied(exp,[tenant,"contracts",randomUUID()]);
  await as(reviewer);assert.deepEqual((await db.query(read,[tenant,"journals"])).rows[0].q,[]);
  await as(clientB,"aal2");await denied(read,[tenant,"contracts"]);
  await db.query("reset role");
  assert.equal((await db.query("select count(*)::int n from public.activity_log where resource=$1 and actor=$2 and event='records.export_contracts'",[id,clientA])).rows[0].n,1);
  await db.query("update public.memberships set active=false where org_id=$1 and person_id=$2",[tenant,clientA]);
  await as(clientA,"aal2");await denied(exp,[tenant,"contracts",id]);
});

test("contract discount requires separate executive and customer decisions and covers the entire subscription period",async()=>{
  for(const file of ["034_subscription_packages","051_finance_journals","056_retained_records","057_subscription_discounts"])
    await db.query((await readFile("supabase/migrations/202612040"+file+".sql","utf8")).trim().slice(6,-7));
  await grant(tenant,clientA,"M04","subscription.request");await grant(tenant,reviewer,"M20","finance.reconcile");
  const decide="select public.global_subscription_decide($1,$2,'QA subscription evidence')";
  const discount="select public.global_subscription_discount($1,$2,now()-interval '1 day',now()+$3::interval,'QA contract addendum')";
  const confirm="select public.global_subscription_discount_decide($1,$2,'QA consent')";
  const desk=async()=>(await db.query("select public.global_subscription_desk($1) q",[tenant])).rows[0].q;
  for(const [plan,horizon] of [["QA-DISC","2 months"],["QA-SHORT","2 days"]]){
    await as(md,"aal2");const offer=(await db.query("select public.global_subscription_offer($1,'V1','Synthetic paid package','monthly',null,100,'USD',array['M05'],'QA package') id",[plan])).rows[0].id;
    await as(dmd,"aal2");await db.query("select public.global_subscription_publish($1)",[offer]);
    await as(clientA);const id=randomUUID();await db.query("select public.global_subscription_request($1,$2,$3,'QA agreement')",[tenant,offer,id]);
    await as(md);await denied(discount,[id,12.75,horizon]);await as(md,"aal2");await db.query(discount,[id,12.75,horizon]);
    await denied(confirm,[id,"approve"]);await as(dmd,"aal2");await db.query(confirm,[id,"approve"]);
    await as(reviewer);await denied(decide,[id,"finance"],"23514");
    await as(clientB);await denied(confirm,[id,"accept"]);
    await as(clientA);await db.query(confirm,[id,"accept"]);
    const terms=(await desk()).requests.find(row=>row.id===id);assert.equal(terms.amount,"87.25");assert.equal(terms.discount.deduction,"12.75");
    await as(reviewer);
    if(horizon==="2 days"){
      await denied(decide,[id,"finance"],"23514");
      assert.equal((await desk()).requests.find(row=>row.id===id).state,"requested");
    } else {
      await db.query(decide,[id,"finance"]);await as(md,"aal2");await db.query(decide,[id,"propose"]);
      await as(dmd,"aal2");await db.query(decide,[id,"activate"]);const saved=(await db.query("select public.global_retained_records($1,'contracts',0,$2) q",[tenant,id])).rows[0].q[0];
      assert.equal(saved.amount,"87.25");assert.equal(saved.gross_amount,"100.00");assert.equal(saved.discount_amount,"12.75");}
  }
});


test("bilateral signatures bind both scoped representatives to one immutable agreement before activation", async () => {
  for (const migration of ["047_processing_contract_review","058_counterparty_signatures"]) {
    await db.query((await readFile("supabase/migrations/202612040"+migration+".sql","utf8")).trim().slice(6,-7));
  }
  await grant(secondTenant,clientB,"M14","processing.receive");
  for (const [org,person] of [[tenant,reviewer],[secondTenant,reviewer],[secondTenant,clientB]]) {
    await grant(org,person,"M06","agreement.sign");
  }
  for (const org of [tenant,secondTenant]) await db.query(`insert into public.organization_registrations
    (applicant,retry_key,country,legal_name,licence,status,reviewer,decision_ref,decision_at,org_id)
    values($1,gen_random_uuid(),'ZZ','QA partner',$2,'verified',$3,'QA legal',now(),$4)`,[clientA,randomUUID(),md,org]);
  const id=randomUUID(), terms="The processing office receives and returns the listed documents within the defined period.";
  const open=`select public.global_contract_for_signature($1,$2,$3,$2,$4,now(),now()+interval '60 days',
    'QA contract revision 1','QA licence and authority',$5)`;
  const desk="select public.global_contract_signature_desk($1) q";
  const sign="select public.global_contract_sign($1,$2,$3,$4)";
  const approve="select public.global_processing_contract_decide($1,'approved','QA final review')";
  await as(md,"aal2");await db.query(open,[id,tenant,secondTenant,clientB,terms]);
  await db.query(open,[id,tenant,secondTenant,clientB,terms]);
  await denied(open,[id,tenant,secondTenant,clientB,terms+" amended"],"23505");
  const [proposal]=(await db.query(desk,[null])).rows[0].q;
  assert.equal(proposal.terms,terms);assert.match(proposal.fingerprint,/^[a-f0-9]{64}$/);
  const wants=[tenant,id,proposal.fingerprint,true];
  await as(dmd,"aal2");await denied(approve,[id]);
  await as(clientA,"aal2");await denied(desk,[tenant]);await denied(sign,wants);
  await as(reviewer);await denied(sign,wants);
  await as(reviewer,"aal2");await denied(sign,[tenant,id,"0".repeat(64),true]);
  await denied(sign,[tenant,id,proposal.fingerprint,false]);
  await db.query(sign,wants);await db.query(sign,wants);
  await denied(sign,[secondTenant,id,proposal.fingerprint,true]);
  await as(dmd,"aal2");await denied(approve,[id]);
  await as(clientB,"aal2");await denied(desk,[tenant]);
  assert.equal((await db.query(desk,[secondTenant])).rows[0].q[0].fingerprint,proposal.fingerprint);
  await db.query(sign,[secondTenant,id,proposal.fingerprint,true]);
  await db.query("reset role");
  await db.query("update public.permission_grants set expires_at=now() where org_id=$1 and permission='agreement.sign' and person_id=$2",[tenant,reviewer]);
  await as(dmd,"aal2");await denied(approve,[id]);
  await db.query("reset role");
  await db.query("update public.permission_grants set expires_at=null where org_id=$1 and permission='agreement.sign' and person_id=$2",[tenant,reviewer]);
  await as(dmd,"aal2");await db.query(approve,[id]);await db.query(approve,[id]);
  const [complete]=(await db.query(desk,[null])).rows[0].q;
  assert.equal(complete.state,"approved");assert.ok(complete.sourceSigned && complete.officeSigned);
  await db.query("reset role");
  assert.equal((await db.query("select count(*)::int n from public.activity_log where resource=$1 and event='agreement.revision_signed'",[id])).rows[0].n,2);
});


test("independent order dispute review preserves the original terms through redelivery and customer acceptance",async()=>{
  await db.query((await readFile("supabase/migrations/202612040059_order_dispute_resolution.sql","utf8")).trim().slice(6,-7));
  await grant(tenant,reviewer,"M23","order.fulfil");
  await grant(tenant,dmd,"M23","order.fulfil");
  const offer=(await db.query("insert into public.service_offers(org_id,category,title,agreement_ref,approved,valid_until) values($1,'travel','QA service','QA agreed',true,now()+interval '30 days') returning id",[tenant])).rows[0].id;
  await as(clientA);const req=(await db.query("select public.global_request($1,'travel','QA travel','QA service enquiry') id",[randomUUID()])).rows[0].id;
  const order=(await db.query("select public.global_order_open($1,$2) id",[req,offer])).rows[0].id;
  const step="select public.global_order_step($1,$2,$3)";
  const file="select public.global_order_dispute_file($1,$2,$3,'QA customer receipt')";
  const decide="select public.global_order_dispute_decide($1,$2,$3)";
  const desk="select public.global_order_disputes($1,$2) q";
  const attempt=randomUUID(), filing=[order,attempt,"First delivery does not meet the agreed terms"];
  await as(reviewer);await db.query("select public.global_order_quote($1,$2,'QA agreed itinerary',10.25,'USD',now()+interval '2 days')",[tenant,order]);
  await as(clientA);await db.query(step,[order,"accepted",null]);
  await as(reviewer);await db.query(step,[order,"delivered","QA first receipt"]);
  await as(clientB);await denied(file,filing);
  await as(clientA);await db.query(file,filing);await db.query(file,filing);
  await denied(file,[order,attempt,"Changed complaint statement"],"23505");
  await denied(step,[order,"completed",null]);await denied(decide,[attempt,"respond","QA owner response"]);
  await as(clientB);assert.deepEqual((await db.query(desk,[null,false])).rows[0].q,[]);
  await as(reviewer);await db.query(decide,[attempt,"respond","QA original confirmation"]);
  await denied(decide,[attempt,"respond","QA altered response"]);
  await as(dmd,"aal2");await denied(decide,[attempt,"resume","QA conflicted member"]);
  await as(md);await denied(decide,[attempt,"resume","QA no step up"]);
  await as(md,"aal2");const decision=[attempt,"redeliver","QA independent review requires a corrected delivery"];
  await db.query(decide,decision);await db.query(decide,decision);
  await as(clientA);await denied(step,[order,"completed",null]);
  await as(reviewer);await db.query(step,[order,"delivered","QA corrected receipt"]);
  await as(clientA);
  const second=randomUUID();await db.query(step,[order,"disputed",null]);
  await db.query(file,[order,second,"Review the second delivery before acceptance"]);
  await as(md,"aal2");await db.query(decide,[second,"resume","QA second receipt confirms the work"]);
  await as(clientA);await db.query(step,[order,"completed",null]);
  const history=(await db.query(desk,[null,false])).rows[0].q;
  assert.equal(history.length,2);
  assert.deepEqual(history.map(d=>[d.delivery,d.decision]),[["QA corrected receipt","resume"],["QA first receipt","redeliver"]]);
  assert.equal(history[1].amount,"10.25");assert.equal(history[1].response,"QA original confirmation");
});


test("marketplace supplier settlement follows the completed order currency, payable, receipt and reconciled reversal",async()=>{
  await db.query((await readFile("supabase/migrations/202612040060_marketplace_invoices.sql","utf8")).trim().slice(6,-7));
  await grant(tenant,reviewer,"M23","order.fulfil");
  for(const [person,right] of [[reviewer,"finance.approve"],[clientB,"finance.enter"],[md,"finance.approve"],[dmd,"finance.reconcile"]]){
    await grant(tenant,person,"M20",right);
  }
  const offer=(await db.query("insert into public.service_offers(org_id,category,title,agreement_ref,approved,valid_until) values($1,'travel','QA supplied service','QA agreement V1',true,now()+interval '20 days') returning id",[tenant])).rows[0].id;
  const policies={};
  for(const unit of ["USD","EUR"]){
    policies[unit]=(await db.query("insert into public.finance_policies(org_id,book,label,version,currency,amount,effective_from,approved) values($1,'partner',$2,'v3',$2,30.15,now()-interval '2 days',true) returning id",[tenant,unit])).rows[0].id;
  }
  await as(clientA);const req=(await db.query("select public.global_request($1,'travel','QA trip','QA itinerary request') id",[randomUUID()])).rows[0].id;
  const open="select public.global_order_open($1,$2) id",order=(await db.query(open,[req,offer])).rows[0].id;
  assert.equal((await db.query(open,[req,offer])).rows[0].id,order);
  const step="select public.global_order_step($1,$2,$3)",issue="select public.global_order_invoice($1,$2,'QA invoice','QA vendor','QA bill',$3)";
  const desk="select public.global_order_invoice_desk($1,$2) q", remit="select public.global_order_remit($1,$2,$3,$4)";
  const confirm="select public.global_finance_confirm_invoice($1,$2,$3)";
  await as(reviewer);await db.query("select public.global_order_quote($1,$2,'Agreed synthetic travel',45.99,'USD',now()+interval '5 days')",[tenant,order]);
  await as(clientA);await db.query(step,[order,"accepted",null]);await as(reviewer);
  await db.query(step,[order,"delivered","QA delivered"]);await denied(issue,[tenant,order,policies.USD]);
  await as(clientA);await db.query(step,[order,"completed",null]);await denied(issue,[tenant,order,policies.USD]);
  await as(reviewer);await denied(issue,[tenant,order,policies.EUR]);
  await db.query(issue,[tenant,order,policies.USD]);await db.query(issue,[tenant,order,policies.USD]);
  await as(clientA);const invoice=(await db.query(desk,[null,false])).rows[0].q[0];
  assert.equal(invoice.total,"45.99");assert.equal(invoice.agreement,"QA agreement V1");assert.equal(invoice.due,null);assert.equal(invoice.status,"issued");
  await as(clientB);assert.deepEqual((await db.query(desk,[null,false])).rows[0].q,[]);
  await db.query("reset role");await db.query("update public.finance_policies set effective_until=now()-interval '1 day' where id=$1",[policies.USD]);
  const retry=randomUUID(),args=[tenant,order,retry,"QA supplier receipt"];
  await as(clientB);await denied(remit,[secondTenant,order,retry,"QA supplier receipt"]);
  await db.query(remit,args);await db.query(remit,args);await denied(remit,[tenant,order,randomUUID(),"QA second receipt"]);
  await db.query("reset role");const entry=(await db.query("select id,amount from public.finance_entries where retry_key=$1",[retry])).rows[0];
  assert.equal(entry.amount,"30.15");await as(reviewer);await denied(confirm,[tenant,entry.id,"post"]);
  await as(md);await db.query(confirm,[tenant,entry.id,"post"]);await as(dmd);await db.query(confirm,[tenant,entry.id,"reconcile"]);
  const status=async()=>(await db.query(desk,[tenant,true])).rows[0].q[0].status;
  assert.equal(await status(),"reconciled");await as(clientB);
  const reverse="select public.global_finance_enter($1,null,$2,$3,$4) id";
  await denied(reverse,[tenant,entry.id,"QA SUPPLIER RECEIPT",randomUUID()],"23505");
  const reversed=(await db.query(reverse,[tenant,entry.id,"QA returned payment",randomUUID()])).rows[0].id;
  assert.equal(await status(),"reversal pending");
  await as(md);await db.query(confirm,[tenant,reversed,"post"]);await as(dmd);await db.query(confirm,[tenant,reversed,"reconcile"]);
  assert.equal(await status(),"awaiting remittance");
  await as(clientB);await db.query(remit,[tenant,order,randomUUID(),"QA replacement payment"]);
  assert.equal(await status(),"awaiting posting");
});


test("partner service match binds a returned case, the approved counterparties and the exact reconciled payment",async()=>{
  for(const migration of ["047_processing_contract_review","058_counterparty_signatures","060_marketplace_invoices","061_partner_settlement"]){
    await db.query((await readFile("supabase/migrations/202612040"+migration+".sql","utf8")).trim().slice(6,-7));
  }
  const {id:service,agreement}=await custodyFixture();await db.query("reset role");
  const financeMaker=randomUUID();
  await db.query("insert into auth.users(id,email,email_confirmed_at) values($1,'partner-finance@example.invalid',now())",[financeMaker]);
  await grant(tenant,reviewer,"M06","agreement.sign");await grant(secondTenant,clientB,"M06","agreement.sign");
  await grant(tenant,reviewer,"M06","order.fulfil");await grant(tenant,financeMaker,"M20","finance.enter");
  await grant(tenant,md,"M20","finance.approve");await grant(tenant,dmd,"M20","finance.reconcile");
  await db.query(`insert into global_private.processing_contract_reviews(id,source_org,office_org,agency,officer,valid_from,valid_until,agreement_ref,
    source_evidence,office_evidence,licence_evidence,maker,decision,reviewer,decided_at,decision_ref,agreement_id)
    values(gen_random_uuid(),$1,$2,$2,$3,now(),now()+interval '30 days','QA bilateral v1','QA source','QA office','QA licence',$4,'approved',$5,now(),'QA approved',$6)`,
    [tenant,secondTenant,clientB,md,dmd,agreement]);
  const offer=(await db.query("insert into public.service_offers(org_id,category,title,agreement_ref,approved,valid_until) values($1,'partnership','QA processing','QA bilateral v1',true,now()+interval '30 days') returning id",[tenant])).rows[0].id;
  const policy=(await db.query("insert into public.finance_policies(org_id,book,label,version,currency,amount,effective_from,approved) values($1,'partner','QA cost','v1','USD',15,now(),true) returning id",[tenant])).rows[0].id;
  await as(clientA);const req=(await db.query("select public.global_request($1,'partnership','QA processing','QA partner service') id",[randomUUID()])).rows[0].id;
  const order=(await db.query("select public.global_order_open($1,$2) id",[req,offer])).rows[0].id;
  await as(reviewer);await db.query("select public.global_order_quote($1,$2,'QA processing service',25,'USD',now()+interval '2 days')",[tenant,order]);
  await as(clientA);await db.query("select public.global_order_step($1,'accepted',null)",[order]);
  await as(reviewer);await db.query("select public.global_order_step($1,'delivered','QA delivered')",[order]);
  await as(clientA);await db.query("select public.global_order_step($1,'completed',null)",[order]);
  await as(reviewer);await db.query("select public.global_order_invoice($1,$2,'QA invoice',$3,'QA partner bill',$4)",[tenant,order,secondTenant,policy]);
  const match="select public.global_partner_match($1,$2,$3)", desk="select public.global_partner_settlement_desk($1) q";
  const receive="select public.global_partner_payment_accept($1,$2,$3,'QA payee bank receipt')";
  await as(reviewer,"aal2");await denied(match,[tenant,order,service]);
  for(const [person,org,stage] of [[clientB,secondTenant,"accepted"],[reviewer,tenant,"offered"],[clientB,secondTenant,"received"],[clientB,secondTenant,"return_offered"],[reviewer,tenant,"returned"]]){
    await as(person);await db.query("select public.global_custody_step($1,$2,$3,$4)",[org,service,stage,"QA receipt "+stage]);
  }
  await denied(match,[tenant,order,service]);await as(reviewer,"aal2");
  assert.equal((await db.query(desk,[tenant])).rows[0].q.options[0].receipt,"QA receipt returned");
  await denied(match,[tenant,order,randomUUID()]);await db.query(match,[tenant,order,service]);await db.query(match,[tenant,order,service]);
  await as(financeMaker);const attempt=randomUUID();await db.query("select public.global_order_remit($1,$2,$3,'QA cleared partner payment')",[tenant,order,attempt]);
  await db.query("reset role");const entry=(await db.query("select id from public.finance_entries where retry_key=$1",[attempt])).rows[0].id;
  await as(clientB,"aal2");await denied(receive,[secondTenant,order,entry]);await denied(desk,[tenant]);
  await as(md);await db.query("select public.global_finance_confirm_invoice($1,$2,'post')",[tenant,entry]);
  await as(dmd);await db.query("select public.global_finance_confirm_invoice($1,$2,'reconcile')",[tenant,entry]);
  await as(reviewer,"aal2");await denied(receive,[tenant,order,entry]);await as(clientB,"aal2");
  await denied(receive,[secondTenant,order,randomUUID()]);await db.query(receive,[secondTenant,order,entry]);await db.query(receive,[secondTenant,order,entry]);
  const payment=async()=>(await db.query(desk,[secondTenant])).rows[0].q.records[0].payments[0];
  assert.equal((await payment()).state,"confirmed by partner");assert.equal((await payment()).proof,"QA payee bank receipt");
  await as(financeMaker);const reversal=(await db.query("select public.global_finance_enter($1,null,$2,'QA returned transfer',$3) id",[tenant,entry,randomUUID()])).rows[0].id;
  await as(md);await db.query("select public.global_finance_confirm_invoice($1,$2,'post')",[tenant,reversal]);
  await as(dmd);await db.query("select public.global_finance_confirm_invoice($1,$2,'reconcile')",[tenant,reversal]);
  await as(clientB,"aal2");assert.equal((await payment()).state,"reversed");assert.equal((await payment()).proof,"QA payee bank receipt");
  await denied(receive,[secondTenant,order,entry]);
});


test("exceptional custody recovery changes only the approved case after the new officer acknowledges physical receipt",async()=>{
  for(const migration of ["048_custody_return","062_custody_recovery"]){
    await db.query((await readFile("supabase/migrations/202612040"+migration+".sql","utf8")).trim().slice(6,-7));
  }
  const {id,agreement}=await custodyFixture();
  const substitute=randomUUID();await db.query("reset role");
  await db.query("insert into auth.users(id,email,email_confirmed_at) values($1,'replacement@example.invalid',now())",[substitute]);
  await grant(secondTenant,substitute,"M14","processing.receive");
  const move="select public.global_custody_step($1,$2,$3,$4)";
  const propose="select public.global_custody_recover_propose($1,$2,$3,'QA independent evidence of unavailability')";
  const step="select public.global_custody_recover_step($1,$2,$3)", read="select public.global_custody_recovery_desk($1) q";
  await as(md,"aal2");const stale=randomUUID();await db.query(propose,[stale,id,substitute]);
  await as(clientB);await db.query(move,[secondTenant,id,"accepted","QA office acceptance"]);
  await as(dmd,"aal2");await denied(step,[stale,"approve","QA stale review"]);
  await as(reviewer);await db.query(move,[tenant,id,"offered","QA handover"]);
  await as(clientB);await db.query(move,[secondTenant,id,"received","QA original receipt"]);
  await db.query("reset role");
  await db.query("update public.processing_agreements set valid_from=now()-interval '30 days',valid_until=now()-interval '1 day' where id=$1",[agreement]);
  await db.query("update public.permission_grants set expires_at=now() where org_id=$1 and person_id=$2 and permission='processing.receive'",[secondTenant,clientB]);
  const attempt=randomUUID();await as(md);await denied(propose,[attempt,id,substitute]);await as(md,"aal2");
  await denied(propose,[attempt,id,clientA]);await db.query(propose,[attempt,id,substitute]);await db.query(propose,[attempt,id,substitute]);
  await denied(step,[attempt,"approve","QA own approval"]);await as(substitute,"aal2");await denied(step,[attempt,"receive","QA early handover"]);
  await as(dmd,"aal2");await db.query(step,[attempt,"approve","QA independent inspection"]);
  await as(substitute);assert.equal((await db.query(read,[secondTenant])).rows[0].q.records[0].replacingHolder,true);
  await denied(step,[attempt,"receive","QA physical receipt"]);await denied(move,[secondTenant,id,"return_offered","QA early return"]);
  await as(substitute,"aal2");await db.query(step,[attempt,"receive","QA physical receipt"]);await db.query(step,[attempt,"receive","QA physical receipt"]);
  await db.query(move,[secondTenant,id,"return_offered","QA replacement return"]);
  await as(clientB);await denied(move,[secondTenant,id,"return_offered","QA previous officer"]);
  await as(reviewer);await db.query(move,[tenant,id,"returned","QA final source receipt"]);
  await db.query("reset role");
  const result=(await db.query("select c.custodian,c.replacement_officer,a.designated_officer,c.status from public.processing_cases c join public.processing_agreements a on a.id=c.agreement_id where c.id=$1",[id])).rows[0];
  assert.deepEqual(result,{custodian:reviewer,replacement_officer:substitute,designated_officer:clientB,status:"returned"});
  const transitions=(await db.query("select to_status,custodian from public.custody_history where case_id=$1 order by id",[id])).rows;
  assert.deepEqual(transitions.slice(-4).map(h=>h.custodian),[clientB,substitute,substitute,reviewer]);
  assert.equal(transitions.filter(h=>h.to_status==="officer_reassigned").length,1);
});


test("campaign referrals retain routing versions and calculate invoice contribution and ad spend per currency",async()=>{
  for(const migration of ["018_central_crm","038_waiting_crm_leads","060_marketplace_invoices","063_campaign_attribution"]){
    await db.query((await readFile("supabase/migrations/202612040"+migration+".sql","utf8")).trim().slice(6,-7));
  }
  for(const org of [tenant,secondTenant]){
    await grant(org,reviewer,"M08","crm.route");await grant(org,reviewer,"M09","crm.intake");
  }
  await grant(tenant,reviewer,"M20","finance.enter");await grant(secondTenant,reviewer,"M20","finance.reconcile");
  await grant(secondTenant,clientB,"M09","crm.assigned");await grant(secondTenant,clientB,"M23","order.fulfil");
  const policy=randomUUID(),newPolicy=randomUUID(),publish="select public.global_campaign_policy($1,$2,'QA-AD',$3,$4,'web','QA mandate')";
  const route="select public.global_campaign_route($1,$2,$3,'QA campaign enquiry',$4) id";
  const spend="select public.global_campaign_spend($1,$2,$3,$4,$5,$6)",desk="select public.global_campaign_desk($1) q";
  await as(reviewer);await db.query(publish,[tenant,policy,0,secondTenant]);await db.query(publish,[tenant,policy,0,secondTenant]);
  await denied(route,[tenant,policy,"QA-ref-01",false]);const lead=(await db.query(route,[tenant,policy,"QA-ref-01",true])).rows[0].id;
  await as(clientB);await db.query("select public.global_crm_availability($1,true)",[secondTenant]);
  await as(reviewer);assert.equal((await db.query("select public.global_assign_waiting_lead($1,$2) ok",[secondTenant,lead])).rows[0].ok,true);
  await db.query(publish,[tenant,newPolicy,1,tenant]);
  assert.equal((await db.query(route,[tenant,policy,"QA-ref-01",true])).rows[0].id,lead);
  await denied(route,[tenant,policy,"QA-ref-02",true],"23514");await denied(route,[tenant,newPolicy,"QA-ref-01",true],"23505");
  const usd=[tenant,policy,randomUUID(),"USD",5,"QA ad receipt"];
  await db.query(spend,usd);await db.query(spend,usd);await denied(spend,[tenant,newPolicy,randomUUID(),"USD",5,"QA AD RECEIPT"],"23505");
  await db.query(spend,[tenant,policy,randomUUID(),"BDT",10,"QA local receipt"]);
  await as(clientB);await db.query("select public.global_crm_progress($1,$2,'new','contacted')",[secondTenant,lead]);
  await db.query("select public.global_crm_progress($1,$2,'contacted','qualified')",[secondTenant,lead]);
  await db.query("reset role");
  const offer=(await db.query("insert into public.service_offers(org_id,category,title,agreement_ref,approved,valid_until) values($1,'travel','QA campaign service','QA terms',true,now()+interval '1 day') returning id",[secondTenant])).rows[0].id;
  const fee=(await db.query("insert into public.finance_policies(org_id,book,label,version,currency,amount,effective_from,approved) values($1,'partner','QA supplier','v1','USD',30,now(),true) returning id",[secondTenant])).rows[0].id;
  const req=(await db.query("insert into public.service_requests(requester_id,request_key,org_id,service,subject,detail) values($1,gen_random_uuid(),$2,'travel','QA converted','QA conversion detail') returning id",[clientA,secondTenant])).rows[0].id;
  const order=(await db.query("insert into public.service_orders(org_id,offer_id,request_id,status,scope_of_work,amount,currency) values($1,$2,$3,'completed','QA agreed scope',45,'USD') returning id",[secondTenant,offer,req])).rows[0].id;
  await as(clientB);await db.query("select public.global_order_invoice($1,$2,'QA conversion invoice','QA vendor','QA conversion bill',$3)",[secondTenant,order,fee]);
  const conversion="select public.global_campaign_conversion($1,$2,$3,'QA verified enquiry and order')";
  await as(reviewer);await denied(conversion,[tenant,lead,order]);await db.query(conversion,[secondTenant,lead,order]);await db.query(conversion,[secondTenant,lead,order]);
  const terms=async()=>(await db.query(desk,[tenant])).rows[0].q.policies.find(p=>p.id===policy);
  assert.deepEqual((await terms()).metrics.map(m=>[m.currency,m.conversions,m.roi]),[["BDT",0,"-100.00"],["USD",1,"200.00"]]);
  assert.equal((await terms()).current,false);
  await db.query("reset role");await db.query("update public.permission_grants set expires_at=now() where org_id=$1 and person_id=$2 and permission='finance.reconcile'",[secondTenant,reviewer]);
  await as(reviewer);assert.deepEqual((await terms()).metrics,[]);
  await as(clientA);await denied(desk,[tenant]);
});


test("scoped webhook receipt deduplicates messages and restricts the conversation to its assigned staff",async()=>{
  for(const migration of ["038_waiting_crm_leads","064_whatsapp_inbox"]){
    await db.query((await readFile("supabase/migrations/202612040"+migration+".sql","utf8")).trim().slice(6,-7));
  }
  await grant(tenant,reviewer,"M09","crm.webhook");await grant(tenant,clientA,"M09","crm.assigned");await grant(secondTenant,clientB,"M09","crm.intake");
  await as(clientA);await db.query("select public.global_crm_availability($1,true)",[tenant]);await db.query("reset role");
  const cap=randomUUID()+randomUUID();
  await db.query("insert into global_private.whatsapp_channels values('23456','12345',$1,$2,sha256(convert_to($3,'UTF8')),true)",[tenant,reviewer,cap]);
  const ingest="select public.global_whatsapp_inbound($1,'12345',$2,$3::jsonb)",desk="select public.global_conversations($1) q";
  const msg={id:"wamid.qa1",contact:"1234567",timestamp:"1796600000",kind:"text",body:"Synthetic enquiry"};
  await db.query("set local role anon");await denied(ingest,["23456",randomUUID(),JSON.stringify([msg])]);
  await denied(ingest,["34567",cap,JSON.stringify([msg])]);await db.query(ingest,["23456",cap,JSON.stringify([msg,msg])]);
  await db.query(ingest,["23456",cap,JSON.stringify([msg,{...msg,id:"wamid.qa2",body:"STOP"}])]);
  await denied(desk,[tenant]);await as(clientB);assert.deepEqual((await db.query(desk,[secondTenant])).rows[0].q,[]);await denied(desk,[tenant]);
  await as(clientA);const [conversation]=(await db.query(desk,[tenant])).rows[0].q;
  assert.equal(conversation.mine,true);assert.equal(conversation.optedIn,false);assert.equal(conversation.contact,"…4567");
  assert.deepEqual(conversation.messages.map(m=>m.body),["Synthetic enquiry","STOP"]);
  await db.query("reset role");await db.query("update global_private.whatsapp_channels set active=false where phone_id='23456'");
  await db.query("set local role anon");await denied(ingest,["23456",cap,JSON.stringify([msg])]);
});


test("assigned staff follow-ups respect opt-out and takeover and report actual provider receipts only once",async()=>{
  for(const migration of ["038_waiting_crm_leads","064_whatsapp_inbox","065_consent_followups"]){
    await db.query((await readFile("supabase/migrations/202612040"+migration+".sql","utf8")).trim().slice(6,-7));
  }
  await grant(tenant,reviewer,"M09","crm.webhook");await grant(tenant,clientA,"M09","crm.assigned");await grant(secondTenant,clientB,"M09","crm.assigned");
  await as(clientA);await db.query("select public.global_crm_availability($1,true)",[tenant]);
  await db.query("reset role");const cap=randomUUID()+randomUUID();
  await db.query("insert into global_private.whatsapp_channels values('23456','12345',$1,$2,sha256(convert_to($3,'UTF8')),true)",[tenant,reviewer,cap]);
  await db.query("insert into global_private.whatsapp_templates values('23456','followup','en_US',true)");
  const anon=async()=>{await db.query("reset role");await db.query("set local role anon");};
  const msg={id:"qa-1",contact:"1234567",timestamp:"1796600000",kind:"text",body:"Synthetic"};
  const ingest="select public.global_whatsapp_inbound('23456','12345',$1,$2::jsonb)";
  await anon();await db.query(ingest,[cap,JSON.stringify([msg])]);await as(clientA);
  const [{id:c}]=(await db.query("select public.global_conversations($1) q",[tenant])).rows[0].q;
  const control="select public.global_conversation_control($1,$2,$3,$4,'QA documented consent or control')",schedule="select public.global_followup_schedule($1,$2,$3,$4,'followup','en_US',now()+interval '1 hour')";
  const claim="select public.global_followup_claim($1,$2,'23456','12345',$3,$4) q";
  const read=async()=>(await db.query("select public.global_followup_desk($1) q",[tenant])).rows[0].q[c];
  await denied(schedule,[tenant,c,randomUUID(),0]);await as(clientB);await denied(control,[secondTenant,c,0,"opt_in"]);
  await as(clientA);await db.query(control,[tenant,c,0,"opt_in"]);const first=randomUUID();
  await db.query(schedule,[tenant,c,first,1]);await db.query(control,[tenant,c,1,"takeover"]);await denied(claim,[tenant,first,cap,randomUUID()]);
  assert.equal((await read()).jobs[0].state,"suppressed");await db.query(control,[tenant,c,2,"resume"]);
  assert.equal((await read()).jobs[0].state,"suppressed");const second=randomUUID();await db.query(schedule,[tenant,c,second,3]);
  await anon();await db.query(ingest,[cap,JSON.stringify([{...msg,id:"qa-stop",body:"STOP"}])]);
  await as(clientA);assert.equal((await read()).jobs.find(j=>j.id===second).state,"suppressed");
  await denied(control,[tenant,c,3,"opt_in"],"23514");await db.query(control,[tenant,c,4,"opt_in"]);
  const third=randomUUID(),reserved=randomUUID();await db.query(schedule,[tenant,c,third,5]);await denied(claim,[tenant,third,cap,reserved]);
  await db.query("reset role");await db.query("update global_private.crm_followups set due_at=now()-interval '1 minute' where id=$1",[third]);await as(clientA);
  await denied(claim,[tenant,third,randomUUID(),reserved]);const args=[tenant,third,cap,reserved];
  assert.deepEqual((await db.query(claim,args)).rows[0].q,{contact:"1234567",name:"followup",language:"en_US"});await denied(claim,args);
  const statuses="select public.global_whatsapp_statuses('23456','12345',$1,$2::jsonb)";
  const event={id:"wamid-out",contact:"1234567",status:"delivered",timestamp:"1796600020"};
  await anon();await db.query(statuses,[cap,JSON.stringify([event,event,{...event,status:"sent"},{...event,contact:"7654321",status:"read"}])]);
  await as(clientA);const result="select public.global_followup_result('23456','12345',$1,$2,'accepted','wamid-out')";
  await db.query(result,[cap,reserved]);await db.query(result,[cap,reserved]);
  assert.equal((await read()).jobs.find(j=>j.id===third).state,"delivered");
  await anon();await db.query(statuses,[cap,JSON.stringify([{...event,status:"read"}])]);
  await as(clientA);assert.equal((await read()).jobs.find(j=>j.id===third).state,"read");
  await as(clientB);assert.deepEqual((await db.query("select public.global_followup_desk($1) q",[secondTenant])).rows[0].q,{});
});


test("case cancellation preserves the employment outcome and complaint rights while separating consent, finance and follow-up",async()=>{
  const {item}=await employmentFixture();await db.query("reset role");
  for(const migration of ["020_case_stage_fees","036_dispute_appeals","066_case_cancellation"]){
    await db.query((await readFile("supabase/migrations/202612040"+migration+".sql","utf8")).trim().slice(6,-7));
  }
  await grant(tenant,reviewer,"M19","case.manage");await grant(tenant,reviewer,"M22","dispute.resolve");
  await db.query("insert into global_private.employment_reviews(case_id,state,terms,contract_ref,author,employment_outcome) values($1,'contract',$2,'QA contract',$3,'pending')",[item,contractFixture,reviewer]);
  const id=randomUUID(),file="select public.global_case_cancel_request($1,$2,$3,'QA customer requests cancellation','QA request receipt')";
  const desk="select public.global_case_cancellation_desk($1,$2) q",step="select public.global_case_cancel_step($1,$2,$3,$4,$5)";
  await as(clientB);await denied(desk,[null,item]);await as(reviewer);
  await db.query(file,[tenant,item,id]);await db.query(file,[tenant,item,id]);
  await as(dmd);await denied(step,[tenant,id,1,"finance","QA premature"]);
  await as(clientA);await db.query(step,[null,id,1,"consent","QA confirmed by customer"]);
  const complaint=(await db.query("select public.global_case_dispute($1,$2,'QA unresolved complaint') id",[item,dmd])).rows[0].id;
  await as(dmd);assert.deepEqual((await db.query("select public.global_cancellation_finance_queue($1) id",[tenant])).rows.map(r=>r.id),[item]);
  await db.query(step,[tenant,id,2,"finance","QA zero balance checked"]);
  await as(md);await denied(step,[tenant,id,3,"cancel","QA closure review"],"23514");
  await as(reviewer);await db.query("select public.global_resolve_dispute($1,$2,'resolved_without_compensation','QA decision')",[tenant,complaint]);
  await as(md);await db.query(step,[tenant,id,3,"cancel","QA closure review"]);
  await as(clientA);await db.query(step,[null,id,4,"note","QA return appointment completed"]);
  await db.query("select public.global_appeal_step(null,$1,0,'submit','QA appeal','QA follow-up appeal evidence',null)",[complaint]);
  const state=(await db.query(desk,[null,item])).rows[0].q;assert.equal(state.caseStatus,"cancelled");
  assert.deepEqual(state.requests[0].history.map(h=>h.operation),["requested","consent","finance","cancel","note"]);
  assert.equal(state.requests[0].history[2].proof,"Finance review recorded");
  await db.query("reset role");assert.equal((await db.query("select employment_outcome from global_private.employment_reviews where case_id=$1",[item])).rows[0].employment_outcome,"pending");
  await denied("update public.employment_cases set status='closed_successfully' where id=$1",[item],"23514");
});


test("shift scheduling rejects overlaps and timesheet review preserves original attendance and correction history",async()=>{
  for(const file of ["041_employee_attendance","067_shifts_timesheets"])
    await db.query((await readFile("supabase/migrations/202612040"+file+".sql","utf8")).trim().slice(6,-7));
  await grant(tenant,clientA,"M21","attendance.record");await grant(tenant,reviewer,"M21","shift.manage");
  await grant(tenant,clientA,"M21","timesheet.review");await grant(tenant,md,"M21","timesheet.review");await grant(secondTenant,clientB,"M21","timesheet.review");
  const orig=randomUUID(),other=randomUUID();
  await db.query("insert into global_private.attendance_intervals values($1,$2,$3,now()-interval '10 hours',now()-interval '8 hours'),($4,$2,$3,now()-interval '6 hours',now()-interval '4 hours')",[orig,tenant,clientA,other]);
  const schedule="select public.global_shift_schedule($1,$2,$3,now()+interval '1 day',now()+interval '1 day 8 hours',$4,'QA service')";
  await as(clientA);await denied(schedule,[tenant,clientA,randomUUID(),"Asia/Dhaka"]);
  await as(reviewer);await denied(schedule,[tenant,clientB,randomUUID(),"Asia/Dhaka"]);await denied(schedule,[tenant,clientA,randomUUID(),"Not/A_Zone"],"23514");
  const shift=randomUUID();await db.query(schedule,[tenant,clientA,shift,"Asia/Dhaka"]);await db.query(schedule,[tenant,clientA,shift,"Asia/Dhaka"]);
  await denied(schedule,[tenant,clientA,randomUUID(),"Asia/Dhaka"],"23514");
  const change="select public.global_timesheet_correct($1,$2,$3,now()-interval '10 hours',now()-$4::interval,'QA correction reference')";
  const review="select public.global_timesheet_review($1,$2,$3,'QA independent receipt')";
  const desk="select public.global_timesheet_desk($1,now()-interval '1 day') q";
  await as(clientA);const bad=randomUUID();await db.query(change,[tenant,orig,bad,"5 hours"]);await denied(review,[tenant,bad,"approved"]);
  await as(md);await denied(review,[tenant,bad,"approved"],"23514");await db.query(review,[tenant,bad,"declined"]);
  await as(clientA);const ok=randomUUID();await db.query(change,[tenant,orig,ok,"7 hours"]);await as(clientB);await denied(review,[secondTenant,ok,"approved"]);
  await as(md);await db.query(review,[tenant,ok,"approved"]);await db.query(review,[tenant,ok,"approved"]);
  await as(clientA);const result=(await db.query(desk,[tenant])).rows[0].q;
  assert.equal(result.shifts[0].zone,"Asia/Dhaka");
  const actual=result.intervals.find(h=>h.id===orig);assert.equal(Date.parse(actual.ends)-Date.parse(actual.originalEnd),3600000);
  assert.deepEqual(actual.corrections.map(c=>c.decision),["declined","approved"]);
  await as(clientB);assert.deepEqual((await db.query(desk,[secondTenant])).rows[0].q.intervals,[]);
});

test("shift leave updates the schedule and approved overtime follows effective attendance into payroll", async () => {
  for (const file of ["041_employee_attendance","067_shifts_timesheets","068_shift_leave_overtime"])
    await db.query((await readFile("supabase/migrations/202612040"+file+".sql","utf8")).trim().slice(6,-7));
  for (const p of ["attendance.record","leave.review"]) await grant(tenant,clientA,"M21",p);
  for (const p of ["leave.review","overtime.review","shift.manage","timesheet.review"]) await grant(tenant,reviewer,"M21",p);
  await grant(tenant,dmd,"M21","payroll.prepare"); await grant(secondTenant,clientB,"M21","leave.review");
  const [future,past,adjacent,actual,leave,first,second] = Array.from({length:7},()=>randomUUID());
  await db.query(`insert into global_private.employee_shifts values
    ($1,$4,$5,now()+interval '1 day',now()+interval '1 day 8 hours','Asia/Dhaka','Future shift',$6),
    ($2,$4,$5,now()-interval '12 hours',now()-interval '8 hours','Asia/Dhaka','First duty',$6),
    ($3,$4,$5,now()-interval '7 hours',now()-interval '5 hours','Asia/Dhaka','Second duty',$6)`,[future,past,adjacent,tenant,clientA,reviewer]);
  await db.query("insert into global_private.attendance_intervals values($1,$2,$3,now()-interval '13 hours',now()-interval '5 hours')",[actual,tenant,clientA]);
  const request = "select public.global_shift_request($1,$2,$3,$4,$5,'QA request reference')";
  const decide = "select public.global_shift_decide($1,$2,$3,'QA review evidence')";
  const desk = "select public.global_shift_requests_desk($1,now()-interval '1 day') desk";
  await as(clientA); await db.query(request,[tenant,future,leave,"leave",null]); await db.query(request,[tenant,future,leave,"leave",null]);
  await denied(decide,[tenant,leave,"approved"]); await denied(request,[tenant,past,randomUUID(),"leave",null],"23514");
  await db.query(request,[tenant,past,first,"overtime",actual]);
  await denied(request,[tenant,adjacent,randomUUID(),"overtime",actual],"23505");
  await as(clientB); await denied(decide,[secondTenant,leave,"approved"]); assert.deepEqual((await db.query(desk,[secondTenant])).rows[0].desk,[]);
  await as(reviewer); await db.query(decide,[tenant,leave,"approved"]); await db.query(decide,[tenant,first,"approved"]);
  await db.query(decide,[tenant,first,"approved"]);
  const calendar=(await db.query("select public.global_timesheet_desk($1,now()) d",[tenant])).rows[0].d;
  assert.equal(calendar.shifts.find(s=>s.id===future).onLeave,true);
  await as(dmd); let pay=(await db.query(desk,[tenant])).rows[0].desk;
  assert.equal(pay.length,1); assert.equal(pay[0].requests[0].approvedSeconds,7200);
  await as(clientA); await denied(request,[tenant,adjacent,second,"overtime",actual],"23514");
  const correction=randomUUID();
  await db.query("select public.global_timesheet_correct($1,$2,$3,now()-interval '12 hours',now()-interval '5 hours','QA corrected start')",[tenant,actual,correction]);
  await as(reviewer); await db.query("select public.global_timesheet_review($1,$2,'approved','QA checked correction')",[tenant,correction]);
  await as(dmd); pay=(await db.query(desk,[tenant])).rows[0].desk;
  assert.equal(pay[0].requests[0].approvedSeconds,null);
  await as(clientA); await db.query(request,[tenant,past,second,"overtime",actual]); await as(reviewer); await db.query(decide,[tenant,second,"approved"]);
  await as(dmd); pay=(await db.query(desk,[tenant])).rows[0].desk;
  assert.deepEqual(pay[0].requests.map(r=>r.approvedSeconds),[null,3600]);
});

test("employee task evidence and sourced performance observations require independent review", async () => {
  await db.query((await readFile("supabase/migrations/202612040069_employee_work_reviews.sql","utf8")).trim().slice(6,-7));
  for(const permission of ["task.assign","measure.assign","task.review","measure.review"])
    await grant(tenant,reviewer,"M21",permission);
  for(const permission of ["work.submit","task.review","measure.review"]) await grant(tenant,clientA,"M21",permission);
  await grant(secondTenant,clientB,"M21","task.review");
  const [task,measure,submitted,first,revision]=Array.from({length:5},()=>randomUUID());
  const assign="select public.global_work_assign($1,$2,$3,$4,'QA dated work',current_date-4,current_date,'QA scoped source',$5,$6,$7)";
  const submit="select public.global_work_submit($1,$2,$3,$4,'QA completion source')";
  const review="select public.global_work_review($1,$2,$3,'QA independent observation')";
  const desk="select public.global_employee_work_desk($1) d";
  await as(reviewer);
  await denied(assign,[tenant,task,clientB,"task",null,null,null]);
  await db.query(assign,[tenant,task,clientA,"task",null,null,null]);
  await db.query(assign,[tenant,measure,clientA,"measure","minutes",10,"maximum"]);
  await db.query(assign,[tenant,measure,clientA,"measure","minutes",10,"maximum"]);
  await as(clientA); await denied(submit,[tenant,task,submitted,99],"23514");
  await db.query(submit,[tenant,task,submitted,null]); await db.query(submit,[tenant,measure,first,12]);
  await denied(review,[tenant,first,"accepted"]);
  await as(clientB); await denied(review,[secondTenant,submitted,"accepted"]);
  assert.equal((await db.query(desk,[secondTenant])).rows[0].d.items.length,0);
  await as(reviewer); await db.query(review,[tenant,submitted,"accepted"]); await db.query(review,[tenant,first,"returned"]);
  await as(clientA); await denied(submit,[tenant,task,randomUUID(),null],"23505"); await db.query(submit,[tenant,measure,revision,11]);
  await as(reviewer); await db.query(review,[tenant,revision,"accepted"]); await db.query(review,[tenant,revision,"accepted"]);
  await as(clientA); const items=(await db.query(desk,[tenant])).rows[0].d.items;
  assert.equal(items.find(w=>w.id===task).submit,false);
  const metric=items.find(w=>w.id===measure); assert.equal(metric.source,"QA scoped source");
  assert.deepEqual(metric.results.map(r=>[r.revision,r.actual,r.decision,r.met]),[[1,"12","returned",null],[2,"11","accepted",false]]);
});

test("training certificates bind one passed assessment and verify only for its holder or authorized organization",async()=>{
  const profile=(await db.query("select to_regclass('global_private.account_profiles') name")).rows[0].name;
  for(const file of [...(profile?[]:["014_account_identity"]),"030_staff_training","070_training_certificates"])
    await db.query((await readFile("supabase/migrations/202612040"+file+".sql","utf8")).trim().slice(6,-7));
  await grant(tenant,reviewer,"M21","training.manage");await grant(tenant,clientA,"M21","training.learn");
  await grant(tenant,clientB,"M21","training.learn");await grant(secondTenant,clientB,"M21","training.manage");
  await as(reviewer);const item=(await db.query("select public.global_training_assign($1,$2,'QA handling course',current_date+3) id",[tenant,clientA])).rows[0].id;
  const certify="select public.global_training_certify($1,$2,$3) id",verify="select public.global_training_certificate($1,$2) c";
  const step="select public.global_training_step($1,$2,$3,$4,$5)";
  await denied(certify,[tenant,item,0]);await as(clientA);await db.query(step,[tenant,item,0,"submit","QA practice evidence"]);
  await as(reviewer);await denied(certify,[tenant,item,1]);await db.query(step,[tenant,item,1,"ready","QA assessment passed"]);
  await denied(certify,[tenant,item,1],"40001");await as(clientA);await denied(certify,[tenant,item,2]);
  await as(reviewer);const cert=(await db.query(certify,[tenant,item,2])).rows[0].id;
  assert.equal((await db.query(certify,[tenant,item,2])).rows[0].id,cert);
  await as(clientB);await denied(verify,[tenant,cert]);await denied(verify,[secondTenant,cert]);
  await as(clientA);const c=(await db.query(verify,[tenant,cert])).rows[0].c;
  assert.equal(c.learner,clientA);assert.equal(c.assessment,"QA assessment passed");assert.equal(c.revision,2);
  const desk=(await db.query("select public.global_training_desk($1) d",[tenant])).rows[0].d;
  assert.equal(desk.tasks[0].certificate,cert);assert.equal(desk.tasks[0].canIssue,false);
});

test("probation uses employee-confirmed initial terms from an onboarded offer with independent decision history", async () => {
  const app=await shortlistCareer();
  await db.query("reset role");
  await db.query((await readFile("supabase/migrations/202612040071_employment_terms_probation.sql","utf8")).trim().slice(6,-7));
  await grant(tenant,clientA,"M21","terms.self");await grant(tenant,reviewer,"M21","terms.prepare");
  await grant(tenant,reviewer,"M21","probation.review");await grant(tenant,md,"M21","probation.review");
  await grant(tenant,dmd,"M21","payroll.prepare");await grant(secondTenant,clientB,"M21","terms.self");
  const employment=randomUUID(),terms=randomUUID(),decision=randomUUID();
  const offer="QA accepted hourly terms 12 USD plus 20 overtime";
  await db.query("insert into global_private.career_hiring(application_id,stage,offer_terms,accepted_at) values($1,'onboarded',$2,now()-interval '3 months')",[app,offer]);
  await db.query("insert into global_private.corporate_employees(id,application_id,identity_evidence_ref,onboarded_by) values($1,$2,'QA identity receipt',$3)",[employment,app,reviewer]);
  const prepare="select public.global_terms_prepare($1,$2,$3,current_date-90,current_date-1,'hour',12,20,'USD','QA signed agreement')";
  const respond="select public.global_terms_respond($1,$2,$3,'QA employee receipt')";
  const decide="select public.global_probation_decide($1,$2,$3,0,$4,$5,'QA probation review')";
  const desk="select public.global_terms_desk($1) d";
  await as(reviewer);await db.query(prepare,[tenant,employment,terms]);await db.query(prepare,[tenant,employment,terms]);
  await denied(prepare,[tenant,employment,randomUUID()],"23505");
  await as(dmd);assert.deepEqual((await db.query(desk,[tenant])).rows[0].d.records,[]);
  await as(md);await denied(decide,[tenant,terms,decision,"confirmed",null]);
  await as(clientB);await denied(respond,[secondTenant,terms,"accepted"]);
  await as(clientA);assert.equal((await db.query(desk,[tenant])).rows[0].d.records[0].offer,offer);
  await db.query(respond,[tenant,terms,"accepted"]);
  await as(reviewer);await denied(decide,[tenant,terms,decision,"confirmed",null]);
  await as(md);await db.query(decide,[tenant,terms,decision,"confirmed",null]);await db.query(decide,[tenant,terms,decision,"confirmed",null]);
  await denied(decide,[tenant,terms,randomUUID(),"not_confirmed",null],"23514");
  await as(dmd);const pay=(await db.query(desk,[tenant])).rows[0].d.records[0];
  assert.equal(pay.rate,"12.00");assert.equal(pay.offer,null);assert.deepEqual(pay.decisions,[]);
  await as(clientA);assert.equal((await db.query(desk,[tenant])).rows[0].d.records[0].decisions[0].decision,"confirmed");
});

test("gross payroll rechecks confirmed terms, overtime and corrected attendance before independent MFA approval",async()=>{
  const app=await shortlistCareer();await db.query("reset role");
  for(const file of ["041_employee_attendance","067_shifts_timesheets","068_shift_leave_overtime","071_employment_terms_probation","072_gross_payroll_approval"])
    await db.query((await readFile("supabase/migrations/202612040"+file+".sql","utf8")).trim().slice(6,-7));
  for(const perm of ["terms.self","attendance.record"]) await grant(tenant,clientA,"M21",perm);
  for(const perm of ["payroll.prepare","payroll.approve","terms.prepare"]) await grant(tenant,reviewer,"M21",perm);
  for(const perm of ["overtime.review","timesheet.review","payroll.approve"]) await grant(tenant,md,"M21",perm);
  await grant(secondTenant,clientB,"M21","payroll.approve");
  const [employment,terms,h,s,ot,first,change,resub,newOt]=Array.from({length:9},()=>randomUUID());
  await db.query("set local timezone='UTC'");
  await db.query("insert into global_private.career_hiring(application_id,stage,offer_terms,accepted_at) values($1,'onboarded','QA accepted hourly terms',now()-interval '1 month')",[app]);
  await db.query("insert into global_private.corporate_employees(id,application_id,identity_evidence_ref,onboarded_by) values($1,$2,'QA verified',$3)",[employment,app,reviewer]);
  await db.query("insert into global_private.employee_shifts values($1,$2,$3,(current_date-2)+time '08:00',(current_date-2)+time '16:00','UTC','QA shift',$4)",[s,tenant,clientA,reviewer]);
  await db.query("insert into global_private.attendance_intervals values($1,$2,$3,(current_date-2)+time '07:00',(current_date-2)+time '17:00')",[h,tenant,clientA]);
  await as(reviewer);await db.query("select public.global_terms_prepare($1,$2,$3,current_date-30,current_date+30,'hour',12,20,'USD','QA contract')",[tenant,employment,terms]);
  const prepare="select public.global_payroll_prepare($1,$2,$3,current_date-2,current_date-2,'QA payroll basis')";
  const dec="select public.global_payroll_decide($1,$2,$3,'QA checked source')";
  await denied(prepare,[tenant,terms,first]);
  await as(clientA);await db.query("select public.global_terms_respond($1,$2,'accepted','QA employee')",[tenant,terms]);
  const claim="select public.global_shift_request($1,$2,$3,'overtime',$4,'QA late shift')",approve="select public.global_shift_decide($1,$2,'approved','QA checked overtime')";
  await db.query(claim,[tenant,s,ot,h]);await as(reviewer);await denied(prepare,[tenant,terms,first],"23514");
  await as(md);await db.query(approve,[tenant,ot]);await as(reviewer);await db.query(prepare,[tenant,terms,first]);
  await db.query(prepare,[tenant,terms,first]);await denied(prepare,[tenant,terms,resub],"23514");
  const desk="select public.global_payroll_desk($1) d";
  assert.equal((await db.query(desk,[tenant])).rows[0].d.statements[0].gross,"136.00");
  await as(reviewer,"aal2");await denied(dec,[tenant,first,"approved"]);
  await as(clientA);assert.deepEqual((await db.query(desk,[tenant])).rows[0].d.statements,[]);
  await db.query("select public.global_timesheet_correct($1,$2,$3,(current_date-2)+time '07:00',(current_date-2)+time '18:00','QA extended duty')",[tenant,h,change]);
  await as(md,"aal2");await denied(dec,[tenant,first,"approved"],"23514");
  await db.query("select public.global_timesheet_review($1,$2,'approved','QA correction')",[tenant,change]);
  await denied(dec,[tenant,first,"approved"],"23514");await db.query(dec,[tenant,first,"returned"]);
  await as(reviewer);await denied(prepare,[tenant,terms,resub],"23514");
  await as(clientA);await db.query(claim,[tenant,s,newOt,h]);await as(md);await db.query(approve,[tenant,newOt]);
  await as(reviewer);await db.query(prepare,[tenant,terms,resub]);await as(md);await denied(dec,[tenant,resub,"approved"]);
  await as(clientB,"aal2");await denied(dec,[secondTenant,resub,"approved"]);
  await as(md,"aal2");await db.query(dec,[tenant,resub,"approved"]);await db.query(dec,[tenant,resub,"approved"]);
  await as(clientA);const pay=(await db.query(desk,[tenant])).rows[0].d.statements;
  assert.equal(pay.length,1);assert.equal(pay[0].gross,"156.00");assert.equal(pay[0].decision,"approved");
});

test("payroll journals bind exclusively to an approved gross statement and reopen after a reconciled reversal",async()=>{
  const app=await shortlistCareer();await db.query("reset role");
  for(const f of ["041_employee_attendance","051_finance_journals","055_fee_policy_versions","067_shifts_timesheets","068_shift_leave_overtime",
    "071_employment_terms_probation","072_gross_payroll_approval","073_payroll_journals"])
    await db.query((await readFile("supabase/migrations/202612040"+f+".sql","utf8")).trim().slice(6,-7));
  await grant(tenant,reviewer,"M20","finance.enter");await grant(tenant,reviewer,"M21","payroll.post");await grant(tenant,clientA,"M20","finance.approve");
  await grant(tenant,md,"M20","finance.approve");await grant(tenant,dmd,"M20","finance.reconcile");await grant(tenant,clientA,"M21","terms.self");
  const [employment,terms,pay,policy,attempt]=Array.from({length:5},()=>randomUUID());
  await db.query("insert into global_private.career_hiring(application_id,stage,offer_terms,accepted_at) values($1,'onboarded','QA accepted offer',now())",[app]);
  await db.query("insert into global_private.corporate_employees(id,application_id,identity_evidence_ref,onboarded_by) values($1,$2,'QA verified',$3)",[employment,app,reviewer]);
  await db.query(`insert into global_private.employee_terms(id,employment_id,org_id,employee,starts,probation_due,pay_cycle,base_rate,overtime_rate,currency,contract_ref,offer_snapshot,preparer,response)
    values($1,$2,$3,$4,current_date-40,current_date-10,'week',240,20,'USD','QA contract','QA approved offer',$5,'accepted')`,[terms,employment,tenant,clientA,reviewer]);
  await db.query(`insert into global_private.payroll_statements(id,terms_id,org_id,employee,start_day,end_day,currency,basis,gross,maker,reference,decision,checker)
    values($1,$2,$3,$4,current_date-10,current_date-4,'USD','{}',240,$5,'QA statement','approved',$6)`,[pay,terms,tenant,clientA,reviewer,md]);
  await db.query("insert into public.finance_policies(id,org_id,book,label,version,currency,amount,effective_from,approved) values($1,$2,'payroll','QA gross','01','USD',240,now(),true)",[policy,tenant]);
  const enter="select public.global_payroll_posting_enter($1,$2,$3,$4,$5) id",desk="select public.global_payroll_posting_desk($1) d";
  const confirm="select public.global_finance_confirm($1,$2,$3)";
  await as(reviewer,"aal2");await denied(enter,[tenant,pay,policy,attempt,"QA posting"],"23514");
  await db.query("reset role");await db.query(`insert into global_private.journal_mappings(id,org_id,policy_id,policy_version,debit,credit,evidence,maker,decision,reviewer)
    values(gen_random_uuid(),$1,$2,'01','WAGES','WAGES-PAYABLE','QA mapping',$3,'approved',$4)`,[tenant,policy,reviewer,md]);
  await as(reviewer);await denied(enter,[tenant,pay,policy,attempt,"QA posting"]);await as(reviewer,"aal2");
  await denied("select public.global_finance_enter($1,$2,null,'QA free entry',$3)",[tenant,policy,randomUUID()]);
  const ledger=(await db.query("select public.global_finance_desk($1) d",[tenant])).rows[0].d;assert.ok(!ledger.policies.some(p=>p.id===policy));
  const posted=(await db.query(enter,[tenant,pay,policy,attempt,"QA posting"])).rows[0].id;
  assert.equal((await db.query(enter,[tenant,pay,policy,attempt,"QA posting"])).rows[0].id,posted);
  await denied(enter,[tenant,pay,policy,randomUUID(),"QA duplicate"],"23514");
  await as(clientA);await denied(confirm,[tenant,posted,"post"]);await as(md);await db.query(confirm,[tenant,posted,"post"]);
  await as(dmd);await db.query(confirm,[tenant,posted,"reconcile"]);await as(reviewer,"aal2");
  assert.equal((await db.query(desk,[tenant])).rows[0].d[0].entries[0].status,"reconciled");
  const rev=(await db.query("select public.global_finance_enter($1,null,$2,'QA gross reversal',$3) id",[tenant,posted,randomUUID()])).rows[0].id;
  await denied(enter,[tenant,pay,policy,randomUUID(),"QA premature"],"23514");
  await as(md);await db.query(confirm,[tenant,rev,"post"]);await as(dmd);await db.query(confirm,[tenant,rev,"reconcile"]);
  await as(reviewer,"aal2");assert.equal((await db.query(desk,[tenant])).rows[0].d[0].entries[0].status,"reversed");
  await db.query(enter,[tenant,pay,policy,randomUUID(),"QA replacement"]);
  await db.query("reset role");const journal=(await db.query("select debit,credit,amount from global_private.posted_journals where entry_id=$1",[rev])).rows[0];
  assert.deepEqual(journal,{debit:"WAGES-PAYABLE",credit:"WAGES",amount:"240.00"});
});

test("contractual commission validates its invoice percentage, separate partner consent and three-role reconciliation",async()=>{
  const hiring=(await db.query("select to_regclass('global_private.corporate_employees') name")).rows[0].name;
  for(const f of [...(hiring?[]:["013_corporate_hiring"]),"041_employee_attendance","047_processing_contract_review","051_finance_journals",
    "055_fee_policy_versions","058_counterparty_signatures","060_marketplace_invoices","061_partner_settlement","067_shifts_timesheets",
    "068_shift_leave_overtime","071_employment_terms_probation","072_gross_payroll_approval","073_payroll_journals","074_partner_commission"])
    await db.query((await readFile("supabase/migrations/202612040"+f+".sql","utf8")).trim().slice(6,-7));
  const {id:service,agreement}=await custodyFixture();await db.query("reset role");
  await grant(tenant,reviewer,"M06","agreement.sign");await grant(secondTenant,clientB,"M06","agreement.sign");
  await grant(tenant,clientA,"M20","finance.enter");await grant(tenant,reviewer,"M20","finance.approve");
  await grant(tenant,md,"M20","finance.approve");await grant(tenant,dmd,"M20","finance.reconcile");
  const [offer,order,bill,rate,claim,attempt]=Array.from({length:6},()=>randomUUID());
  await db.query("insert into public.service_offers values($1,$2,'partnership','QA partner service','QA mandate',true,now()+interval '1 month')",[offer,tenant]);
  await as(clientA);const req=(await db.query("select public.global_request($1,'partnership','QA partner claim','QA completed service') id",[randomUUID()])).rows[0].id;
  await db.query("reset role");
  await db.query("insert into public.service_orders(id,org_id,offer_id,request_id,status,amount,currency) values($1,$2,$3,$4,'completed',200,'USD')",[order,tenant,offer,req]);
  await db.query("insert into public.finance_policies(id,org_id,book,label,version,currency,amount,effective_from,approved) values($1,$2,'partner','Supplier','01','USD',75,now(),true),($3,$2,'commission','QA agency commission','02','USD',10,now(),true)",[bill,tenant,rate]);
  await db.query("insert into global_private.order_invoices(order_id,org_id,invoice_ref,scope,customer_total,currency,service_agreement,supplier_name,supplier_bill,policy,version,supplier_due,issuer) values($1,$2,'QA invoice','QA service',200,'USD','QA mandate','QA agency','QA bill',$3,'01',75,$4)",[order,tenant,bill,reviewer]);
  await db.query("insert into global_private.partner_service_matches(order_id,case_id,agreement_id,payer,payee,mandate,sender,case_receipt) values($1,$2,$3,$4,$5,'QA mandate',$6,'QA return')",[order,service,agreement,tenant,secondTenant,reviewer]);
  await db.query("insert into global_private.journal_mappings(id,org_id,policy_id,policy_version,debit,credit,evidence,maker,decision,reviewer) values(gen_random_uuid(),$1,$2,'02','COMMISSION','PAYABLE','QA approved map',$3,'approved',$4)",[tenant,rate,md,dmd]);
  const propose="select public.global_commission_propose($1,$2,$3,$4,$5,'QA clause 4.2')",accept="select public.global_commission_accept($1,$2,'accepted','QA signed amount')";
  const enter="select public.global_commission_enter($1,$2,$3,$4) id",confirm="select public.global_finance_confirm_invoice($1,$2,$3)";
  const desk="select public.global_commission_desk($1) d";
  await as(reviewer,"aal2");await denied(propose,[tenant,order,claim,rate,6],"23514");await db.query(propose,[tenant,order,claim,rate,5]);
  await denied(accept,[tenant,claim]);await as(clientA,"aal2");await denied(enter,[tenant,claim,attempt,"QA posting"]);
  await as(clientB);await denied(accept,[secondTenant,claim]);await as(clientB,"aal2");await db.query(accept,[secondTenant,claim]);
  assert.equal((await db.query(desk,[secondTenant])).rows[0].d.claims[0].amount,"10.00");
  await as(clientA,"aal2");await denied("select public.global_finance_enter($1,$2,null,'QA unbound',$3)",[tenant,rate,randomUUID()]);
  const entry=(await db.query(enter,[tenant,claim,attempt,"QA posting"])).rows[0].id;
  assert.equal((await db.query(enter,[tenant,claim,attempt,"QA posting"])).rows[0].id,entry);await denied(enter,[tenant,claim,randomUUID(),"QA duplicate"],"23514");
  await as(reviewer);await denied(confirm,[tenant,entry,"post"]);
  await db.query("reset role");await db.query("update public.finance_policies set effective_from=now()-interval '3 days',effective_until=now()-interval '1 day' where id=$1",[rate]);
  await as(md);await db.query(confirm,[tenant,entry,"post"]);await as(dmd);await db.query(confirm,[tenant,entry,"reconcile"]);
  await as(clientB,"aal2");assert.equal((await db.query(desk,[secondTenant])).rows[0].d.claims[0].entries[0].status,"reconciled");
  await as(clientA,"aal2");const rev=(await db.query("select public.global_finance_enter($1,null,$2,'QA returned commission',$3) id",[tenant,entry,randomUUID()])).rows[0].id;
  await denied(enter,[tenant,claim,randomUUID(),"QA early replacement"],"23514");
  await as(md);await db.query(confirm,[tenant,rev,"post"]);await as(dmd);await db.query(confirm,[tenant,rev,"reconcile"]);
  await as(clientB,"aal2");assert.equal((await db.query(desk,[secondTenant])).rows[0].d.claims[0].entries[0].status,"reversed");
  await as(clientA,"aal2");await db.query(enter,[tenant,claim,randomUUID(),"QA replacement"]);
});

test("effective promotions and transfers preserve authority, reject stale placement and retain approval history",async()=>{
  await rehearseStaffPlacement();await db.query((await readFile("supabase/migrations/202612040075_personnel_changes.sql","utf8")).trim().slice(6,-7));
  for(const k of ["promotion.prepare","promotion.review","transfer.prepare","transfer.review"])await grant(tenant,reviewer,"M21",k);
  for(const k of ["promotion.review","transfer.review"])await grant(tenant,md,"M21",k);
  await grant(secondTenant,clientB,"M21","transfer.review");await grant(tenant,clientA,"M21","terms.self");
  const [branch,foreign,promotion,transfer,future]=Array.from({length:5},()=>randomUUID());
  await db.query("update public.memberships set designation='Associate' where org_id=$1 and person_id=$2",[tenant,clientA]);
  await db.query("insert into global_private.organization_units(id,org_id,kind,name) values($1,$2,'branch','North'),($3,$4,'branch','Other org')",[branch,tenant,foreign,secondTenant]);
  const propose="select public.global_personnel_propose($1,$2,$3,$4,$5,$6,current_date+$7::int,'QA change order')";
  const step="select public.global_personnel_step($1,$2,$3,'QA decision evidence')";
  await as(reviewer);await denied(propose,[tenant,md,promotion,"promotion","Manager",null,0]);
  await denied(propose,[tenant,clientA,transfer,"transfer",null,foreign,0]);
  await db.query(propose,[tenant,clientA,promotion,"promotion","Senior associate",null,0]);
  await as(reviewer,"aal2");await denied(step,[tenant,promotion,"approved"]);await as(md);await denied(step,[tenant,promotion,"approved"]);
  await as(md,"aal2");await db.query(step,[tenant,promotion,"approved"]);await db.query(step,[tenant,promotion,"apply"]);await db.query(step,[tenant,promotion,"apply"]);
  await as(reviewer);await db.query(propose,[tenant,clientA,transfer,"transfer",null,branch,0]);
  await as(clientB,"aal2");await denied(step,[secondTenant,transfer,"approved"]);
  await as(md,"aal2");await db.query(step,[tenant,transfer,"approved"]);
  await db.query("reset role");await db.query("update public.memberships set placement_revision=placement_revision+1 where org_id=$1 and person_id=$2",[tenant,clientA]);
  await as(md,"aal2");await denied(step,[tenant,transfer,"apply"],"40001");await db.query(step,[tenant,transfer,"cancel"]);
  await as(reviewer);await db.query(propose,[tenant,clientA,future,"transfer",null,branch,1]);await as(md,"aal2");
  await db.query(step,[tenant,future,"approved"]);await denied(step,[tenant,future,"apply"]);await db.query(step,[tenant,future,"cancel"]);
  const last=randomUUID();await as(reviewer);await db.query(propose,[tenant,clientA,last,"transfer",null,branch,0]);await as(md,"aal2");
  await db.query(step,[tenant,last,"approved"]);await db.query(step,[tenant,last,"apply"]);
  await as(clientA);const {changes}=(await db.query("select public.global_personnel_desk($1) d",[tenant])).rows[0].d;
  assert.equal(changes.find(c=>c.id===promotion).old,"Associate");assert.equal(changes.find(c=>c.id===last).new,"North");
  assert.ok(changes.find(c=>c.id===transfer).cancelled);await db.query("reset role");
  const membership=(await db.query("select designation,unit_id from public.memberships where org_id=$1 and person_id=$2",[tenant,clientA])).rows[0];
  assert.deepEqual(membership,{designation:"Senior associate",unit_id:branch});
  assert.deepEqual((await db.query("select permission from public.permission_grants where org_id=$1 and person_id=$2",[tenant,clientA])).rows,[{permission:"terms.self"}]);
});

test("confidential employee grievances and discipline require a named independent examiner and an employee response",async()=>{
  await db.query((await readFile("supabase/migrations/202612040076_confidential_staff_reviews.sql","utf8")).trim().slice(6,-7));
  await grant(tenant,clientA,"M21","grievance.open");await grant(tenant,clientA,"M21","terms.self");
  await grant(tenant,reviewer,"M21","discipline.open");await grant(tenant,reviewer,"M21","staffcase.review");
  await grant(tenant,md,"M21","staffcase.review");await grant(tenant,dmd,"M21","staffcase.review");await grant(secondTenant,clientB,"M21","staffcase.review");
  const [grievance,discipline,reply,outcome]=Array.from({length:4},()=>randomUUID());
  const open="select public.global_staff_case_open($1,$2,$3,$4,$5,'QA private statement','QA private receipt')";
  const step="select public.global_staff_case_event($1,$2,$3,$4,$5,'QA detailed disposition','QA evidence',$6)";
  const desk="select public.global_staff_case_desk($1) d";
  await as(clientA);await denied(open,[tenant,grievance,"grievance",reviewer,md]);
  await as(clientA,"aal2");await denied(open,[tenant,grievance,"grievance",reviewer,reviewer]);
  await db.query(open,[tenant,grievance,"grievance",reviewer,md]);await db.query(open,[tenant,grievance,"grievance",reviewer,md]);
  await as(reviewer,"aal2");assert.deepEqual((await db.query(desk,[tenant])).rows[0].d.cases,[]);
  await denied(step,[tenant,grievance,randomUUID(),0,"decision",null]);
  await db.query(open,[tenant,discipline,"discipline",clientA,md]);
  await as(md,"aal2");await denied(step,[tenant,discipline,randomUUID(),0,"decision",null]);
  await as(clientB,"aal2");assert.deepEqual((await db.query(desk,[secondTenant])).rows[0].d.cases,[]);
  await as(dmd,"aal2");assert.deepEqual((await db.query(desk,[tenant])).rows[0].d.cases,[]);
  await as(clientA,"aal2");await db.query(step,[tenant,discipline,reply,0,"response",null]);
  await denied(step,[tenant,grievance,randomUUID(),0,"reassign",dmd]);
  await db.query("reset role");await db.query("update public.permission_grants set expires_at=now()-interval '1 minute' where org_id=$1 and person_id=$2 and permission='staffcase.review'",[tenant,md]);
  await as(clientA,"aal2");await db.query(step,[tenant,grievance,randomUUID(),0,"reassign",dmd]);
  await as(reviewer,"aal2");await db.query(step,[tenant,discipline,randomUUID(),1,"reassign",dmd]);
  await as(dmd,"aal2");await db.query(step,[tenant,discipline,outcome,2,"decision",null]);await db.query(step,[tenant,discipline,outcome,2,"decision",null]);
  await db.query(step,[tenant,grievance,randomUUID(),1,"decision",null]);
  await as(clientA,"aal2");await denied(step,[tenant,discipline,randomUUID(),3,"response",null],"40001");
  const {cases}=(await db.query(desk,[tenant])).rows[0].d;assert.equal(cases.length,2);
  assert.deepEqual(cases.find(c=>c.id===discipline).events.map(e=>e.action),["response","reassign","decision"]);
  assert.ok(cases.every(c=>c.closed));
});

test("scoped employee offboarding ends the current session workspace, retains payroll and preserves other employments",async()=>{
  await rehearseStaffPlacement();const app=await shortlistCareer();await db.query("reset role");
  for(const f of ["041_employee_attendance","067_shifts_timesheets","068_shift_leave_overtime","071_employment_terms_probation","072_gross_payroll_approval","077_scoped_offboarding"])
    await db.query((await readFile("supabase/migrations/202612040"+f+".sql","utf8")).trim().slice(6,-7));
  await grant(tenant,clientA,"M21","attendance.record");await grant(secondTenant,clientA,"M21","attendance.record");
  await grant(tenant,reviewer,"M21","exit.prepare");await grant(tenant,reviewer,"M21","exit.review");await grant(tenant,md,"M21","exit.review");
  await grant(secondTenant,clientB,"M21","exit.review");await grant(tenant,dmd,"M21","payroll.prepare");
  await db.query("set local timezone='UTC'");
  const [employment,terms,pay,past,future]=Array.from({length:5},()=>randomUUID());
  await db.query("insert into global_private.career_hiring(application_id,stage,offer_terms,accepted_at) values($1,'onboarded','QA signed terms',now())",[app]);
  await db.query("insert into global_private.corporate_employees(id,application_id,identity_evidence_ref,onboarded_by) values($1,$2,'QA identity receipt',$3)",[employment,app,reviewer]);
  await db.query(`insert into global_private.employee_terms(id,employment_id,org_id,employee,starts,probation_due,pay_cycle,base_rate,overtime_rate,currency,contract_ref,offer_snapshot,preparer,response)
    values($1,$2,$3,$4,current_date-60,current_date-30,'week',120,20,'USD','QA contract','QA offer',$5,'accepted')`,[terms,employment,tenant,clientA,reviewer]);
  await db.query(`insert into global_private.payroll_statements(id,terms_id,org_id,employee,start_day,end_day,currency,basis,gross,maker,reference,decision,checker)
    values($1,$2,$3,$4,current_date-30,current_date-24,'USD','{}',120,$5,'QA earned wages','approved',$6)`,[pay,terms,tenant,clientA,reviewer,md]);
  await db.query("insert into public.staff_invitations(org_id,email,designation,capability,issuer,issued_as) values($1,'recipient@example.invalid','QA role','membership.only',$2,'organization'),($1,'qa-new@example.invalid','QA role','membership.only',$3,'organization')",[tenant,reviewer,clientA]);
  const propose="select public.global_employee_exit_prepare($1,$2,$3,current_date+$4::int,'QA approved separation','QA handover')";
  const decide="select public.global_employee_exit_decide($1,$2,$3,'QA checked exit')";
  await as(reviewer,"aal2");await denied(propose,[tenant,md,past,0]);await db.query(propose,[tenant,clientA,future,1]);
  await as(md,"aal2");await denied(decide,[tenant,future,"completed"],"23514");await db.query(decide,[tenant,future,"returned"]);
  await as(reviewer,"aal2");await db.query(propose,[tenant,clientA,past,0]);await denied(decide,[tenant,past,"completed"]);
  await as(clientB,"aal2");await denied(decide,[secondTenant,past,"completed"]);
  await as(md);await denied(decide,[tenant,past,"completed"]);await as(md,"aal2");await db.query(decide,[tenant,past,"completed"]);await db.query(decide,[tenant,past,"completed"]);
  await as(clientA);const rights=(await db.query("select public.global_attendance_access($1) old,public.global_attendance_access($2) other",[tenant,secondTenant])).rows[0];
  assert.deepEqual(rights,{old:false,other:true});
  await as(dmd);assert.equal((await db.query("select public.global_payroll_desk($1) d",[tenant])).rows[0].d.statements[0].gross,"120.00");
  await as(md,"aal2");const exit=(await db.query("select public.global_employee_exit_desk($1) d",[tenant])).rows[0].d.exits.find(e=>e.id===past);assert.equal(exit.ended,2);
  await db.query("reset role");assert.equal((await db.query("select identity_evidence_ref from global_private.corporate_employees where id=$1",[employment])).rows[0].identity_evidence_ref,"QA identity receipt");
  assert.equal((await db.query("select count(*)::int n from public.permission_grants where org_id=$1 and person_id=$2 and (expires_at is null or expires_at>clock_timestamp())",[tenant,clientA])).rows[0].n,0);
});

test("pilgrimage acceptance binds the licensed operator, independently verified package version and customer quote",async()=>{
  await db.query((await readFile("supabase/migrations/202612040078_pilgrimage_packages.sql","utf8")).trim().slice(6,-7));
  await grant(tenant,reviewer,"M24","order.fulfil");await grant(tenant,reviewer,"M24","operator.verify");await grant(tenant,md,"M24","operator.verify");
  await grant(secondTenant,clientB,"M24","operator.verify");
  const [offer,edition]=Array.from({length:2},()=>randomUUID());
  await db.query("insert into public.service_offers values($1,$2,'pilgrimage','QA Umrah package','QA operator contract',true,now()+interval '2 months')",[offer,tenant]);
  await as(clientA);const req=(await db.query("select public.global_request($1,'pilgrimage','QA group travel','QA package enquiry') id",[randomUUID()])).rows[0].id;
  const order=(await db.query("select public.global_order_open($1,$2) id",[req,offer])).rows[0].id;
  await as(reviewer);await db.query("select public.global_order_quote($1,$2,'QA itinerary and terms',250,'USD',now()+interval '7 days')",[tenant,order]);
  const propose="select public.global_pilgrimage_package_propose($1,$2,$3,'v1','QA package',current_date+10,current_date+15,'QA operator licence',current_date+$4::int,'QA issuer proof','QA verified eligibility documents',true)";
  const decide="select public.global_pilgrimage_package_review($1,$2,$3,'QA independent verification')";
  const consent="select public.global_pilgrimage_accept($1,$2,$3,'USD','QA confirmed package')";
  const desk="select public.global_pilgrimage_package_desk($1,$2) d";
  await denied(propose,[tenant,offer,edition,14],"23514");await db.query(propose,[tenant,offer,edition,30]);
  await as(reviewer,"aal2");await denied(decide,[tenant,edition,"approved"]);
  await as(clientB,"aal2");await denied(decide,[secondTenant,edition,"approved"]);await denied(desk,[secondTenant,order]);
  await as(clientA);assert.deepEqual((await db.query(desk,[null,order])).rows[0].d.packages,[]);
  await denied("select public.global_order_step($1,'accepted',null)",[order],"23514");
  await as(md);await denied(decide,[tenant,edition,"approved"]);await as(md,"aal2");await db.query(decide,[tenant,edition,"approved"]);
  assert.equal((await db.query("select public.global_pilgrimage_review_queue($1) q",[tenant])).rows[0].q[0].id,order);
  await as(clientB);await denied(consent,[order,edition,250]);await as(clientA);await denied(consent,[order,edition,249],"23514");
  await db.query(consent,[order,edition,250]);await db.query(consent,[order,edition,250]);
  let result=(await db.query(desk,[null,order])).rows[0].d;assert.equal(result.status,"accepted");assert.equal(result.packages[0].evidence,null);
  assert.ok(result.packages[0].selected);await as(md,"aal2");await db.query(decide,[tenant,edition,"revoke"]);
  await as(clientA);result=(await db.query(desk,[null,order])).rows[0].d;assert.equal(result.packages[0].status,"revoked");assert.ok(result.packages[0].selected);
});

async function pilgrimBookingFixture(){
  for(const f of ["078_pilgrimage_packages","079_pilgrim_clearance_itinerary"])
    await db.query((await readFile("supabase/migrations/202612040"+f+".sql","utf8")).trim().slice(6,-7));
  await grant(tenant,reviewer,"M24","order.fulfil");await grant(tenant,reviewer,"M24","group.manage");await grant(tenant,reviewer,"M24","group.verify");
  await grant(tenant,md,"M24","operator.verify");await grant(tenant,md,"M24","pilgrim.verify");await grant(tenant,dmd,"M24","group.verify");
  const [offer,edition]=Array.from({length:2},()=>randomUUID());
  await db.query("insert into public.service_offers values($1,$2,'pilgrimage','QA Umrah group','QA licence',true,now()+interval '1 month')",[offer,tenant]);
  await as(clientA);const req=(await db.query("select public.global_request($1,'pilgrimage','QA group','QA family booking') id",[randomUUID()])).rows[0].id;
  const order=(await db.query("select public.global_order_open($1,$2) id",[req,offer])).rows[0].id;
  await as(reviewer);await db.query("select public.global_order_quote($1,$2,'QA travel terms',250,'USD',now()+interval '2 days')",[tenant,order]);
  await db.query("select public.global_pilgrimage_package_propose($1,$2,$3,'A','QA package',current_date+2,current_date+6,'QA operator licence',current_date+30,'QA official evidence','QA package traveler rules',true)",[tenant,offer,edition]);
  await as(md,"aal2");await db.query("select public.global_pilgrimage_package_review($1,$2,'approved','QA checked licence')",[tenant,edition]);
  await as(clientA);await db.query("select public.global_pilgrimage_accept($1,$2,250,'USD','QA confirmed terms')",[order,edition]);
  return {order,edition};
}
test("pilgrim evidence and group itinerary require separate checks and keep customer rosters isolated",async()=>{
  const {order,edition}=await pilgrimBookingFixture();
  const [person,bad,good,group,wrong]=Array.from({length:5},()=>randomUUID());
  await grant(secondTenant,clientB,"M24","pilgrim.verify");const submit="select public.global_pilgrim_submit($1,$2,$3,$4,'QA private document set','QA visa approval',current_date+$5::int)";
  const review="select public.global_pilgrim_check($1,$2,$3,$4,'QA document examiner')";
  const allocate="select public.global_pilgrim_allocate($1,$2,$3,$4,'QA boarding manifest')";
  const prepare="select public.global_pilgrim_group($1,$2,$3,'QA Group A','QA confirmed flights','QA hotel booking','QA transfer confirmation','QA field duty contact',current_date+2,current_date+$4::int)";
  const verify="select public.global_pilgrim_group_decide($1,$2,$3,'approved','QA supplier confirmations')";
  const roster="select public.global_pilgrim_roster($1,$2) d";
  await as(clientB,"aal2");await denied(roster,[secondTenant,order]);await denied(submit,[order,person,bad,"QA traveler",30]);
  await as(clientA);await db.query(submit,[order,person,bad,"QA traveler",4]);await db.query(submit,[order,wrong,randomUUID(),"QA withdrawn traveler",20]);
  await db.query("select public.global_pilgrim_withdraw($1,$2,'QA booking correction')",[order,wrong]);
  await as(md,"aal2");await denied(review,[tenant,order,bad,"cleared"],"23514");await db.query(review,[tenant,order,bad,"returned"]);
  await as(clientA);await db.query(submit,[order,person,good,"QA traveler",6]);await as(reviewer);
  await denied(prepare,[tenant,order,group,5],"23514");await db.query(prepare,[tenant,order,group,6]);await denied(allocate,[tenant,order,person,group],"23514");
  await as(reviewer,"aal2");await denied(verify,[tenant,order,group]);await as(dmd,"aal2");await db.query(verify,[tenant,order,group]);
  await as(reviewer);await denied(allocate,[tenant,order,person,group],"23514");await as(md,"aal2");await db.query(review,[tenant,order,good,"cleared"]);
  await as(reviewer);await db.query(allocate,[tenant,order,person,group]);await db.query(allocate,[tenant,order,person,group]);
  const operations=(await db.query(roster,[tenant,order])).rows[0].d;
  assert.ok(operations.travelers.every(t=>t.checks.every(c=>c.documents===null && c.visa===null)));
  await as(clientA);const own=(await db.query(roster,[null,order])).rows[0].d;
  assert.equal(own.travelers.find(t=>t.id===person).checks[1].visa,"QA visa approval");
  assert.equal(own.groups[0].hotel,"QA hotel booking");assert.equal(own.groups[0].support,"QA field duty contact");
  assert.equal(own.travelers.find(t=>t.id===wrong).withdrawn,"QA booking correction");
  await denied("select public.global_pilgrim_withdraw($1,$2,'QA post allocation')",[order,person],"23514");
  await as(md,"aal2");await db.query("select public.global_pilgrimage_package_review($1,$2,'revoke','QA licence withdrawn')",[tenant,edition]);
  await as(clientA);await denied(submit,[order,randomUUID(),randomUUID(),"QA late traveler",20],"23514");
});

test("pilgrimage closure requires return, field evidence, cleared itinerary and independently reconciled booking funds",async()=>{
  const {order,edition}=await pilgrimBookingFixture();
  await db.query("reset role");
  for(const f of ["051_finance_journals","055_fee_policy_versions","080_pilgrimage_payment_closure"])
    await db.query((await readFile("supabase/migrations/202612040"+f+".sql","utf8")).trim().slice(6,-7));
  await grant(tenant,reviewer,"M20","finance.enter");await grant(tenant,md,"M20","finance.approve");await grant(tenant,dmd,"M20","finance.reconcile");
  const [policy,person,check,group]=Array.from({length:4},()=>randomUUID());
  await db.query("insert into public.finance_policies(id,org_id,book,label,version,currency,amount,effective_from,approved) values($1,$2,'pilgrimage','QA package','01','USD',250,now(),true)",[policy,tenant]);
  const desk="select public.global_pilgrim_payment_desk($1) d";
  const enter="select public.global_pilgrim_payment_enter($1,$2,$3,$4,$5) id", confirm="select public.global_finance_confirm($1,$2,$3)";
  const deliver="select public.global_order_step($1,'delivered','QA return and field support receipt')";
  await as(reviewer,"aal2");await denied(enter,[tenant,order,policy,randomUUID(),"QA missing mapping"],"23514");
  await db.query("reset role");
  await db.query("insert into global_private.journal_mappings(id,org_id,policy_id,policy_version,debit,credit,evidence,maker,decision,reviewer) values(gen_random_uuid(),$1,$2,'01','BANK','PILGRIMAGE','QA mapping',$3,'approved',$4)",[tenant,policy,reviewer,md]);
  await as(clientA);await db.query("select public.global_pilgrim_submit($1,$2,$3,'QA traveler','QA documents','QA visa',current_date+10)",[order,person,check]);
  await as(md,"aal2");await db.query("select public.global_pilgrim_check($1,$2,$3,'cleared','QA verified visa')",[tenant,order,check]);
  await as(reviewer);await db.query("select public.global_pilgrim_group($1,$2,$3,'QA Group','QA flight','QA hotel','QA bus','QA support',current_date-2,current_date+6)",[tenant,order,group]);
  await denied(enter,[tenant,order,policy,randomUUID(),"QA MFA required"]);
  await as(dmd,"aal2");await db.query("select public.global_pilgrim_group_decide($1,$2,$3,'approved','QA verified hotel and support')",[tenant,order,group]);
  await as(reviewer,"aal2");const args=[tenant,order,policy,randomUUID(),"QA bank receipt"];
  const entry=(await db.query(enter,args)).rows[0].id;assert.equal((await db.query(enter,args)).rows[0].id,entry);
  await denied(enter,[tenant,order,policy,randomUUID(),"QA duplicate"],"23514");
  await as(md);await denied(confirm,[tenant,entry,"post"]);await as(md,"aal2");await db.query(confirm,[tenant,entry,"post"]);
  await as(reviewer,"aal2");assert.equal((await db.query(desk,[tenant])).rows[0].d[0].settled,false);
  await as(dmd,"aal2");await db.query(confirm,[tenant,entry,"reconcile"]);
  await as(reviewer,"aal2");assert.equal((await db.query(desk,[tenant])).rows[0].d[0].settled,true);
  // Simulate the return date for this transaction's package only.
  await denied(deliver,[order],"23514");await db.query("reset role");
  await db.query("update global_private.pilgrimage_packages set departs=current_date,returns_on=current_date where id=$1",[edition]);
  await as(reviewer,"aal2");await denied(deliver,[order],"23514");
  await db.query("select public.global_pilgrim_allocate($1,$2,$3,$4,'QA airport manifest')",[tenant,order,person,group]);
  await denied("select public.global_order_step($1,'delivered',' ')",[order],"23514");await db.query(deliver,[order]);
  const rev=(await db.query("select public.global_finance_enter($1,null,$2,'QA bank reversal',$3) id",[tenant,entry,randomUUID()])).rows[0].id;
  await as(clientA);const close="select public.global_order_step($1,'completed',null)";await denied(close,[order],"23514");
  await as(md,"aal2");await db.query(confirm,[tenant,rev,"post"]);await as(dmd,"aal2");await db.query(confirm,[tenant,rev,"reconcile"]);
  await as(reviewer,"aal2");const second=(await db.query(enter,[tenant,order,policy,randomUUID(),"QA replacement receipt"])).rows[0].id;
  await as(md,"aal2");await db.query(confirm,[tenant,second,"post"]);await as(dmd,"aal2");await db.query(confirm,[tenant,second,"reconcile"]);
  await as(clientA);await db.query(close,[order]);await as(reviewer,"aal2");
  await db.query("select public.global_finance_enter($1,null,$2,'QA post-close refund',$3)",[tenant,second,randomUUID()]);
  const result=(await db.query(desk,[tenant])).rows[0].d[0];assert.equal(result.status,"completed");assert.equal(result.settled,false);
});

test("domain claims require independent MFA and resolve only active approved organization branding",async()=>{
  await db.query((await readFile("supabase/migrations/202612040081_verified_brand_domains.sql","utf8")).trim().slice(6,-7));
  await grant(tenant,reviewer,"M25","brand.manage");await grant(tenant,reviewer,"M25","brand.verify");await grant(tenant,md,"M25","brand.verify");
  await grant(secondTenant,clientA,"M25","brand.manage");await grant(secondTenant,clientB,"M25","brand.verify");
  const id=randomUUID(),other=randomUUID(),host="pilgrims.example.org";
  const req="select public.global_brand_request($1,$2,$3,$4)",decide="select public.global_brand_review($1,$2,$3,'QA approval receipt')";
  const lookup="select public.global_brand_lookup($1) d";
  await as(reviewer);await denied(req,[tenant,id,host,"QA Agency"]);await as(reviewer,"aal2");await db.query(req,[tenant,id,host,"QA Agency"]);
  await denied(decide,[tenant,id,"published"]);await as(clientB,"aal2");await denied(decide,[secondTenant,id,"published"]);
  await as(md,"aal2");await db.query(decide,[tenant,id,"published"]);await as(clientA,"aal2");await db.query(req,[secondTenant,other,host,"QA Second Agency"]);
  await as(clientB,"aal2");await db.query(decide,[secondTenant,other,"published"]);
  await db.query("reset role");await db.query("set local role anon");await denied("select * from global_private.brand_requests");
  assert.equal((await db.query(lookup,[host])).rows[0].d.length,2);assert.deepEqual((await db.query(lookup,["sub."+host])).rows[0].d,[]);
  await as(clientB,"aal2");await db.query(decide,[secondTenant,other,"withdraw"]);await as(clientA);
  assert.deepEqual((await db.query(lookup,[host])).rows[0].d.map(x=>x.label),["QA Agency"]);
  await db.query("reset role");await db.query("update public.entitlements set starts_at=now()-interval '2 days',ends_at=now()-interval '1 day' where org_id=$1 and module='M25'",[tenant]);
  await db.query("set local role anon");assert.deepEqual((await db.query(lookup,[host])).rows[0].d,[]);
});

test("overseas demand publication binds employer approval, capacity, applications and case stages to the approved workflow",async()=>{
 for(const f of ["028_managed_saudi_activation","082_employer_demand_publication"])await db.query((await readFile("supabase/migrations/202612040"+f+".sql","utf8")).trim().slice(6,-7));
 await grant(tenant,reviewer,"M10","demand.manage");await grant(tenant,reviewer,"M10","demand.verify");await grant(tenant,md,"M10","demand.verify");
 await grant(tenant,reviewer,"M19","case.manage");await grant(secondTenant,clientB,"M10","demand.verify");
 const [flow,alt,jobId,sa]=Array.from({length:4},()=>randomUUID());
 for(const [id,country] of [[flow,"QA"],[alt,"SA"]]){
  await db.query("insert into public.country_workflows values($1,$2,'QA demand version',true)",[id,country]);
  await db.query("insert into public.country_stages values($1,1,'employment_verified','Employment','M18'),($1,2,'contract_verified','Contract','M18'),($1,3,'financial_reconciliation','Finance','M20')",[id]);
 }
 const make="select public.global_demand_request($1,$2,'QA Employer','QA demand letter',$3,1,'QA Vacancy','QA Location','QA demand for a verified overseas vacancy',current_date+10)";
 const approve="select public.global_demand_decide($1,$2,'publish','QA independent employer confirmation')";
 const apply="select public.global_apply($1,'Synthetic applicant statement') id";
 await as(reviewer,"aal2");await db.query(make,[tenant,jobId,flow]);await db.query(make,[tenant,sa,alt]);await denied(approve,[tenant,jobId]);
 await as(clientA);await denied(apply,[jobId],"P0002");await as(clientB,"aal2");await denied(approve,[secondTenant,jobId]);await as(md,"aal2");
 await denied(approve,[tenant,sa],"23514");await db.query(approve,[tenant,jobId]);await db.query(approve,[tenant,jobId]);
 await as(clientA);const a=(await db.query(apply,[jobId])).rows[0].id;await as(clientB);const b=(await db.query(apply,[jobId])).rows[0].id;
 const open="select public.global_case_open($1,$2,$3,$4,now()+interval '3 days') id";
 await as(reviewer);
 for(const item of [a,b]){
  await db.query("select public.global_review($1,$2,'submitted','under_review')",[tenant,item]);
  await db.query("select public.global_review($1,$2,'under_review','shortlisted')",[tenant,item]);
 }
 await denied(open,[tenant,a,alt,reviewer],"23514");const c=(await db.query(open,[tenant,a,flow,reviewer])).rows[0].id;
 await denied(open,[tenant,b,flow,reviewer],"23514");
 await db.query("reset role");assert.equal((await db.query("select count(*)::int n from public.case_stages where case_id=$1",[c])).rows[0].n,3);
 await denied("update public.case_stages set code='inapplicable' where case_id=$1 and position=1",[c],"23514");
 await db.query("update public.country_stages set label='Changed after approval' where workflow_id=$1 and position=1",[flow]);
 await as(dmd);await denied(apply,[jobId],"23514");
});

test("assistant brief scopes CRM ownership, UTC task deadlines and audit to the caller",async()=>{
 for(const f of ["023_assistant_availability","069_employee_work_reviews","083_scoped_assistant_brief"])await db.query((await readFile("supabase/migrations/202612040"+f+".sql","utf8")).trim().slice(6,-7));
 await grant(tenant,reviewer,"M27","assistant.use");await grant(tenant,reviewer,"M09","crm.assigned");await grant(tenant,clientB,"M21","work.submit");
 const read="select public.global_assistant_brief($1,$2) d";
 await as(reviewer);await denied(read,[tenant,"own_deadlines"]);await denied(read,[secondTenant,"own_leads"]);
 await grant(tenant,reviewer,"M21","work.submit");await db.query("reset role");
 for(const who of [reviewer,clientB])await db.query("insert into global_private.employee_work(id,org_id,employee,assigner,kind,title,starts,due,source) values(gen_random_uuid(),$1,$2,$3,'task','QA daily task',(now() at time zone 'UTC')::date,(now() at time zone 'UTC')::date,'QA assignment')",[tenant,who,md]);
 await as(reviewer);assert.deepEqual((await db.query(read,[tenant,"own_deadlines"])).rows[0].d.counts,{overdue:0,today:1,next_seven_days:0});
 assert.deepEqual((await db.query(read,[tenant,"own_leads"])).rows[0].d.counts,{});await denied(read,[tenant,"unlisted"],"23514");
 await db.query("reset role");assert.equal((await db.query("select count(*)::int n from public.activity_log where org_id=$1 and actor=$2 and event like 'assistant.read.%'",[tenant,reviewer])).rows[0].n,2);
});

test("operating report stores UTC overlap, missing denominators and currency provenance without peer data",async()=>{
 const profile=(await db.query("select to_regclass('global_private.account_profiles') name")).rows[0].name;
 for(const f of [...(profile?[]:["014_account_identity"]),"030_staff_training","037_executive_reports","041_employee_attendance",
  "018_central_crm","038_waiting_crm_leads","060_marketplace_invoices","063_campaign_attribution","067_shifts_timesheets","069_employee_work_reviews","070_training_certificates",
  "082_employer_demand_publication","084_report_operating_metrics"])
  await db.query((await readFile("supabase/migrations/202612040"+f+".sql","utf8")).trim().slice(6,-7));
 const day="2026-02-01",attempt=randomUUID(),campaign=randomUUID(),receipt=randomUUID();
 await grant(tenant,clientA,"M21","work.submit");await grant(secondTenant,clientB,"M21","work.submit");
 await db.query("insert into global_private.attendance_intervals(id,org_id,employee,started_at,ended_at) values(gen_random_uuid(),$1,$2,'2026-01-31T23:30Z','2026-02-01T01:30Z'),(gen_random_uuid(),$3,$4,'2026-02-01T01:30Z','2026-02-01T03:30Z')",[tenant,clientA,secondTenant,clientB]);
 await db.query("insert into global_private.campaign_policies(id,sponsor,code,revision,destination,channel,mandate,maker) values($1,$2,'QA',1,$2,'web','QA mandate',$3)",[campaign,tenant,reviewer]);
 await db.query("insert into global_private.campaign_spend values($1,$2,$3,'USD',42.50,'QA spend receipt',$4)",[receipt,campaign,tenant,reviewer]);
 await db.query("insert into public.activity_log(actor,org_id,event,resource,recorded_at) values($1,$2,'campaign.spend_recorded',$3,'2026-02-01T00:00Z')",[reviewer,tenant,receipt]);
 const save="select public.global_create_executive_report($1,$2,$2,$3)",read="select public.global_executive_reports($1,$2) d";
 await as(reviewer,"aal2");await denied(save,[tenant,day,attempt]);await as(md,"aal2");await db.query(save,[tenant,day,attempt]);
 const snapshot=(await db.query(read,[tenant,attempt])).rows[0].d[0].metrics.operating;
 const lookup=Object.fromEntries(snapshot.map(x=>[x.id,x]));assert.equal(lookup.attendance.value,"1.50");assert.equal(lookup.performance.value,null);
 assert.equal(lookup.campaign_leads.value,"0");assert.equal(lookup.conversion.value,null);
 assert.deepEqual(lookup.spend,{id:"spend",unit:"USD",value:"42.50"});await denied(read,[secondTenant,attempt]);
 await db.query("reset role");await db.query("update global_private.campaign_spend set amount=90 where id=$1",[receipt]);
 await as(dmd,"aal2");assert.deepEqual((await db.query(read,[tenant,attempt])).rows[0].d[0].metrics.operating,snapshot);
});

test("field-only managers can change assigned unit names but cannot alter registered identity, authority or adjacent units",async()=>{
 await rehearseStaffPlacement();
 await db.query((await readFile("supabase/migrations/202612040085_restricted_organization_fields.sql","utf8")).trim().slice(6,-7));
 await grant(tenant,reviewer,"M03","unit.rename");await grant(tenant,clientA,"M03","unit.rename");await grant(secondTenant,clientB,"M03","unit.rename");
 const [branch,dept,other,otherDept]=Array.from({length:4},()=>randomUUID());
 await db.query("insert into global_private.organization_units(id,org_id,kind,parent_id,name) values($1,$5,'branch',null,'QA East'),($2,$5,'department',$1,'QA East desk'),($3,$5,'branch',null,'QA West'),($4,$5,'department',$3,'QA West desk')",[branch,dept,other,otherDept,tenant]);
 await db.query("update public.memberships set unit_id=case when person_id=$1 then $3::uuid else $4::uuid end where org_id=$5 and person_id in($1,$2)",[reviewer,clientA,branch,dept,tenant]);
 const desk="select public.global_unit_name_desk($1) d",rename="select public.global_unit_name_change($1,$2,$3,$4)";
 await as(clientA,"aal2");assert.deepEqual((await db.query(desk,[tenant])).rows[0].d.map(x=>x.id),[dept]);await denied(rename,[tenant,branch,1,"QA beyond department"]);
 await as(reviewer);await denied(rename,[tenant,dept,1,"QA MFA"]);await as(reviewer,"aal2");await db.query(rename,[tenant,dept,1,"QA East counter"]);
 await denied(rename,[tenant,dept,1,"QA stale"],"40001");await denied(rename,[tenant,otherDept,1,"QA wrong branch"]);
 await denied("select public.global_structure_change($1,$2,'archive',null,null,1)",[tenant,branch]);
 await denied("update public.organizations set code='testing',active=false,display_name='other' where id=$1",[tenant]);
 await denied("update public.organization_registrations set legal_name='other',licence='wrong',country='US',status='declined' where org_id=$1",[tenant]);
 await denied("update public.memberships set active=false where org_id=$1",[tenant]);await denied("update public.permission_grants set expires_at=null where org_id=$1",[tenant]);
 await as(clientB,"aal2");await denied(desk,[tenant]);await db.query("reset role");await db.query("update public.memberships set unit_id=$1 where org_id=$2 and person_id=$3",[other,tenant,reviewer]);
 await as(reviewer,"aal2");await denied(rename,[tenant,dept,2,"QA after transfer"]);assert.deepEqual(new Set((await db.query(desk,[tenant])).rows[0].d.map(x=>x.id)),new Set([other,otherDept]));
});

test("organization roles apply only the issuer's bounded capabilities and revoke only their original grants",async()=>{
 await rehearseStaffPlacement();
 for(const f of ["023_assistant_availability","026_delegated_scopes","086_bounded_organization_roles"])await db.query((await readFile("supabase/migrations/202612040"+f+".sql","utf8")).trim().slice(6,-7));
 await grant(tenant,reviewer,"M04","staff.delegate");await grant(tenant,reviewer,"M09","crm.assigned");await grant(tenant,reviewer,"M27","assistant.use");
 await grant(tenant,clientA,"M04","membership.only");await grant(secondTenant,clientB,"M04","staff.delegate");
 const rid=randomUUID(),expiry=new Date(Date.now()+86400000),issue="select public.global_role_assign($1,$2,$3,$4,$5,$6,'QA authorization')",
 revoke="select public.global_role_revoke($1,$2,'QA end assignment')",read="select public.global_role_receipts($1) d";
 const args=[tenant,clientA,rid,"Manager",["crm.assigned","assistant.use"],expiry];
 await as(reviewer);await denied(issue,args);await as(reviewer,"aal2");await denied(issue,[tenant,md,randomUUID(),"Manager",[],expiry]);
 await denied(issue,[tenant,clientA,randomUUID(),"platform_founder",[],expiry],"23514");
 await denied(issue,[tenant,clientA,randomUUID(),"Staff",["assistant.use","finance.approve"],expiry]);
 await db.query(issue,args);await db.query(issue,args);
 await as(clientA);assert.equal((await db.query("select public.global_assistant_access($1) v",[tenant])).rows[0].v,true);
 assert.deepEqual((await db.query(read,[tenant])).rows[0].d[0].effective,["assistant.use","crm.assigned"]);
 await as(clientB,"aal2");await denied(revoke,[tenant,rid]);assert.deepEqual((await db.query(read,[tenant])).rows[0].d,[]);
 await as(reviewer,"aal2");await db.query("select public.global_revoke_scope($1,$2,'crm.assigned')",[tenant,clientA]);
 await db.query("select public.global_delegate_scope($1,$2,'crm.assigned',$3)",[tenant,clientA,expiry]);await db.query(revoke,[tenant,rid]);await db.query(revoke,[tenant,rid]);
 await as(clientA);const receipt=(await db.query(read,[tenant])).rows[0].d[0];assert.equal(receipt.state,"revoked");assert.deepEqual(receipt.effective,[]);
 assert.equal((await db.query("select public.global_assistant_access($1) v",[tenant])).rows[0].v,false);
 assert.equal((await db.query("select global_private.allowed($1,'M09','crm.assigned') v",[tenant])).rows[0].v,true);
});

test("anonymous privileged application routines have only the four reviewed signatures", async () => {
  // This isolated fixture applies incremental migrations inside the test transaction.
  for (const migration of ["034_subscription_packages", "038_waiting_crm_leads", "064_whatsapp_inbox", "065_consent_followups", "081_verified_brand_domains"]) {
    const sql = await readFile(`supabase/migrations/202612040${migration}.sql`, "utf8");
    await db.query(sql.trim().slice(6, -7));
  }
  const result = await db.query(`
    select p.oid::regprocedure::text as signature,
           p.proconfig @> array['search_path=""'] as fixed_path
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and starts_with(p.proname, 'global_')
      and p.prosecdef and has_function_privilege('anon', p.oid, 'EXECUTE')
    order by signature
  `);
  assert.deepEqual(result.rows, [
    "global_brand_lookup(text)",
    "global_subscription_catalog()",
    "global_whatsapp_inbound(text,text,text,jsonb)",
    "global_whatsapp_statuses(text,text,text,jsonb)",
  ].map(signature => ({ signature, fixed_path: true })));
});

test("staff work alerts count only own actionable records under current tenant grants", async () => {
  const existing = (await db.query("select to_regclass('global_private.employee_work') is not null as present")).rows[0].present;
  if (!existing) {
    const work = await readFile("supabase/migrations/202612040069_employee_work_reviews.sql", "utf8");
    await db.query(work.trim().slice(6, -7));
  }
  const alerts = await readFile("supabase/migrations/202612040088_staff_work_alerts.sql", "utf8");
  await db.query(alerts.trim().slice(6, -7));
  await db.query("insert into public.memberships(org_id,person_id,active) values($1,$2,true),($1,$3,true),($4,$2,true)",
    [tenant, clientA, clientB, secondTenant]);
  await db.query("insert into public.entitlements values($1,'M09',now(),null),($1,'M21',now(),null),($2,'M09',now(),null)", [tenant, secondTenant]);
  await db.query("insert into public.permission_grants values($1,$2,'crm.assigned',null),($1,$2,'work.submit',null),($1,$3,'crm.intake',null)",
    [tenant, clientA, reviewer]);
  await db.query("insert into public.crm_leads(org_id,inquiry_ref,subject,assignee,created_by,status) values " +
    "($1,'qa-own-new','Own new enquiry',$2,$4,'new'),($1,'qa-own-contacted','Own contacted enquiry',$2,$4,'contacted')," +
    "($1,'qa-peer-new','Peer new enquiry',$3,$4,'new'),($5,'qa-other-org','Other tenant enquiry',$2,$4,'new')",
    [tenant, clientA, clientB, reviewer, secondTenant]);
  const [actionable, returned, waiting, future, peer] = Array.from({ length: 5 }, () => randomUUID());
  await db.query("insert into global_private.employee_work(id,org_id,employee,assigner,kind,title,starts,due,source) values " +
    "($1,$6,$7,$9,'task','Own open task',current_date-2,current_date+2,'QA work')," +
    "($2,$6,$7,$9,'task','Own returned task',current_date-2,current_date+2,'QA work')," +
    "($3,$6,$7,$9,'task','Own in-review task',current_date-2,current_date+2,'QA work')," +
    "($4,$6,$7,$9,'task','Own future task',current_date+2,current_date+3,'QA work')," +
    "($5,$6,$8,$9,'task','Peer open task',current_date-2,current_date+2,'QA work')",
    [actionable, returned, waiting, future, peer, tenant, clientA, clientB, reviewer]);
  await db.query("insert into global_private.employee_work_results(id,work_id,revision,proof,decision) values " +
    "(gen_random_uuid(),$1,1,'QA returned proof','returned'),(gen_random_uuid(),$2,1,'QA awaiting review',null)",
    [returned, waiting]);

  const query = "select public.global_my_work_alerts($1) as alerts";
  await as(clientA);
  assert.deepEqual((await db.query(query, [tenant])).rows[0].alerts, { newLeads: 1, openWork: 2 });
  await denied(query, [secondTenant]);
  await as(reviewer);
  await denied(query, [tenant]);
  await as(clientA);
  await db.query("select public.global_crm_progress($1,id,'new','contacted') from public.global_crm_queue($1) q " +
    "cross join lateral jsonb_to_recordset(q->'leads') as l(id uuid,reference text) where reference='qa-own-new'", [tenant]);
  await db.query("select public.global_work_submit($1,$2,$3,null,'QA new completion proof')", [tenant, actionable, randomUUID()]);
  assert.deepEqual((await db.query(query, [tenant])).rows[0].alerts, { newLeads: 0, openWork: 1 });

  await db.query("reset role");
  await db.query("delete from public.permission_grants where org_id=$1 and person_id=$2 and permission='crm.assigned'", [tenant, clientA]);
  await as(clientA);
  assert.deepEqual((await db.query(query, [tenant])).rows[0].alerts, { newLeads: null, openWork: 1 });
});


test("executive provisioning retains Auth identity, isolates organizations and requires independent MFA approval", async () => {
  await rehearseStaffPlacement();
  const sql = await readFile("supabase/migrations/202612040090_executive_provisioning.sql", "utf8");
  await db.query(sql.trim().slice(6,-7));
  const desk = "select public.global_provision_desk($1) as value";
  const define = "select public.global_provision_define($1,$2,$3,$4) as id";
  const createUnit = "select public.global_structure_change($1,$2,$3,$4,$5,0)";
  const invite = "select public.global_provision_invite($1,$2,$3,$4) as id";
  const grantAccess = "select public.global_provision_grant($1,$2,$3,$4,$5,$6,'QA permission authority')";
  const review = "select public.global_provision_review($1,$2,'approved')";
  const access = "select public.global_workspace_access($1) as value";
  const myAccess = "select public.global_my_provisioned_access($1) as value";
  const [branch, department, proposal, individual, crossScope] = Array.from({ length: 5 }, () => randomUUID());
  const expiry = (await db.query("select now()+interval '5 days' as stamp")).rows[0].stamp;

  await db.query("insert into public.memberships(org_id,person_id,active) values($1,$2,true),($3,$4,true)", [secondTenant,clientA,tenant,dmd]);
  await as(md);
  await denied(desk,[tenant]);
  await as(reviewer,"aal2");
  await denied(desk,[tenant]);
  await as(md,"aal2");
  await denied(createUnit,[tenant,branch,"branch","Existing workflow QA",null]);
  await denied(define,[tenant,"QA coordinator",null,null]);
  for (const module of ["M03","M04","M09","M21"]) {
    await as(md,"aal2");
    const setup = (await db.query("select public.global_propose($1,$2,now()+interval '10 days') as id",[tenant,module])).rows[0].id;
    await denied("select public.global_approve($1)",[setup]);
    await as(dmd,"aal2");
    await db.query("select public.global_approve($1)",[setup]);
  }

  await as(md,"aal2");
  await db.query(createUnit,[tenant,branch,"branch","QA north branch",null]);
  await db.query(createUnit,[tenant,department,"department","QA intake department",branch]);
  await denied(createUnit,[secondTenant,randomUUID(),"department","Foreign parent",branch]);
  const designation = (await db.query(define,[tenant,"QA intake coordinator",null,null])).rows[0].id;
  const template = (await db.query(define,[tenant,"QA intake team","Officer",["crm.assigned","work.submit"]])).rows[0].id;
  await denied(define,[tenant,"Protected role","Platform Founder",["crm.assigned"]],"23514");
  await denied(invite,[tenant,"second@example.invalid",designation,department]);
  await denied(invite,[secondTenant,"recipient@example.invalid",designation,department]);
  const pending = (await db.query(invite,[tenant,"recipient@example.invalid",designation,department])).rows[0].id;
  assert.equal((await db.query(invite,[tenant,"recipient@example.invalid",designation,department])).rows[0].id,pending);
  await as(clientB);
  await denied("select public.global_staff_accept($1)",[pending]);
  await as(clientA);
  await db.query("select public.global_staff_accept($1)",[pending]);
  const workspaces = (await db.query("select public.global_workspaces() as value")).rows[0].value.organizations;
  assert.deepEqual(new Set(workspaces.map(o=>o.id)),new Set([tenant,secondTenant]));
  assert.equal((await db.query(access,[tenant])).rows[0].value.unitName,"QA north branch / QA intake department");
  assert.equal((await db.query(access,[tenant])).rows[0].value.crm,false);
  await denied(desk,[tenant]);
  await denied("select * from global_private.staff_provisioned_grants");

  await as(md,"aal2");
  await denied(grantAccess,[tenant,dmd,crossScope,template,null,expiry]);
  await denied(grantAccess,[secondTenant,clientA,crossScope,template,null,expiry]);
  await denied(grantAccess,[tenant,clientA,crossScope,null,"stage.record",expiry]);
  await db.query(grantAccess,[tenant,clientA,proposal,template,null,expiry]);
  await db.query(grantAccess,[tenant,clientA,proposal,template,null,expiry]);
  await denied(review,[tenant,proposal]);
  assert.equal((await db.query(desk,[tenant])).rows[0].value.proposals[0].canReview,false);
  await as(dmd);
  await denied(review,[tenant,proposal]);
  await as(dmd,"aal2");
  assert.equal((await db.query(desk,[tenant])).rows[0].value.proposals[0].canReview,true);
  await db.query(review,[tenant,proposal]);
  await db.query(review,[tenant,proposal]);
  const before = (await db.query(desk,[tenant])).rows[0].value.people.find(p=>p.id===clientA);
  assert.equal(before.designation,"QA intake coordinator");
  assert.equal(before.unit,department);
  assert.deepEqual(before.grants.map(g=>g.capability),["crm.assigned","work.submit"]);

  await as(clientA);
  assert.equal((await db.query(access,[tenant])).rows[0].value.crm,true);
  assert.equal((await db.query(access,[secondTenant])).rows[0].value.crm,false);
  await db.query("select public.global_crm_queue($1)",[tenant]);
  assert.deepEqual((await db.query(myAccess,[tenant])).rows[0].value.roles[0].scope,["crm.assigned","work.submit"]);
  assert.deepEqual((await db.query(myAccess,[secondTenant])).rows[0].value.roles,[]);
  await denied("select public.global_crm_queue($1)",[secondTenant]);
  await as(md,"aal2");
  const crmGrant=before.grants.find(g=>g.capability==="crm.assigned").managed;
  await denied("select public.global_provision_revoke($1,$2,'QA revocation')",[secondTenant,crmGrant]);
  await db.query("select public.global_provision_revoke($1,$2,'QA revocation')",[tenant,crmGrant]);
  await db.query(grantAccess,[tenant,clientA,individual,null,"attendance.record",expiry]);
  await as(dmd,"aal2");
  await db.query(review,[tenant,individual]);
  const after=(await db.query(desk,[tenant])).rows[0].value.people.find(p=>p.id===clientA);
  assert.deepEqual(after.grants.map(g=>g.capability),["attendance.record","work.submit"]);
  await as(clientA);
  await denied("select public.global_crm_queue($1)",[tenant]);
  assert.equal((await db.query(access,[tenant])).rows[0].value.crm,false);
  assert.deepEqual((await db.query(myAccess,[tenant])).rows[0].value.roles[0].scope,["work.submit"]);

  await as(md,"aal2");
  await db.query("select public.global_provision_archive($1,$2,'template','QA replace retired template')",[tenant,template]);
  await db.query("select public.global_provision_archive($1,$2,'designation','QA retire catalog title')",[tenant,designation]);
  await denied(grantAccess,[tenant,clientA,randomUUID(),template,null,expiry]);
  await denied(invite,[tenant,"other@example.invalid",designation,null]);
  await as(clientA);
  assert.equal((await db.query(myAccess,[tenant])).rows[0].value.designation,"QA intake coordinator");
  assert.deepEqual((await db.query(myAccess,[tenant])).rows[0].value.roles[0].scope,["work.submit"]);

  // Advance only the transaction's synthetic expiry values to simulate the clock crossing the grant boundary.
  await db.query("reset role");
  await db.query("update public.permission_grants set expires_at=now()-interval '1 day' where org_id=$1 and person_id=$2 and permission='attendance.record'",[tenant,clientA]);
  await as(clientA);
  assert.equal((await db.query("select global_private.allowed($1,'M21','attendance.record') as enabled",[tenant])).rows[0].enabled,false);
  await denied("update public.executive_assignments set active=false where person_id=$1",[dmd]);
});


test("organization audit is read-only, MFA-scoped, filtered and paginated", async () => {
  await rehearseStaffPlacement();
  for (const file of ["202612040090_executive_provisioning.sql","202612040091_organization_audit_history.sql"]) {
    const sql = await readFile("supabase/migrations/" + file,"utf8");
    await db.query(sql.trim().slice(6,-7));
  }
  await grant(tenant,reviewer,"M28","audit.view");
  const item=randomUUID();
  await db.query("insert into public.activity_log(actor,org_id,event,resource) select $1,$2,'qa.audit_view',$3 from generate_series(1,52)",
    [reviewer,tenant,item]);
  await db.query("insert into public.activity_log(actor,org_id,event,resource) values($1,$2,'qa.audit_view',$3),($1,$4,'qa.other_event',$3)",
    [reviewer,secondTenant,item,tenant]);
  const logs="select public.global_organization_audit($1,current_date-1,current_date+1,$2,$3,$4) as value";
  await as(reviewer);
  await denied(logs,[tenant,"qa.audit_view",item,null]);
  await as(reviewer,"aal2");
  await denied(logs,[secondTenant,"qa.audit_view",item,null]);
  await denied("select * from public.activity_log");
  await denied("update public.activity_log set event='qa.modified' where org_id=$1",[tenant]);
  const first=(await db.query(logs,[tenant,"qa.audit_view",item,null])).rows[0].value;
  assert.equal(first.rows.length,50);
  assert.ok(first.next);
  assert.ok(first.rows.every(e=>e.event==="qa.audit_view" && e.resource===item));
  const second=(await db.query(logs,[tenant,"qa.audit_view",item,first.next])).rows[0].value;
  assert.equal(second.rows.length,2);
  assert.equal(second.next,null);
  assert.equal(new Set([...first.rows,...second.rows].map(e=>e.id)).size,52);
  assert.deepEqual((await db.query(logs,[tenant,"qa.audit_view",randomUUID(),null])).rows[0].value,{rows:[],next:null});
  await denied("select public.global_organization_audit($1,current_date-93,current_date,null,null,null)",[tenant],"22023");
  await as(md,"aal2");
  assert.equal((await db.query(logs,[tenant,"qa.other_event",item,null])).rows[0].value.rows.length,1);
  await denied(logs,[secondTenant,null,null,null]);
  await as(clientA,"aal2");
  await denied(logs,[tenant,null,null,null]);
});


test("tour packages publish after independent review and bookings bind the quote to the customer's order", async () => {
  const sql=await readFile("supabase/migrations/202612040092_tour_packages.sql","utf8");
  await db.query(sql.trim().slice(6,-7));
  await grant(tenant,reviewer,"M23","order.fulfil");
  await grant(tenant,md,"M23","order.fulfil");
  const [offer, otherOffer, packageId] = Array.from({ length: 3 }, () => randomUUID());
  await db.query("insert into public.service_offers(id,org_id,category,title,agreement_ref,approved,valid_until) " +
    "values($1,$3,'travel','QA approved offer','QA contract',true,now()+interval '30 days')," +
    "($2,$3,'travel','QA other offer','QA different contract',true,now()+interval '30 days')", [offer,otherOffer,tenant]);
  const proposal="select public.global_tour_propose($1,$2,$3,'QA tour',current_date+5,current_date+6,$4)";
  const review="select public.global_tour_review($1,$2,'approved','QA independent review')";
  const catalog="select public.global_tour_catalog() as value";
  const orderDetails="select public.global_tour_order($1,$2) as value";
  const book="select public.global_tour_book($1,$2,$3,'BDT','QA customer consent')";
  const itinerary=["Arrival and city transfer","Guided visit and hotel departure"];

  await as(reviewer);
  await denied(proposal,[secondTenant,offer,packageId,itinerary]);
  await denied(proposal,[tenant,offer,packageId,["One day only"]],"23514");
  await db.query(proposal,[tenant,offer,packageId,itinerary]);
  await db.query(proposal,[tenant,offer,packageId,itinerary]);
  await as(reviewer,"aal2");
  await denied(review,[tenant,packageId]);
  assert.deepEqual((await db.query(catalog)).rows[0].value,[]);
  await as(md);
  await denied(review,[tenant,packageId]);
  await as(md,"aal2");
  await db.query(review,[tenant,packageId]);
  await db.query(review,[tenant,packageId]);

  await db.query("reset role");
  await db.query("set local role anon");
  const publicItem=(await db.query(catalog)).rows[0].value[0];
  assert.deepEqual(publicItem.itinerary,itinerary);
  assert.equal("maker" in publicItem,false);
  await denied("select * from global_private.tour_packages");

  const create = async (person,serviceOffer) => {
    await as(person);
    const request=(await db.query("select public.global_request($1,'travel','Synthetic QA tour','Two day synthetic tour request') as id",[randomUUID()])).rows[0].id;
    return (await db.query("select public.global_order_open($1,$2) as id",[request,serviceOffer])).rows[0].id;
  };
  const order=await create(clientA,offer);
  const otherOrder=await create(clientB,otherOffer);
  await as(reviewer);
  const quote="select public.global_tour_quote($1,$2,$3,'QA quoted itinerary and terms',250,'BDT',now()+interval '2 days')";
  await denied(quote,[tenant,otherOrder,packageId]);
  await db.query(quote,[tenant,order,packageId]);
  await db.query("select public.global_order_quote($1,$2,'QA quoted itinerary and terms',250,'BDT',now()+interval '2 days')",[tenant,otherOrder]);
  await denied(orderDetails,[secondTenant,order]);
  await denied(book,[order,packageId,250]);
  await as(clientB);
  await denied(orderDetails,[null,order]);
  await denied(book,[order,packageId,250]);
  await denied(book,[otherOrder,packageId,250],"23514");
  await as(clientA);
  await denied(book,[order,packageId,200],"23514");
  await denied("select public.global_order_step($1,'accepted',null)",[order],"23514");
  assert.deepEqual((await db.query("select public.global_tour_order_locks(null) as ids")).rows[0].ids,[order]);
  await db.query(book,[order,packageId,250]);
  await db.query(book,[order,packageId,250]);
  const booked=(await db.query(orderDetails,[null,order])).rows[0].value;
  assert.equal(booked.booked,packageId);
  assert.equal(booked.status,"accepted");
  assert.equal(booked.canBook,false);
  assert.equal(booked.total,"250.00");
});


test("executive action grants isolate shared capability names by module and preserve legacy assignments", async () => {
  await rehearseStaffPlacement();
  for (const file of [
    "202612040049_digital_delivery_milestones.sql","202612040050_digital_order_changes.sql",
    "202612040090_executive_provisioning.sql","202612040093_module_scoped_action_grants.sql",
  ]) {
    const sql=await readFile("supabase/migrations/" + file,"utf8");
    await db.query(sql.trim().slice(6,-7));
  }
  await db.query("insert into public.memberships(org_id,person_id,active) values($1,$2,true)",[tenant,clientA]);
  await db.query("insert into public.entitlements(org_id,module,starts_at) select $1,m,now() from unnest($2::text[]) m",
    [tenant,["M04","M13","M15","M23","M25"]]);
  await db.query("insert into public.permission_grants values ($1,$2,'stage.record',null)",[tenant,reviewer]);
  await as(md,"aal2");
  const propose="select public.global_provision_grant($1,$2,$3,null,$4,now()+interval '5 days','QA exact module grant')";
  const review="select public.global_provision_review($1,$2,'approved')";
  const precise = ["M13:stage.record","M23:order.fulfil"].map(scope=>[scope,randomUUID()]);
  await denied(propose,[tenant,clientA,randomUUID(),"stage.record"]);
  for (const [scope, id] of precise) await db.query(propose,[tenant,clientA,id,scope]);
  await as(dmd,"aal2");
  for (const [,id] of precise) await db.query(review,[tenant,id]);
  await as(clientA);
  const allowed = "select global_private.allowed($1,$2,$3) as pass";
  for (const [module,capability,expected] of [
    ["M13","stage.record",true],["M15","stage.record",false],["M23","order.fulfil",true],
    ["M25","order.fulfil",false],["M25","M23:order.fulfil",false],
  ]) assert.equal((await db.query(allowed,[tenant,module,capability])).rows[0].pass,expected);
  await as(reviewer);
  assert.equal((await db.query(allowed,[tenant,"M13","stage.record"])).rows[0].pass,true);
  assert.equal((await db.query(allowed,[tenant,"M15","stage.record"])).rows[0].pass,true);
  await db.query("reset role");
  const eligible = "select person from global_private.stage_officers($1,$2)";
  assert.deepEqual(new Set((await db.query(eligible,[tenant,"M13"])).rows.map(p=>p.person)),new Set([reviewer,clientA]));
  assert.deepEqual(new Set((await db.query(eligible,[tenant,"M15"])).rows.map(p=>p.person)),new Set([reviewer]));
  await as(clientA);
  await denied("select * from global_private.staff_provisioned_grants");

  const digitalGrant=randomUUID(), offer=randomUUID(), amendment=randomUUID();
  await as(md,"aal2");
  await db.query(propose,[tenant,clientA,digitalGrant,"M25:order.fulfil"]);
  await as(dmd,"aal2");
  await db.query(review,[tenant,digitalGrant]);
  await db.query("reset role");
  await db.query("insert into public.service_offers(id,org_id,category,title,agreement_ref,approved,valid_until) " +
    "values($1,$2,'digital','QA approved digital service','QA contract',true,now()+interval '30 days')",[offer,tenant]);
  await as(clientB);
  const request=(await db.query("select public.global_request($1,'digital','QA website request','Existing authorized digital fixture') as id",[randomUUID()])).rows[0].id;
  const order=(await db.query("select public.global_order_open($1,$2) as id",[request,offer])).rows[0].id;
  await as(clientA);
  await db.query("select public.global_order_quote($1,$2,'Initial QA digital terms',100,'USD',now()+interval '2 days')",[tenant,order]);
  await as(clientB);
  await db.query("select public.global_order_step($1,'accepted',null)",[order]);
  await as(clientA);
  await db.query("select public.global_order_change_propose($1,$2,$3,'Revised QA digital terms',120,'QA amended terms',current_date+1,null,null)",[tenant,order,amendment]);
  await as(clientB);
  await db.query("select public.global_order_change_decide(null,$1,$2,'accepted','QA client receipt')",[order,amendment]);
  assert.equal((await db.query("select public.global_orders(null) as orders")).rows[0].orders[0].amount,"120.00");
});


async function prepareExecutiveOperatingFixture() {
  const path = "supabase/migrations/";
  // The native fixture has no Supabase Storage API. Supply only the schema used by migration prerequisites.
  await db.query("create schema if not exists storage");
  await db.query("create table if not exists storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[])");
  await db.query("create table if not exists storage.objects(bucket_id text references storage.buckets(id),name text,metadata jsonb,primary key(bucket_id,name))");
  await db.query("alter table storage.objects enable row level security");
  const local = new Set((await db.query("select version from public.global_local_migrations")).rows.map(row => row.version));
  for (const file of (await readdir(path)).filter(name => /^20261204\d{4}_[a-z0-9_]+\.sql$/.test(name)).sort()) {
    const version = Number(file.slice(8, 12));
    if (local.has(file) || version === 87 || version > 94) continue;
    const sql = (await readFile(path + file, "utf8")).trim();
    assert.match(sql, /^begin;[\s\S]*commit;$/i);
    await db.query(sql.slice(6, -7));
  }
}

test("executive operating access rehearses the ordered dev batch and enforces office, tenant, AAL2, expiry and approval", async () => {
  await prepareExecutiveOperatingFixture();
  await db.query("insert into public.entitlements(org_id,module,starts_at,ends_at) " +
    "select org,cap,now(),now()+interval '7 days' from unnest($1::uuid[]) org cross join unnest($2::text[]) cap",
    [[tenant,secondTenant],["M03","M04","M08","M09","M20","M27","M28"]]);
  await db.query("insert into public.permission_grants values($1,$2,'crm.assigned',null)",[tenant,reviewer]);
  await db.query("insert into public.crm_staff_availability values($1,$2,true)",[tenant,reviewer]);
  const [intake, route, finance, placement, future, branch, assistant, report, peerReport] = Array.from({ length: 9 }, () => randomUUID());
  const request = "select public.global_executive_operating_request($1,$2,$3,now()+interval '5 days','QA governing minute')";
  const decide = "select public.global_executive_operating_decide($1,$2,'approved')";
  const release = "select public.global_executive_operating_release($1,$2)";
  const access = "select public.global_executive_operations($1) as value";
  const desk = "select public.global_executive_operating_desk($1) as value";
  const queue = "select public.global_crm_queue($1) as value";
  const home = "select public.global_workspaces() as value";

  await as(reviewer,"aal2");
  await denied(desk,[tenant]);
  await denied(request,[tenant,intake,"crm.intake"]);
  await denied("select * from global_private.executive_operating_requests");
  await as(md);
  await denied(desk,[tenant]);
  await denied(request,[tenant,intake,"crm.intake"]);
  await as(md,"aal2");
  assert.equal((await db.query(access,[tenant])).rows[0].value.crm,false);
  assert.equal((await db.query(access,[tenant])).rows[0].value.audit,true);
  assert.deepEqual((await db.query(home)).rows[0].value.organizations,[]);
  await denied(request,[tenant,intake,"staff.delegate"]);
  await denied(request,[tenant,intake,"order.fulfil"]);
  await denied("select public.global_executive_operating_request($1,$2,'crm.intake',now()+interval '9 days','Past entitlement')",[tenant,intake]);
  await denied("select public.global_provision_grant($1,$2,$3,null,'crm.intake',now()+interval '1 day','QA old workflow')",[tenant,dmd,intake]);
  const brief = "select public.global_executive_assistant_brief($1) as value";
  await denied(brief,[tenant]);
  for (const [id, capability] of [[intake,"crm.intake"],[route,"crm.route"],[finance,"finance.enter"],[placement,"staff.place"],[assistant,"assistant.use"]])
    await db.query(request,[tenant,id,capability]);
  await db.query(request,[tenant,intake,"crm.intake"]);
  await denied(request,[secondTenant,intake,"crm.intake"],"23505");
  await denied(queue,[tenant]);
  await denied(decide,[tenant,intake]);
  assert.equal((await db.query(access,[tenant])).rows[0].value.operatingReviews,0);

  await as(dmd);
  await denied(decide,[tenant,intake]);
  await as(dmd,"aal2");
  assert.equal((await db.query(access,[tenant])).rows[0].value.operatingReviews,5);
  assert.equal((await db.query(access,[secondTenant])).rows[0].value.operatingReviews,0);
  await denied(decide,[secondTenant,intake]);
  for (const id of [intake,route,finance,placement,assistant]) await db.query(decide,[tenant,id]);
  await db.query(decide,[tenant,intake]);
  await denied(release,[tenant,intake]);
  assert.equal((await db.query(access,[tenant])).rows[0].value.crm,false);

  await as(md,"aal2");
  const rights = (await db.query(access,[tenant])).rows[0].value;
  assert.equal(rights.crm,true);
  assert.equal(rights.placement,true);
  assert.equal(rights.finance,true);
  assert.equal(rights.payroll,false);
  assert.equal(rights.assistant,true);
  assert.equal((await db.query("select public.global_assistant_access($1) enabled",[tenant])).rows[0].enabled,false);
  assert.deepEqual((await db.query(home)).rows[0].value.organizations.map(o=>o.id),[tenant]);
  assert.equal((await db.query("select public.global_central_crm_access() enabled")).rows[0].enabled,true);
  await denied(queue,[secondTenant]);
  const routed = (await db.query("select public.global_central_crm('web','qa-executive','Executive QA enquiry',true) as lead")).rows[0].lead;
  assert.ok((await db.query(queue,[tenant])).rows[0].value.leads.some(lead=>lead.id===routed));
  const createReport = "select public.global_create_executive_report($1,(now() at time zone 'UTC')::date,(now() at time zone 'UTC')::date,$2)";
  await db.query(createReport,[tenant,report]);
  await db.query(createReport,[secondTenant,peerReport]);
  const savedBrief = (await db.query(brief,[tenant])).rows[0].value;
  assert.equal(savedBrief.id,report);
  assert.deepEqual(savedBrief.counts,{leads:1,successful:0,resolved:0,disputes:0});
  await denied(brief,[secondTenant]);
  await denied("select public.global_finance_confirm($1,$2,'reconcile')",[tenant,randomUUID()]);
  await denied("select public.global_place_employee($1,$2,null,0)",[tenant,dmd]);
  await db.query("select public.global_structure_change($1,$2,'branch','Executive QA branch',null,0)",[tenant,branch]);
  await db.query("select public.global_place_employee($1,$2,$3,0)",[tenant,reviewer,branch]);
  const assigned = (await db.query("select public.global_placement_desk($1) as roster",[tenant])).rows[0].roster;
  assert.equal(assigned.employees.find(row=>row.id===reviewer).unit,branch);

  await as(md);
  await denied(queue,[tenant]);
  assert.deepEqual((await db.query(home)).rows[0].value.organizations,[]);
  await as(md,"aal2");
  await db.query(release,[tenant,intake]);
  await db.query(release,[tenant,intake]);
  await denied(queue,[tenant]);
  assert.equal((await db.query("select public.global_central_crm_access() enabled")).rows[0].enabled,false);

  await db.query("reset role");
  await db.query("update global_private.executive_operating_requests set submitted_at=now()-interval '2 days',until_at=now()-interval '1 day' where id=$1",[finance]);
  await as(md,"aal2");
  assert.equal((await db.query(access,[tenant])).rows[0].value.finance,false);
  assert.equal((await db.query(access,[tenant])).rows[0].value.placement,true);
  await db.query("reset role");
  await db.query("update public.entitlements set starts_at=now()-interval '1 day',ends_at=now() where org_id=$1 and module='M04'",[tenant]);
  await as(md,"aal2");
  assert.equal((await db.query(access,[tenant])).rows[0].value.placement,false);
  assert.deepEqual((await db.query(home)).rows[0].value.organizations,[]);
  await denied(request,[tenant,future,"staff.place"]);
  await denied(brief,[tenant]);
  await denied("update public.executive_assignments set active=false where person_id=$1",[dmd]);
  await db.query("reset role");
  assert.equal((await db.query("select count(*)::int as total from public.memberships where person_id in ($1,$2)",[md,dmd])).rows[0].total,0);
});

test("executive authority parity protects both offices and preserves scoped operations", async () => {
  await prepareExecutiveOperatingFixture();
  const domains = Array.from({ length: 28 }, (_, index) => "M" + String(index + 1).padStart(2, "0"));
  await db.query("insert into public.entitlements select $1,module,now(),now()+interval '7 days' from unnest($2::text[]) as m(module)",
    [secondTenant, domains]);
  await db.query("insert into public.memberships(org_id,person_id,active) values($1,$2,true),($1,$3,true)", [secondTenant, md, dmd]);
  await db.query("insert into public.permission_grants values($1,$2,'crm.intake',null),($1,$3,'crm.intake',null),($1,$2,'staff.invite',null),($1,$3,'staff.invite',null)", [secondTenant, md, dmd]);
  const officePairs = [[md, dmd, "second@example.invalid"], [dmd, md, "first@example.invalid"]];
  const invite = "select public.global_staff_invite($1,$2,'Synthetic ordinary invite','membership.only') id";
  const earlierInvites = [];
  for (const [actor, , email] of officePairs) {
    await as(actor, "aal2");
    earlierInvites.push((await db.query(invite, [tenant, email])).rows[0].id);
  }
  await db.query("reset role");
  const candidate = (await readFile("supabase/migrations/202612040096_protected_executive_authority.sql", "utf8")).trim();
  await db.query(candidate.slice(6, -7));
  const options = "select public.global_executive_operating_desk($1) d";
  const rights = "select public.global_executive_operations($1) d";
  const allowed = "select global_private.allowed($1,$2,$3) enabled";
  const workspace = "select public.global_workspaces() d";
  const create = "select public.global_propose($1,$2,now()+interval '7 days') id";
  const approve = "select public.global_approve($1)";
  const request = "select public.global_executive_operating_request($1,$2,'finance.enter',now()+interval '3 days','Synthetic office approval')";
  const decide = "select public.global_executive_operating_decide($1,$2,'approved')";
  const officeRights = [];

  for (let index = 0; index < officePairs.length; index++) {
    const [actor, peer, email] = officePairs[index];
    await as(actor);
    assert.equal((await db.query(allowed, [secondTenant, "M09", "crm.intake"])).rows[0].enabled, false);
    await denied(rights, [secondTenant]);
    await denied(invite, [secondTenant, "recipient@example.invalid"]);
    await denied(create, [secondTenant, "M26"]);
    await as(actor, "aal2");
    assert.equal((await db.query(allowed, [secondTenant, "M09", "crm.intake"])).rows[0].enabled, true);
    assert.equal((await db.query(allowed, [tenant, "M09", "crm.intake"])).rows[0].enabled, false);
    const nav = (await db.query(workspace)).rows[0].d;
    const queue = (await db.query("select public.global_executive_queue() d")).rows[0].d;
    const provision = (await db.query("select public.global_provision_desk($1) d", [secondTenant])).rows[0].d;
    assert.deepEqual(provision.modules.map(module => module.code).sort(), domains);
    officeRights.push({
      nav, organizations: queue.organizations, modules: provision.modules,
      options: (await db.query(options, [secondTenant])).rows[0].d.options,
      controls: (await db.query(rights, [secondTenant])).rows[0].d,
    });
    await denied(invite, [secondTenant, email]);
    await denied("select public.global_staff_accept($1)", [earlierInvites[1-index]]);
    await denied("update public.executive_assignments set active=false where person_id=$1", [peer]);
    await denied("select public.global_place_employee($1,$2,null,0)", [secondTenant, peer]);
    await denied("select public.global_provision_grant($1,$2,$3,null,'finance.enter',now()+interval '1 day','Synthetic governance')",
      [secondTenant, peer, randomUUID()]);
    await denied("select global_private.provision_executives($1,$2)", ["first@example.invalid", "second@example.invalid"]);
  }
  assert.deepEqual(officeRights[0], officeRights[1]);

  for (const [actor, peer] of officePairs) {
    await as(actor, "aal2");
    const { id } = (await db.query(create, [secondTenant, "M26"])).rows[0];
    await denied(approve, [id]);
    const grant = randomUUID();
    await db.query(request, [secondTenant, grant]);
    await denied(decide, [secondTenant, grant]);
    await as(peer);
    await denied(approve, [id]);
    await denied(decide, [secondTenant, grant]);
    await as(peer, "aal2");
    await db.query(approve, [id]);
    await denied(approve, [id]);
    await db.query(decide, [secondTenant, grant]);
    await denied("select public.global_executive_operating_release($1,$2)", [secondTenant, grant]);
    await as(actor, "aal2");
    assert.equal((await db.query(allowed, [secondTenant, "M20", "finance.enter"])).rows[0].enabled, true);
    assert.equal((await db.query(allowed, [tenant, "M20", "finance.enter"])).rows[0].enabled, false);
  }

  await as(md, "aal2");
  const ordinaryInvite = (await db.query(invite, [secondTenant, "recipient@example.invalid"])).rows[0].id;
  await as(clientA);
  await db.query("select public.global_staff_accept($1)", [ordinaryInvite]);
  await db.query("reset role");
  for (const [actor] of officePairs) {
    await denied("update public.memberships set active=false where org_id=$1 and person_id=$2", [secondTenant, actor]);
    await denied("delete from public.permission_grants where org_id=$1 and person_id=$2", [secondTenant, actor]);
    await denied("delete from public.executive_assignments where person_id=$1", [actor]);
  }
  assert.equal((await db.query("select count(*)::int n from public.governance_changes where org_id=$1 and executed_at is not null", [secondTenant])).rows[0].n, 2);
  assert.equal((await db.query("select count(*)::int n from public.executive_assignments where person_id=any($1::uuid[]) and active", [[md, dmd]])).rows[0].n, 2);
});
