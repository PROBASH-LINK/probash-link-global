# Permission and scope matrix

Proposed authorization contract for the approved modules. Unit and integration results belong in WORK-CHECKPOINT.md. The assignments below describe eligible authorities. Real executive authority, signed partner agreements, employee activation, plan exceptions and case grants each require independent approval.

| Principal | Eligible operations | Required scope and evidence |
| --- | --- | --- |
| Anonymous visitor | Read approved public pages and published opportunity fields, submit public intake or a tracking challenge | Public allowlist, abuse controls, schema validation and uniform tracking response |
| Verified client | Read personally bound application, status history, approved financial and receiving information, submit authorized evidence or complaint | Active verified client binding to each resource. Exclude internal notes, unapproved results and other subjects' documents |
| Employee / staff | Self-service, assigned tasks, authorized evidence and confidential complaints | Active employee-account binding, membership, entitlement and scoped permission. Self-service rules apply to support personnel |
| Officer / manager | Work explicitly granted stages, queues, teams or branches | Active membership, exact permission, branch/department/assignment bounds and evidence requirements |
| Organization administrator | Delegated membership, invitation, assignment and organization management | Own organization and delegation ceiling. Actor cannot issue higher authority, extend beyond grant expiry or change protected roles alone |
| Processing officer / external agency | Accept or handle assigned files, stage evidence and custody receipts | Active agreement, named processing office, exact case assignment, responsible officer and field allowlist |
| Partner / representative | Fulfil contracted services, confirm assigned receipt or airport handover | Active verified membership and case/order-bound agreement. Do not infer portfolio-wide privileges from being a counterparty |
| Founder / DMD | Approved central operations, scoped reporting, authorized organization and staff management | Independent verified assignment and current governance terms. Determine platform and organization scope per action. Require MFA for privileged work |
| Authorized dual-approval signers | Vote and execute protected changes | Distinct qualified executive identities, eligible independent review, immutable payload and expiry. Revalidate approval, membership and assurance at execution |
| Financial maker, checker and reconciler | Enter obligation, approve posting or perform reconciliation respectively | Separate actors where duties conflict, exact tenant and policy version, approved currency, append-only posting, MFA at required step |
| Independent investigator | Secret evidence, investigation, appeal and closure | Authorized assignment, purpose and sensitivity clearance. Check conflict of interest against complaint subjects and original decision on appeal |
| Automation / AI | Act on a bounded task through the same domain service available to its actor | Purpose-bound actor, current grant, configured provider, budget, consent and explicit approval for sensitive effects. Recheck on retry |
| Restore operator | Restore an approved backup to the authorized target and log validation | Independent scope, verified backup and separate production authorization. Any production-destructive proposal follows protected governance |

## Decision and enforcement

1. Validate the authenticated identity against the identity service and server-verified subject. Fetch authoritative membership, platform assignment, expiry and revocation from database records. Ignore user-editable metadata and untrusted organization headers.
2. Resolve the requested action, effective entitlement, permission and resource. Check owner organization, branch, department or explicit third-party case grant. A request body or URL may select a resource but cannot prove rights to it.
3. Check field sensitivity, action preconditions, verified multi-factor assurance, delegation ceiling, conflicting duties, protected approval payload, expiry and exceptional essential-service access. Missing policy is a denial. Preserve complaint and authorized statutory/export access according to approved policy.
4. Route guarded writes through private server-side services and transaction-scoped database operations. Use caller-scoped credentials for ordinary access. Restrict function execution grants; keep elevated functions narrowly scoped, use a pinned search path and recheck identity, scope and authorization inside each privileged function. Set row-level security and least-privilege grants on exposed tables and views.
5. Scope storage objects through database evidence bindings. Both table visibility and private storage authorization must succeed. Authorize each upload, download and evidence-version attachment. Bound signed link expiry by current authority and document sensitivity.
6. Lock the protected resource where concurrent requests conflict. Record transitions and audit facts in the same transaction as the change. Recheck access when opening sensitive views, accepting approvals, sending asynchronous effects or reusing cached results.

## High-risk actions

| Action | Positive condition | Denial or hold |
| --- | --- | --- |
| Executive removal, demotion, authority reduction, agreement cancellation, ownership transfer or protected policy change | Frozen canonical payload, distinct qualified signers with step-up, bounded validity, transactional execution and retained history | Same signer identity, altered target/payload, policy downgrade, expired grant or proposal, missing required signer |
| Major financial commitment, infrastructure transfer or destructive production action | Governance agreement specifies threshold and signers; both approvals and separate real-world release/production authority documented | Missing threshold, unexpected charges, production target mismatch or unsettled dispute |
| Executive proposal involving an interested party | Signed governance policy explicitly defines eligibility, abstention and dispute process. Independent verification separates proposing, approval and execution duties | Conflicted or self-approving identities cannot authorize their own change. Unresolvable deadlock enters documented lawful independent review |
| Emergency recovery | Verified authority and independent lawful recovery procedure with time-bounded custody and immutable event history | Hidden credential, permanent personal override or unilateral protected action |
| Delegate or invite | Check issuer authority, maximum expiry, allowed roles, organization and resource boundaries, verified recipient identity and single-use invitation | Scope expansion, duplicate conflicting binding or expired invite |
| View confidential allegation, health or payroll field | Explicit field permission and authorized case/employee context | General dashboards, unscoped membership, job designation alone or a complaint subject acting as sole closer |
| Expired subscription | Essential complaint/statutory access or authorized export path expresses a documented exception | Ordinary operations requiring expired entitlement |
| Reconcile or reverse | Independent authorized actor, original immutable reference, decimal currency, reason and approved policy | Silent modification/deletion of posted entries or maker approving their own transaction |

## Protected office recovery evidence (M02-04)

Record the incident reference, affected office and immutable Auth UUID, the requested scope and expiry, and the reference to the signed corporate or legal instrument in the restricted governance record. Keep credential material out of that record. The instrument must identify who may verify authority, how a conflict is settled, and which distinct approvals are required when an officeholder is unavailable.

Compare the documented authority with the existing office assignment before any change. Preserve the original assignment and approval history. The ordinary entitlement approval screen grants module access and cannot authorize an office transfer. Until the independent authority and custody terms are established, keep the case on hold. For a recovery rehearsal, record independent decisions, effective scope, expiry, end of custody and the audit references under an approved synthetic case. No office transfer is approved by this entry.

## Release review of affected privileged reads and assignments

The five entries below record technical findings against the checked-in definitions used by this release. Each decision applies to the named path. The hosted advisor inventory and the outstanding per-routine compliance review remain tracked under M28-03.

| Routine | Required control and source | Disposition |
| --- | --- | --- |
| global_executive_reports | 037 requires the verified AAL2 executive helper, an active organization and the selected snapshot in that organization. Rows are filtered by organization and selected ID. The page, dashboard and CSV additionally match the returned snapshot ID. | Retain signed-in execution with the database checks. Wrong-snapshot export and denied scope have local regression coverage. |
| global_document_versions | 054 requires a verified caller and an application with applicant_id equal to auth.uid() before returning its document history. The verification route constructs the private key from the authenticated UUID and checks a recorded filename before downloading it. | Retain owner-only access. Real cross-tenant Storage evidence is pending M12-04. |
| global_order_invoice_desk | 060 restricts the null-organization customer branch to the requester and completed, invoiced orders. Finance and fulfilment have distinct target checks. The verification screen uses only the customer branch and matches returned invoices to customer order IDs. | Retain separate scopes. Existing verification tests exclude unrelated order references. |
| global_role_assign | 086 requires delegation authority and AAL2, prohibits assignment to self or active protected executives, and checks active target membership and time bounds. It delegates individual permissions using the scoped grant routine and logs the actor, tenant and assignment. | Retain scoped execution. Hosted separate-tenant grant acceptance remains M04-05. |
| global_role_revoke | 086 requires delegation authority and AAL2, selects the target by issuer and organization, protects active executive offices, locks the affected rows and revokes only linked issuer scopes with an audit entry. | Retain issuer-limited revocation. Hosted separate-session evidence remains M04-05. |

### Commercial permissions reviewed for the V3.5 release branch

| Routine | Controls checked in the effective source | Disposition and regression |
| --- | --- | --- |
| global_subscription_discount | Migration 057 locks a non-trial request for an active organization. Its executive proposer must differ from the requester. The published offer determines the gross price and currency. Conflicting retries fail. | Retain executive proposal rights. Covered by the native contract discount scenario. |
| global_subscription_discount_decide | Migration 057 locks the request and discount. A separate executive reviews. Only the verified original requester with current organization permission can accept the approved terms within the effective period. Each decision has evidence and an audit event. | Retain the separate review and consent operations. Covered by the native contract discount scenario. |
| global_order_invoice | Migration 060 locks a completed order for the tenant. The caller needs fulfillment permission for its offer domain and must differ from the customer. The supplier amount comes from an approved current policy in the order currency. | Retain scoped issuance. Covered by the native marketplace supplier settlement scenario. |
| global_order_remit | Migration 060 requires finance entry permission in the invoice tenant, checks the locked invoice, excludes its issuer and customer, and matches the approved supplier policy. Retry and reference locks prevent duplicate entries. A replacement requires a reconciled reversal. | Retain scoped entry. Posting remains a separate action. Covered by the native marketplace supplier settlement scenario. |
