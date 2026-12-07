# Requirements traceability matrix

Baseline as of 04 December 2026. Approval comes from the execution lock in [MASTER-BLUEPRINT.md](../MASTER-BLUEPRINT.md). Scope approval, reference evidence, design maturity and feature acceptance are separate decisions. [WORK-CHECKPOINT.md](../WORK-CHECKPOINT.md) records the latest execution evidence and any qualified partial results.

| Domain | Phase | Required user outcome | Principal records | Acceptance gate | Design | Current implementation and remaining work |
| --- | --- | --- | --- | --- | --- | --- |
| M01 Identity, Authentication & Security | 02 | Verified identity, active session and verified MFA step-up on privileged work. | Auth account, identity, MFA factor, access event | [AC-01](ACCEPTANCE-TESTS.md#ac-01) | Proposed | PARTIAL — Google PKCE, verified-user guard and TOTP routes. Owner-only profile/mobile, private photo, session controls, credential management, email recovery and security history implemented. Hosted email-change guard and avatar policies installed. Separate live executive sessions reached the MFA-gated dashboard. Provider email-change delivery and two-owner private file operations remain open. |
| M02 Executive Governance & Dual Approval | 02 | Request a protected change, obtain two independent authorized decisions, execute it once. | Executive assignment, protected proposal, approval, execution | [AC-02](ACCEPTANCE-TESTS.md#ac-02) | Proposed | PARTIAL — Dual-executive entitlement approval with MFA claims, payload, expiry, replay checks and audit. Operator-only atomic binding of platform_founder and platform_executive to distinct verified Auth UUIDs with enrolled TOTP is installed. Conflicting bindings and peer changes are denied in tests. V3.5 routes protected offices from sign-in to session MFA or the central executive workspace, with actionable invited-account onboarding. Both offices are bound in dev. Live Deputy access is verified. Separate live Chrome dashboards displayed each protected office after their verified sign-ins. Emergency recovery and real two-person approval execution remain open. |
| M03 Organization, Branch & Department | 03 | Create an organization under approved authority and manage its branches, departments and brand. | Organization, branch, department, domain mapping | [AC-03](ACCEPTANCE-TESTS.md#ac-03) | Proposed | PARTIAL — Public directory, inactive reference organizations, active membership switcher. Independent legal registration review creates an inactive organization. Tenant-scoped branch and department creation, renaming and archival are implemented. Active children block branch archival. Local migration 017 adds protected employee placement and member-specific workspace location. Assigned-unit CRM supervisors see location/status totals. Dev 045 adds first operational activation of a legally verified registration, with an agreement reference, expiring proposal and independent MFA executive approval. Registration owners see the state. Chrome verified the executive registry queue. A real signed agreement, broader field restrictions and custom-domain administration remain open. |
| M04 User, Role, Permission & Delegation | 03 | Invite or bind an existing identity and grant bounded, expiring scopes. | Membership, role, permission, grant, invitation | [AC-04](ACCEPTANCE-TESTS.md#ac-04) | Proposed | PARTIAL — Active memberships and expiring tenant grants. In-app verified-email invitation, expiry, revocation and bounded membership activation implemented. The staff.place grant controls the placement roster and assignment actions. Limited delegation supports three operational grants with bounded expiry and issuer-only revocation. Dev 041 adds time-bounded delegation of the employee's own attendance permission under the same issuer and entitlement checks. Other role administration remains open. |
| M05 Subscription, Licensing & Entitlements | 03 | Resolve dated plan, contract, package, allowance and essential-service exceptions. | Plan, plan module, subscription, entitlement, usage | [AC-05](ACCEPTANCE-TESTS.md#ac-05) | Proposed | PARTIAL — Dated entitlements enforced, protected change path. Dev migration 034 provides versioned public plans, one trial per organization and plan, monthly and annual renewals, finance evidence and independent executive activation. The executive desk and public catalog show published packages. Tenant request controls require the requester permission in an organization. Chrome verified the current empty catalog; published-package visibility and request controls passed fixture tests. Dev 042 reports active memberships, active branches and linked application file counts/bytes to authorized subscription users. A live executive opened the organization usage view. Dev 043 enforces independently published and activated organization-wide seat and branch ceilings. The native test covered grandfathered records, growth, expiry, overlapping terms and isolation. An executive opened the capacity form in Chrome. Dev 044 adds a contract byte ceiling for additional new-intake documents, with continued evidence access for existing obligations. Two concurrent native connections contested the final seat, branch and storage allowance. Each admitted exactly one writer. The live executive form shows all three limits. Dev 057 adds independently approved contract discounts, explicit customer choice and full-term finance checks. Live two-tenant Storage acceptance and live commercial agreements remain open. |
| M06 Business Partners & Digital Agreements | 08 | Verify counterparties and authorize bilateral services within a signed agreement. | Agreement, counterparty, service term, signature | [AC-06](ACCEPTANCE-TESTS.md#ac-06) | Proposed | VERIFIED at synthetic dev acceptance — Verified counterparties and dual executive review provision a dated processing contract (047). Dev 058 collects separate MFA signatures on immutable terms. Dev 061 binds the returned service, approved mandate, matched supplier invoice and reconciled payment to an independent payee receipt; reversals remain visible. |
| M07 Service Marketplace & Orders | 08 | Accept a quote, place an order, record delivery, acceptance and dispute. | Service, quotation, order, delivery, acceptance | [AC-07](ACCEPTANCE-TESTS.md#ac-07) | Proposed | VERIFIED at synthetic dev acceptance — Private request, selected provider quotation, delivery, customer acceptance and dispute. Dev 059 retains dispute evidence and an independent decision. Dev 060 links the immutable customer invoice and supplier payable to the order, agreed currency, versioned charge and independently reconciled receipt. The hosted customer workspace was empty; real supplier transactions require separate authority. |
| M08 Marketing, Advertising & Lead Distribution | 05 | Track consent and channel, distribute eligible leads by policy, preserve ownership. | Campaign, spend, lead, assignment, assignment history | [AC-08](ACCEPTANCE-TESTS.md#ac-08) | Proposed | PARTIAL — M08 routing plus M09 intake rights select an eligible organization, then an available worker. Dev 063 routes consented enquiries by immutable campaign version, records actual advertising receipts and matches qualified leads to completed invoices. Reports separate each currency and deduct supplier costs and advertising spend. Live advertising channel acceptance remains open. |
| M09 CRM, WhatsApp & Communication | 05 | Verify inbound messages, deduplicate, accept staff takeover and schedule consented follow-up. | Channel, contact, conversation, message, follow-up | [AC-09](ACCEPTANCE-TESTS.md#ac-09) | Proposed | PARTIAL — Tenant inbox, availability, sticky deduplication and case progress. Migration 018 routes consented central referrals across authorized, staffed organizations before individual assignment, with stable retry ownership. Dev 038 lets an authorized intake manager allocate an unowned lead once an eligible worker becomes available, using the same tenant allocator as intake. Signed external webhooks and live channels remain open. |
| M10 Employer, Job Demand & Recruitment | 05 | Approve employer demand, publish an overseas job, version applicable recruitment stages. | Employer, demand, vacancy, workflow, recruitment case | [AC-10](ACCEPTANCE-TESTS.md#ac-10) | Proposed | PARTIAL — Separate overseas opportunities, applicant submission, scoped review and shortlisting. Managed Saudi activation (028, local) enforces the approved contract, licensed agency, client and document evidence, versioned fee, separate Accounts and Admin decisions and one MFA-verified executive. Employer demand administration and live contract enrollment remain open. |
| M11 Candidate, Client Portal & Tracking | 04 | Register applicant and allow a verified client to access their own case and authorized history. | Person, candidate, client binding, case | [AC-11](ACCEPTANCE-TESTS.md#ac-11) | Proposed | PARTIAL — Client tracking, chosen orders, case status and private document routes. Dev 040 adds an applicant-only chronological case history of stage, payment and reversal, processing-office custody, flight, arrival, employment review and complaint submission events, plus a separate scheduled itinerary. Dev 046 releases the assigned representative’s independently verified business contact for the owner’s released flight. A revised contact becomes invisible until independently checked. 054 preserves the owner's original and replacement files, revision reasons and download history. Live applicant acceptance remains open. |
| M12 Passport, Documents & Custody | 06 | Register a private document and record a signed chain of custody. | Document, document version, custody transfer, receipt | [AC-12](ACCEPTANCE-TESTS.md#ac-12) | Proposed | PARTIAL — Two-party handover, receipts and return, case-bound office access. Checked-in application and avatar RLS policies pass two-owner metadata tests on native PostgreSQL. Real hosted file delivery with independent owner sessions remains open. |
| M13 Medical, Takamol & Skill Training | 06 | Apply approved price/policy version and country rules for appointment, result and optional training. | Stage, provider, assessment, evidence, policy version | [AC-13](ACCEPTANCE-TESTS.md#ac-13) | Proposed | PARTIAL — Local migration 020 links approved workflow-specific medical fee versions to case receipts, independent reconciliation and stage approval. Local 031 adds configured provider bookings, cancellation, follow-up, official outcome references and independent stage verification for medical, Takamol or skills assessments. Direct provider connections and approved live mappings remain open. |
| M14 Processing Office & Inter-Agency Operations | 06 | A counterparty accepts assigned work with accountable officer, due date, and scoped case access. | Processing request, engagement, officer assignment, access grant | [AC-14](ACCEPTANCE-TESTS.md#ac-14) | Proposed | PARTIAL — Contract-nominated office, licensed agency, assigned officer and receipt history. Signed contract provisioning and designated officer eligibility passed in 047. After expiry, only original assigned parties with current personal grants can return an original already held and acknowledge receipt (048). Dev 062 allows an eligible replacement after two independent MFA executive actions and the new officer's receipt, on the specific case only. Real counterparty acceptance remains open. |
| M15 Visa, MOFA, Tasheer & Clearance | 06 | Record only applicable checks, evidence, outcome and verification for the workflow version. | Stage, assessment, verification, document | [AC-15](ACCEPTANCE-TESTS.md#ac-15) | Proposed | PARTIAL — Configured visa fee stages require independent reconciliation before evidence approval. Assigned officers record official clearance, refusal or further-information outcomes with evidence. An adverse recorded result blocks generic signoff until cleared. An internal print view is available for an authorized, independently verified clearance with a recorded cleared outcome. Direct online authority lookup and approved country configurations remain open. |
| M16 BMET, Ticket & Departure | 07 | Verify clearances, book approved travel and condition departure on applicable receiving arrangements. | Clearance, itinerary leg, departure, representative assignment | [AC-16](ACCEPTANCE-TESTS.md#ac-16) | Proposed | PARTIAL — Local 032 records an issued ticket against the traveler case, enforces configured BMET and receiving requirements and requires independent release before actual departure. Live authority, airline booking, status feed and approved country mappings remain open. |
| M17 Overseas Representatives & Airport Receiving | 07 | Assign the representative, record verified contact, actual arrival and receiving evidence. | Representative, receiving assignment, handover | [AC-17](ACCEPTANCE-TESTS.md#ac-17) | Proposed | PARTIAL — Scoped stage officer assignment and deadlines, client arrival reports, independent review and returned-report correction are implemented locally. Local 032 adds the assigned representative’s receiving desk, contact acknowledgement, flight-specific airport receipt and a closure gate for required receiving. Dev 046 requires independently verified, revision-specific receiving contact details for required release and departure. The approved traveler sees the number only while the assignment and receiving window are active. Actual representative assignments, communications and real traveler acceptance remain open. |
| M18 Company Handover, Iqama & Employment | 07 | Verify employer handover, actual role, contract compliance, joining evidence and Iqama. | Placement, contract, employment verification, evidence | [AC-18](ACCEPTANCE-TESTS.md#ac-18) | Proposed | PARTIAL — Independently verified employment and contract evidence gates. Client-reported employer handover, employment pending and actual joining have independent review. A reported employment-pending milestone blocks successful closure until returned or superseded by independently verified joining. Dev migration 033 compares 16 approved and actual terms, verifies date-sensitive permit references, captures employer and representative evidence, client acknowledgment, discrepancies and corrective history. Authenticated hosted acceptance and direct third-party evidence validation remain open. |
| M19 Post-Arrival Support & Case Closure | 07 | Track follow-up and close by the approved outcome once employment, complaints and ledger checks allow it. | Support case, closure review, resolution, history | [AC-19](ACCEPTANCE-TESTS.md#ac-19) | Proposed | VERIFIED at synthetic dev acceptance — Serialized successful closure requires all stage evidence, independent review and resolved disputes. Stage-specific officer/UTC deadline assignment is implemented. Local 033 keeps failed employment separate from replacement, compensation, refund or approved alternative resolution; unresolved disputes and outstanding financial reconciliation block exceptional closure. Dev 066 records cancellation, client consent, finance review and follow-up separately from employment outcome, retaining complaint and appeal rights. |
| M20 Finance, Payments, Commission & Settlement | 06 | Post approved balanced ledger entries, receipts and settlements with separate approval and reconciliation. | Policy version, invoice, journal, journal line, reconciliation | [AC-20](ACCEPTANCE-TESTS.md#ac-20) | Proposed | PARTIAL — Three-person policy-based posting and reconciliation, signed reversals and separate books. The finance desk shows exact signed amounts and counts by book, currency and posting/reconciliation stage. Policy-version debit/credit mappings now require separate approval; posting creates a balanced journal and reversals exchange the original pair in the original currency (051). Finance staff can now inspect period balances by account, book and currency and open the original journal from each movement. 055 introduces independently approved future rate windows and retains earlier versions. Payroll, settlements and production classifications remain open. |
| M21 Human Capital Management, Talent Acquisition & HRMS | 08 | Publish a corporate vacancy, assess applicants, approve an offer, onboard and manage employment. | Corporate vacancy, application, interview, offer, employee, assignment | [AC-21](ACCEPTANCE-TESTS.md#ac-21) | Proposed | PARTIAL — Corporate interview, assessment, independent offer approval, applicant response and identity-referenced onboarding pass local transaction tests. Local migration 019 links a verified onboarded hire to a membership-only staff invitation by Auth UUID. Independent approval of a workforce requisition publishes one corporate vacancy through the existing career application path. Local 030 adds employee course assignment, evidence submission, correction and independently reviewed readiness. Dev 041 provides own clock-in/out and recent attendance by organization, with server timestamps, single-open-interval enforcement, audit history, and time-bounded delegation of attendance.record. Real employee acceptance, shift scheduling, timesheet corrections, probation and payroll remain open. |
| M22 Complaints, Compensation & Disputes | 04 | Accept confidential cases, assign an independent reviewer, investigate, appeal and record resolution. | Complaint, assignment, subject, evidence, resolution, appeal | [AC-22](ACCEPTANCE-TESTS.md#ac-22) | Proposed | PARTIAL — Private intake, case disputes, independent named-subject resolution, compensation disposition and reopening. Dev 036 supports an evidence-backed appeal of the original decision, independent reviewer claim with deadline, escalation and reassignment, corrective action, separate finance review for refund or compensation and final disposition. Open appeals block each case closure outcome. Dev 039 adds separate reviewer assignment, conflict evidence and independent original decisions for complaints without a named staff subject. Real-account workflow acceptance remains open. |
| M23 Travel, Tours & Air Ticketing | 09 | Quote and book suppliers, itineraries, travelers and tickets; settle changes and refunds. | Package, itinerary, booking, traveler, ticket, supplier | [AC-23](ACCEPTANCE-TESTS.md#ac-23) | Proposed | PARTIAL — Travel/ticket requests, provider offers, quotes and delivery. 052 records supplier-issued segments, booking and ticket references, traveler reference and UTC itinerary. New ticketing orders require issuance evidence for delivery. 053 records customer consent, supplier reissue or cancellation and independently reconciled fees and refunds. Live supplier acceptance remains open. |
| M24 Hajj & Umrah Management | 09 | Verify operator, package, pilgrim eligibility, group, travel, hotel and support. | Pilgrimage group, pilgrim, eligibility, accommodation, booking | [AC-24](ACCEPTANCE-TESTS.md#ac-24) | Proposed | VERIFIED — Synthetic licensed package, individual clearance, group itinerary and support, reconciled receipts and customer closure (078–080). |
| M25 Branding, Website & Digital Services | 09 | Deliver an approved digital service order and receive client acceptance; serve organization branding. | Brand, verified domain, service order, deliverable | [AC-25](ACCEPTANCE-TESTS.md#ac-25) | Proposed | PARTIAL — Digital service orders with scope, quotation, delivery and client acceptance. Quoted digital delivery milestones, client corrections, versioned resubmission and final acceptance enforced in 049. Accepted terms now have dated amendments for scope, total and optional milestone rescheduling with independent client consent, revision protection and preserved prior terms (050). 081 adds domain-specific public branding with independent approval and current DNS proof. Real partner/client acceptance and a routed QA domain remain open. |
| M26 Executive Reporting & Business Intelligence | 10 | Aggregate authorized metrics with provenance, period and scope. | Metric definition, fact, report, export | [AC-26](ACCEPTANCE-TESTS.md#ac-26) | Proposed | PARTIAL — Dev 037 adds immutable organization and UTC-period executive snapshots, case and CRM counts, complaint intake and reconciled net ledger totals by currency/book, with an authorized CSV download. Wider KPI definitions and live executive acceptance remain open. |
| M27 AI Assistant, Automation & Integrations | 10 | Execute bounded actions through existing permission-checked services and authorized integrations. | Assistant thread, tool request, approval, integration, job | [AC-27](ACCEPTANCE-TESTS.md#ac-27) | Proposed | PARTIAL — A zero-model-cost Bangla/English command assistant previews an own-availability change, requires confirmation, checks M27 and CRM grants, audits and rereads the saved result. Local 029 adds a bounded loopback model adapter, per-organization daily allowance, durable suggestions, human confirmation and audited tool execution. The application includes an OpenAI Responses tool adapter. Dev migration 035 provides provider-specific approval and serialized daily and cumulative USD reservations. Hosted verification found no configured budget. Hosted private credential configuration, real model acceptance, voice and wider actions remain open. |
| M28 Audit, Compliance, Backup & Recovery | 11 | Append audit facts, protect evidence and rehearse an isolated restore to a documented recovery point. | Audit event, backup manifest, restore rehearsal | [AC-28](ACCEPTANCE-TESTS.md#ac-28) | Proposed | PARTIAL — Restricted role grants, authorization tests, audit events, native PostgreSQL backup/restore. Hosted advisors, independent backup, Auth/Storage recovery and full compliance outstanding. |

Update an individual gate only after an actual route, server, authorization, database test and relevant browser journey are recorded for that slice. A module with a verified subset remains Partial. Blocked requires a named dependency. Missing or Needs Verification describes a reference gap and does not authorize a guessed rule.

## Completion reconciliation

The matrix has 28 domain acceptance gates (AC-01 through AC-28). AC-06, AC-07, AC-19 and AC-24 meet the stated synthetic dev workflow checks. The other 24 domain gates are partial. The outcome and remaining-work columns identify the open scope for each gate. These gates aggregate individual business requirements. The individual acceptance register below now supplies a separate denominator and evidence boundaries. The domain count is not a percentage of implementation effort.

| Module | Verified | Partial | Pending | Externally blocked | Identified |
|---|---:|---:|---:|---:|---:|
| M01 | 4 | 0 | 0 | 1 | 5 |
| M02 | 3 | 0 | 0 | 2 | 5 |
| M03 | 5 | 0 | 0 | 1 | 6 |
| M04 | 4 | 1 | 0 | 0 | 5 |
| M05 | 8 | 1 | 0 | 1 | 10 |
| M06 | 3 | 0 | 0 | 0 | 3 |
| M07 | 4 | 0 | 0 | 0 | 4 |
| M08 | 5 | 0 | 0 | 1 | 6 |
| M09 | 5 | 0 | 0 | 1 | 6 |
| M10 | 3 | 0 | 0 | 1 | 4 |
| M11 | 4 | 0 | 0 | 1 | 5 |
| M12 | 3 | 0 | 0 | 1 | 4 |
| M13 | 3 | 0 | 0 | 1 | 4 |
| M14 | 3 | 0 | 0 | 1 | 4 |
| M15 | 3 | 0 | 0 | 1 | 4 |
| M16 | 2 | 0 | 0 | 1 | 3 |
| M17 | 3 | 0 | 0 | 1 | 4 |
| M18 | 3 | 0 | 0 | 1 | 4 |
| M19 | 3 | 0 | 0 | 0 | 3 |
| M20 | 7 | 0 | 0 | 1 | 8 |
| M21 | 17 | 0 | 0 | 1 | 18 |
| M22 | 4 | 0 | 0 | 1 | 5 |
| M23 | 6 | 0 | 0 | 1 | 7 |
| M24 | 5 | 0 | 0 | 0 | 5 |
| M25 | 2 | 1 | 0 | 1 | 4 |
| M26 | 3 | 0 | 0 | 1 | 4 |
| M27 | 3 | 1 | 0 | 1 | 5 |
| M28 | 2 | 1 | 0 | 1 | 4 |
| Total | 120 | 5 | 0 | 24 | 149 |

## Shared requirements

| Lock | Cross-cutting outcome | Acceptance evidence |
| --- | --- | --- |
| 02–06 | Exact Windows root, port, isolated Git and database, sanitized references and stable compatible dependencies | Repository and runtime identity, lockfile, version list, source inventory and target-specific health check |
| 07–09, 24 | Effective identity, scope, approval, RLS, storage and immutable audit | Test both authorized roles and denied roles at service, database and storage boundaries |
| 12–16 | Country-specific order, actual custodian, approval separation, payment version and distinct employment/closure outcomes | Case history with stage responsibilities, financing reversals, unresolved complaint and missing evidence checks |
| 17–22 | Separate careers and jobs, secure tracking, essential complaint access, scoped reporting and approved AI actions | Isolated user journeys with synthetic records and no real external sends |
| 21, 26 | Shared accessible public and authenticated experiences | Keyboard and focus, reduced motion, RTL, locale formatting and layout checks at 320, 390, 768, 1024 and 1440 px |
| 23–30 | Reproducible migration, restore rehearsal, acceptance evidence and release approvals | Verify exact build revision, tests, local browser, rollback and release authorization |

Labels. **Verified** has reproducible evidence for its stated boundary. **Partial** has a proven subset. **Blocked** names an unmet dependency. **Not Implemented** has no executable local slice. **Proposed**, **Missing**, and **Needs Verification** apply to design, reference or policy findings.

## Individual acceptance register

149 individually identified criteria: 120 verified, 5 partial, 0 pending and 24 externally blocked. Completion: 120/149 (80.5%). Scope is the identified criteria below. Domain and shared release gates remain separate. Each ID inherits its module's AC specification. Baseline evidence is in [the checkpoint](../WORK-CHECKPOINT.md) and [the workflow tests](../tests/integration/native-db.test.mjs). Migration numbers identify tested implementations. VERIFIED applies to the stated evidence boundary.

| Requirement ID | Status | Measurable acceptance criterion | Evidence or remaining dependency |
| --- | --- | --- | --- |
| M01-01 | VERIFIED | Verified Google sign-in routes both protected offices to their separate MFA dashboards. | executive dashboard sessions |
| M01-02 | VERIFIED | An unverified account cannot submit an application. | unverified identity cannot apply |
| M01-03 | VERIFIED | A changed email requires recent primary authentication, fresh MFA and verification of the pending address. | 015 |
| M01-04 | VERIFIED | Self-service security history and profile changes are confined to their owner. | 014 |
| M01-05 | BLOCKED | Deliver the change-email confirmation to both designated test mailboxes. | QA mailboxes and delivery configuration |
| M02-01 | VERIFIED | Bind two distinct verified Auth UUIDs to protected offices once. | 014 |
| M02-02 | VERIFIED | Deny the proposer and expired proposals, and execute the independently approved change once. | independent verified executive activates once |
| M02-03 | VERIFIED | An executive cannot overwrite the other protected identity through account settings. | 014 |
| M02-04 | BLOCKED | Recover a protected office through the authorized emergency procedure and preserve its audit trail. | Signed emergency authority, designated independent verifiers and authorized rehearsal case are outstanding. See the protected office recovery evidence in PERMISSION-MATRIX.md. |
| M02-05 | BLOCKED | Record a real two-person dev governance decision against an approved subject. | authorized proposal and independent executive sessions |
| M03-01 | VERIFIED | Independent legal review creates an inactive organization. | independent executive verifies organization legal identity |
| M03-02 | VERIFIED | Activate an eligible organization only after two current executives approve the same dated request. | 045 |
| M03-03 | VERIFIED | Refuse archival of a branch with active departments. | 016 |
| M03-04 | VERIFIED | Save employee placement only in an active organization, branch and department. | 017 |
| M03-05 | VERIFIED | Deny changes to each restricted organizational field according to the approved scope. | 085 MFA-scoped unit renaming and revision checks passed in native PostgreSQL. Dev receipt PLG86_COMPLETE confirmed this migration and its restricted grants. |
| M03-06 | BLOCKED | Validate actual registration and service agreement evidence with authorized counterparties. | signed dev acceptance record |
| M04-01 | VERIFIED | Accept a staff invitation only for the intended verified identity. | staff invitation binds only |
| M04-02 | VERIFIED | Refuse activation after invitation or issuer revocation. | revoked invitation cannot be accepted |
| M04-03 | VERIFIED | Bound delegated capabilities by issuer scope and expiry. | 026 |
| M04-04 | VERIFIED | Compute visible workspace actions from effective membership and grant. | 017 and 026 |
| M04-05 | PARTIAL | Administer the remaining approved roles and verify each grant/revocation from a separate session. | 086 seven bounded organization roles, issuer-specific grants and revocation passed in native PostgreSQL with separate synthetic identities. Hosted receipt PLG86_COMPLETE. Independent hosted QA sessions still required. |
| M05-01 | VERIFIED | Publish a versioned module package through independent approval. | 034 |
| M05-02 | VERIFIED | Prevent a second trial for the same organization and plan. | 034 |
| M05-03 | VERIFIED | Activate a paid renewal only with finance evidence and independent executive approval. | 034 |
| M05-04 | VERIFIED | Serialize competing membership growth against the seat ceiling. | 043 |
| M05-05 | VERIFIED | Serialize competing branch growth against the branch ceiling. | 043 |
| M05-06 | VERIFIED | Serialize new document growth without blocking ongoing case evidence. | 044 |
| M05-07 | VERIFIED | Report actual organization storage use and active branches and seats. | 042 |
| M05-08 | VERIFIED | Apply an approved discount only within the authorized contract period. | 057; rollback PostgreSQL customer and executive decisions, finance term check and retained net price; mobile Chromium consent fixture |
| M05-09 | PARTIAL | Demonstrate continued statutory read and authorized export after entitlement expiry. | 056; expired subscription agreements, posted journal archive, scoped MFA export. Additional statutory classes require the applicable retention policy. |
| M05-10 | BLOCKED | Verify commercial activation against an actual approved agreement. | authorized commercial acceptance |
| M06-01 | VERIFIED | Require verified counterparties and external signature evidence before activating a dated processing contract. | 047 |
| M06-02 | VERIFIED | Collect separate digital signatures on exactly the same service agreement revision. | 058; PostgreSQL bilateral signature flow, revocation, altered terms, dual-role signer and activation checks |
| M06-03 | VERIFIED | Match partner settlement to the approved agreement, services and reconciliation. | 061; two-party PostgreSQL custody → matched order and supplier bill → reconciled payment → payee acknowledgment → reversal, with 403 verified in Chrome |
| M07-01 | VERIFIED | Bind one private request to a matching approved provider offer on retry. | service request is matched |
| M07-02 | VERIFIED | Require the requester to accept the quotation and separately accept delivered work. | 009 |
| M07-03 | VERIFIED | Open a dispute and persist its independent decision without changing the original evidence. | 059; synthetic PostgreSQL disagreement, redelivery, legacy dispute, independent decision and customer acceptance; Chrome review queue |
| M07-04 | VERIFIED | Match marketplace invoice and supplier settlement to the agreed order and currency. | 060; native PostgreSQL order → invoice → supplier receipt → reconciliation → reversal and replacement; mobile Chromium payable fixture |
| M08-01 | VERIFIED | Route a centrally received lead to one eligible organization and then an available employee. | 018 |
| M08-02 | VERIFIED | Retain ownership on duplicate intake and hold leads when there is no eligible handler. | 038 |
| M08-03 | VERIFIED | Require consent before a tenant referral. | 018 |
| M08-04 | VERIFIED | Attribute ad spend and conversions to a campaign and report ROI by currency. | 063; PostgreSQL completed invoice and spend matching with currency isolation; mobile Chromium report |
| M08-05 | VERIFIED | Apply campaign-specific routing rules and preserve the selected policy version. | 063; consent, tenant/employee allocation, waiting assignment, immutable revisions and sticky replay verified in native PostgreSQL |
| M08-06 | BLOCKED | Verify the official advertising channel using approved test credentials. | channel credentials |
| M09-01 | VERIFIED | Restrict supervisor queue totals to the assigned branch or department. | 022 |
| M09-02 | VERIFIED | Reassign a waiting lead once an eligible worker is available. | 038 |
| M09-03 | VERIFIED | Reject unsigned inbound messages and deduplicate verified repeated provider events. | 064; exact-byte HMAC and target-binding tests, PostgreSQL message deduplication and assigned-inbox privacy. Live provider inputs tracked at M09-06. |
| M09-04 | VERIFIED | Suppress delivery after opt-out or staff takeover and resume only with authority. | 065; assigned staff, inbound STOP, stale consent and persistent suppression across release tested in PostgreSQL |
| M09-05 | VERIFIED | Schedule a consented follow-up and expose delivery status to its assigned staff member. | 065; due-time claim, single dispatch, signed receipt correlation and unknown outcomes, with simulated provider and native PostgreSQL. Live delivery remains M09-06. |
| M09-06 | BLOCKED | Confirm official WhatsApp delivery with authorized test recipients. | provider authorization |
| M10-01 | VERIFIED | Prevent unpublished corporate vacancies from receiving applications. | 027 |
| M10-02 | VERIFIED | Activate the managed Saudi file only after separate financial reviews and one MFA executive decision. | 028 |
| M10-03 | VERIFIED | Publish approved employer demand with a versioned country workflow and reject an inapplicable stage. | 082 private demand evidence, independent approval, drafts hidden, published application, one case per position and exact workflow/stages. Native and hosted guards verified. |
| M10-04 | BLOCKED | Validate contract enrollment against a signed employer agreement. | counterparty documentation |
| M11-01 | VERIFIED | Show a verified applicant only their own chronological case history. | 040 |
| M11-02 | VERIFIED | Distinguish planned flight from actual payment and departure events. | 040 |
| M11-03 | VERIFIED | Release verified flight contact only to the assigned traveler during the receiving window. | 046 |
| M11-04 | VERIFIED | Preserve file versions and make the authorized document lifecycle visible to its owner. | 054; native document revision journey and owner route tests |
| M11-05 | BLOCKED | Verify the full applicant portal with an authorized representative QA case. | QA application |
| M12-01 | VERIFIED | Persist both signatures and the correct custodian across physical handovers. | 005 custody history |
| M12-02 | VERIFIED | Permit assigned returns after expiry and retain one receipt per action. | 048 |
| M12-03 | VERIFIED | Isolate private application and avatar metadata by verified owner. | private object policies isolate two verified owners |
| M12-04 | BLOCKED | Upload, list, sign and read each owner's synthetic file and deny the peer in both directions in hosted Storage. | two designated QA sessions and applications |
| M13-01 | VERIFIED | Apply the approved version and currency to the configured medical fee. | 020 |
| M13-02 | VERIFIED | Require the assigned provider visit and independent review for medical and skills results. | 031 |
| M13-03 | VERIFIED | Preserve cancellation, follow-up and official result evidence for the configured assessment. | 031 |
| M13-04 | BLOCKED | Validate approved provider prices and appointment outcomes against a real dev provider. | provider agreement and credentials |
| M14-01 | VERIFIED | Assign the accountable office, licensed agency and receiving officer on a dated contract. | 047 |
| M14-02 | VERIFIED | Complete handover and return only for the assigned case and officers. | 005 and 048 |
| M14-03 | VERIFIED | Recover custody when the appointed officer is unavailable, with independent evidence and approval. | 062; PostgreSQL stale case, MFA approvals, physical receipt, replacement return after expiry and preserved custody history; Chrome executive desk |
| M14-04 | BLOCKED | Verify bilateral acceptance with designated independent counterparty users. | counterparty sessions |
| M15-01 | VERIFIED | Require assigned officers and supporting evidence before clearing the applicable visa stage. | 024 |
| M15-02 | VERIFIED | Block generic sign-off while an adverse clearance outcome is unresolved. | 024 |
| M15-03 | VERIFIED | Produce the authorized print view only after independent clearance verification. | 024 |
| M15-04 | BLOCKED | Validate explicit country configuration and direct authority lookup with approved credentials. | authority agreement |
| M16-01 | VERIFIED | Record recruitment ticket evidence and require applicable BMET clearance before release. | 032 |
| M16-02 | VERIFIED | Require independent release and a verified receiving contact when configured before departure. | 032 and 046 |
| M16-03 | BLOCKED | Verify actual airline booking/status and approved country-specific authority data. | airline and authority credentials |
| M17-01 | VERIFIED | Scope arrival reporting and corrections to the traveler and independent reviewer. | 025 |
| M17-02 | VERIFIED | Restrict receiving to the assigned representative and require a flight-specific receipt. | 032 |
| M17-03 | VERIFIED | Withdraw an edited contact until its new revision is independently verified. | 046 |
| M17-04 | BLOCKED | Verify a real representative and traveler complete the receiving journey. | designated QA assignments |
| M18-01 | VERIFIED | Compare approved and actual employment terms and retain discrepancy and corrective history. | 033 |
| M18-02 | VERIFIED | Require independent employer/representative evidence and client acknowledgement before successful verification. | 033 |
| M18-03 | VERIFIED | Reject expired required permit evidence. | 033 |
| M18-04 | BLOCKED | Verify actual contractual records with authorized employer and representative sessions. | counterparty evidence |
| M19-01 | VERIFIED | Block successful closure while required evidence, complaints or finance reconciliation remain outstanding. | country workflow requires independently verified employment |
| M19-02 | VERIFIED | Preserve failed employment when resolving through compensation, replacement, refund or alternative disposition. | 033 |
| M19-03 | VERIFIED | Record general cancellation independently of employment outcome and retain its follow-up history. | 066; PostgreSQL separated customer consent, independent finance and closure, post-cancellation appeal, follow-up and original employment outcome |
| M20-01 | VERIFIED | Separate finance entry, posting and reconciliation across three people. | 006 |
| M20-02 | VERIFIED | Preserve original currency and exchange debit and credit on a mapped reversal. | 051 |
| M20-03 | VERIFIED | Require independent approval of each policy-version journal mapping. | 051 |
| M20-04 | VERIFIED | Display exact signed amounts by book, currency and reconciliation stage. | finance-summary tests |
| M20-05 | VERIFIED | Version fee policies and prevent overlapping or unauthorized effective rates. | 055; executive-MFA PostgreSQL journey and Chrome fee policy desk |
| M20-06 | VERIFIED | Reconcile payroll and partner commissions against approved amounts without duplicate posting. | 073–074 hosted and native PostgreSQL, gross payroll and contractual commission through independent posting, reconciliation and reversal. Both books verified in executive Chrome. |
| M20-07 | VERIFIED | Produce wider ledger reports traceable to the posted journal lines. | General ledger UTC periods, original journal links; unit and mobile Chromium tests |
| M20-08 | BLOCKED | Verify actual classifications and settlement policy against approved finance evidence. | approved chart and policies |
| M21-01 | VERIFIED | Publish a corporate vacancy after independent requisition approval. | 027 |
| M21-02 | VERIFIED | Separate assessment, offer, applicant response and staff onboarding. | 013 |
| M21-03 | VERIFIED | Grant membership only through separate authorized activation after hiring. | 019 |
| M21-04 | VERIFIED | Require independent review of assigned employee training evidence. | 030 |
| M21-05 | VERIFIED | Prevent overlapping attendance intervals and revoke action on grant expiry. | 041 |
| M21-06 | VERIFIED | Schedule shifts and review historical timesheet corrections with retained originals. | 067 hosted, native PostgreSQL scheduling and independent correction review |
| M21-07 | VERIFIED | Record probation decisions and approve payroll using verified employment terms. | 071–072 hosted, native PostgreSQL independently approved probation and gross payroll, mobile Chrome gross statement fixture |
| M21-08 | BLOCKED | Verify employee acceptance with a separately scoped real QA employee. | employee session |
| M21-09 | VERIFIED | An employee can request leave for dated shifts, receive an independent decision and see the resulting schedule. | 068 hosted and native PostgreSQL, independently approved leave appears on the shift calendar |
| M21-10 | VERIFIED | Review actual overtime against the scheduled shift and expose the authorized duration to payroll. | 068 hosted and native PostgreSQL, stale attendance excluded and revised claim independently approved |
| M21-11 | VERIFIED | Assign a dated task to an active employee and retain completion evidence and review. | 069 hosted, native PostgreSQL employee task submission and independent acceptance |
| M21-12 | VERIFIED | Review a dated employee performance measure with its target, source and outcome. | 069 hosted, native PostgreSQL returned and accepted evidence, comparison to original target |
| M21-13 | VERIFIED | Approve an employee promotion and preserve the prior designation and effective date. | 075 hosted, independent MFA decision, retained designation, unchanged access grants |
| M21-14 | VERIFIED | Record an authorized employee transfer with prior and new placement and effective date. | 075 hosted, native PostgreSQL transfer, stale placement and future date guards, retained unit history |
| M21-15 | VERIFIED | Track an employee grievance privately from submission to an independent outcome. | 076 hosted and native PostgreSQL, named subject and unrelated reviewers denied, reassignment and final decision |
| M21-16 | VERIFIED | Record a restricted disciplinary proceeding with employee response and independent disposition. | 076 hosted and native PostgreSQL, actual subject response required before assigned examiner disposition |
| M21-17 | VERIFIED | Complete dated employee offboarding, ending applicable access while retaining HR and payroll records. | 077 hosted, native PostgreSQL scoped removal, revoked invitations, retained records and other active employment |
| M21-18 | VERIFIED | Issue a verifiable training certificate only for an independently passed assessment. | 070 hosted and native PostgreSQL, holder verification, denied peer and second organization |
| M22-01 | VERIFIED | Accept a confidential complaint without an ordinary subscription. | complaint intake is private |
| M22-02 | VERIFIED | Route unnamed-subject complaints to independent triage. | 039 |
| M22-03 | VERIFIED | Preserve original decisions through appeal, escalation and reassignment. | 036 |
| M22-04 | VERIFIED | Require financial reconciliation for refund or compensation appeal outcomes. | 036 |
| M22-05 | BLOCKED | Verify the complaint journey in separate complainant and investigator sessions. | designated QA case |
| M23-01 | VERIFIED | Bind the travel quotation to one provider and verified requester. | 009 |
| M23-02 | VERIFIED | Record supplier-issued segments, PNR and ticket references and require evidence for new ticket orders. | 052 |
| M23-03 | VERIFIED | Record a scoped change or cancellation request against the exact issued segment. | 053; PostgreSQL ticket servicing journey and Chromium consent screen |
| M23-04 | VERIFIED | Present applicable original-currency fee and refund terms before recording independent customer consent. | 053; PostgreSQL ticket servicing journey and Chromium consent screen |
| M23-05 | VERIFIED | Record supplier-confirmed reissue or cancellation and preserve the original itinerary. | 053; PostgreSQL ticket servicing journey and Chromium consent screen |
| M23-06 | VERIFIED | Close financial treatment only with matching reconciled fee and refund evidence, preventing receipt reuse. | 053; PostgreSQL ticket servicing journey and Chromium consent screen |
| M23-07 | BLOCKED | Verify live supplier issuance and settlement against an authorized supplier account. | supplier credentials and authority |
| M24-01 | VERIFIED | Match pilgrimage requests to approved offers and record client acceptance. | 009 |
| M24-02 | VERIFIED | Verify the licensed operator and package version before accepting a pilgrim. | 078 native PostgreSQL operator verification, version-specific booking consent and revocation. 079 individual clearance passed. Dev SQL Editor confirmed both versions. |
| M24-03 | VERIFIED | Verify applicable eligibility documents and visa for each pilgrim. | 079 native roster, document and visa checks through return, independent clearance, private references and withdrawal passed. Dev SQL Editor confirmed 079 and private-table RLS. |
| M24-04 | VERIFIED | Assign a group, hotel, flight and transport and show its verified itinerary. | 079 native itinerary coverage, independent review and allocation of cleared travelers passed. Dev SQL Editor confirmed 079 and private-table RLS. |
| M24-05 | VERIFIED | Require support coverage and reconciled package payment before closing a group booking. | 080 native booking-specific receipt, balanced posting, reconciliation, reversal, field evidence and customer close. Dev SQL Editor confirmed 080, private grants and closure trigger. |
| M25-01 | VERIFIED | Freeze milestones at quotation and require customer acceptance of each submitted revision before delivery. | 049 |
| M25-02 | VERIFIED | Change accepted scope, price or dates only after owner consent and preserve prior terms. | 050 |
| M25-03 | PARTIAL | Resolve a verified organization domain to exactly its approved branding. | 081 hosted private registry and independent MFA approval. Resolver passed matching, conflicting, missing and withdrawn-proof fixtures. Local Chrome displayed the platform brand. An authorized DNS hostname with HTTPS routing is required for live white-label acceptance. |
| M25-04 | BLOCKED | Verify real client and provider acceptance with agreed QA terms. | counterparty sessions |
| M26-01 | VERIFIED | Save a tenant-scoped UTC-period executive snapshot and retain book and currency provenance. | 037 |
| M26-02 | VERIFIED | Limit report export to the authorized executive scope. | 037 |
| M26-03 | VERIFIED | Define remaining KPIs with provenance, date boundaries and visible unavailable inputs. | 084 period-aware CRM conversion, demand, deadlines, sponsor spend by currency, corrected attendance, staff measures and certificates with source descriptions, unavailable denominators, stable snapshots and matching CSV. Native and hosted checks passed. |
| M26-04 | BLOCKED | Verify a populated executive report against designated authorized real-account records. | QA report fixture |
| M27-01 | VERIFIED | Require both CRM and assistant grants for confirmed own-availability changes. | 023 |
| M27-02 | VERIFIED | Enforce a daily model allowance and audited confirmation before tool execution. | 029 |
| M27-03 | VERIFIED | Serialize approved daily and cumulative cloud spending reservations. | 035 |
| M27-04 | PARTIAL | Implement approved voice and additional scoped tools with confirmation and audit. | 083 own lead and task summaries with user confirmation, scope and audit. Chrome passed simulated Bangla local dictation and unsupported-language fallback. Real microphone and installed language acceptance outstanding. |
| M27-05 | BLOCKED | Verify live model response and authorized execution within an approved budget. | paid AI disabled |
| M28-01 | VERIFIED | Record actors and resource IDs for protected decisions and financial transitions. | 006, 047 and 051 |
| M28-02 | VERIFIED | Restore a native database to an isolated recovery point and verify its recorded evidence. | native backup/restore checkpoint |
| M28-03 | PARTIAL | Resolve hosted advisor findings and document each accepted compliance control. | At 082 the dev advisor showed 0 errors, 257 warnings and 120 suggestions. At 086 the hosted catalog confirmed four anonymous privileged RPCs, 259 available to signed-in callers and zero unpinned search paths among them. 257 of 259 signed-in routines reference caller identity directly or via helpers; the other two are public brand and subscription reads. The checkpoint records controls and limits of this check. Individual compliance disposition remains open. |
| M28-04 | BLOCKED | Rehearse independent hosted Auth and private Storage recovery using an authorized backup. | authorized backup and recovery destination |

## Original V1 integration acceptance

The business inventory above keeps its original identifiers and evidence. The sixteen entries below group the additional design and navigation criteria by verifiable user journey.

| ID | Status | Acceptance criterion | Evidence or outstanding step |
| --- | --- | --- | --- |
| D01 | VERIFIED | Browse four original cinematic scenes and operate pause and navigation with reduced motion support. | Original image files, CinematicHero and public Chrome checks. |
| D02 | VERIFIED | Reach search, services, support and account access through the public header and footer on narrow and wide screens. | Public Chrome navigation and keyboard tests. |
| D03 | VERIFIED | Browse countries, professions, published opportunities, service categories and the application guide from home. | MarketDiscovery and local homepage preview. |
| D04 | VERIFIED | Open a country report with published listings or an explicit unavailable state and carry country selection into a service. | Country report and service path browser tests. |
| D05 | VERIFIED | Follow a profession into filtered jobs, distinguish corporate careers and retain search on return from details. | Discovery and opportunity routes and browser suite. |
| D06 | VERIFIED | Search the published agency directory and open an organization by its unique identifier with scoped published openings. | Directory and agency routes; ambiguous agency names suppress opening attribution. |
| D07 | VERIFIED | Find the six service categories and retain the selected country through the safe private application handoff. | Service routes, Chrome and application-return unit tests. |
| D08 | PARTIAL | Verify a private document digest and a customer receipt without disclosing another owner's records. | Scoped document and receipt tests passed. Hosted two-owner proof remains M12-04. |
| D09 | VERIFIED | Open the updated Founder desk in the actual Founder session and navigate from its mobile drawer. | Local Chrome displayed Founder & Managing Director, overview, governance, planner and learning. Mobile drawer opened and closed at 390px. |
| D10 | VERIFIED | Open the updated Deputy desk in the actual Co-Founder session. | The existing authenticated Chrome tab at localhost:5175/executive displayed Co-Founder & Deputy Managing Director, Management & intelligence, Operating overview, Daily planner, Learning journal, Entitlement approvals and Pending proposals. This was a read-only check of the already-open dashboard. |
| D11 | PARTIAL | Read portfolio reports and authorized demand by country workflow and advertised profession. | Snapshot, empty-state and demand aggregation coverage. A populated independent executive report remains M26-04. |
| D12 | VERIFIED | Use the daily planner and read the ten original personal academy lessons with separate local preferences per identity. | Executive learning Chrome test; local planner and learning controls were present in the authenticated Founder preview. |
| D13 | PARTIAL | Reach entitled organization, staff, partner, representative and client actions through the shared workspace. | Existing authorized workspace and application tracking opened in Chrome. Separate scoped cases remain M04-05, M11-05, M17-04 and M21-08. |
| D14 | PARTIAL | Select English, Bangla or Arabic, preserve preference and display Arabic right-to-left throughout approved flows. | Shared navigation, hero, discovery and principal desk labels localized. Some underlying operational forms and academy content still use one language. |
| D15 | VERIFIED | Use light and dark presentation, a keyboard-accessible mobile drawer and public content across 320 to 1440px. | Responsive Chrome coverage at 320, 390, 768, 1024 and 1440px plus the live Founder mobile check. |
| D16 | VERIFIED | Reach the working account, tracking, complaints, support and verification entry points from shared navigation. | Application, tracking, public navigation and access-control tests. |

Business: 120 verified, 5 partial, 24 blocked, 0 pending out of 149. Design integration: 12 verified, 4 partial, 0 blocked or pending out of 16. Combined: 132 verified, 9 partial, 24 blocked, 0 pending out of 165 (80.0% verified). Release approval remains separate.

## Consolidated approvals and acceptance inputs

| Requirements | Responsible owner | Input and next action |
| --- | --- | --- |
| M01-05 | Auth administrator and QA mailbox owners | Complete the secure email change and confirm both deliveries. |
| M02-04, M02-05 | Both executives and governance owner | Sign the emergency procedure and name independent verifiers. Authorize a specific dev proposal and exercise the two separate approvals. |
| M03-06, M05-10, M10-04, M14-04, M25-04 | Organizations, commercial owner and counterparties | Supply signed agreements or agreed test terms and have the designated parties verify enrollment, activation and bilateral acceptance. |
| M04-05, M11-05, M12-04, M21-08, M22-05, D08, D13 | Dev QA tenant administrators | Provide separately scoped synthetic accounts and applications. Verify both directions of private file isolation, distinct employee/representative grants and complaint separation. |
| M05-09, M20-08 | Legal and finance owners | Approve retention classes, chart of accounts and settlement policy; verify relevant records and exports against them. |
| M08-06, M09-06, M13-04, M15-04, M16-03, M23-07 | Advertising, messaging, medical, authority and ticketing partners | Authorize designated test channels, recipients, data and accounts. Confirm provider delivery, outcomes, country evidence, bookings and supplier settlement. |
| M17-04, M18-04 | Employer, traveler and overseas representative | Assign separate test participants and provide contract evidence. Exercise receiving, handover and actual employment verification. |
| M25-03 | Organization domain administrator | Provide an approved DNS hostname and HTTPS route; verify correct branding and withdrawal. |
| M26-04, D11 | Finance/report owner and executive QA | Identify an authorized populated report and compare its values and export to source evidence. |
| M27-04, M27-05 | Device owner and AI budget owner | Verify microphone dictation on a supported device. Paid AI stays disabled while authorized spending is zero. |
| M28-03 | Security and compliance owners | Review individual privileged-routine findings and record control evidence and disposition; metadata-only screening does not establish every execution branch. |
| M28-04 | Backup owner and independent recovery operator | Provide an authorized backup manifest and isolated destination. Rehearse Auth and object restoration, compare digests and retest two-tenant access. |
| D14 | Product localization team | Finish remaining operational translations and review language-specific content. |
| Release | Project and production owners | Review the checks, residual risks and acceptance evidence before authorizing any push, merge or deployment. |
