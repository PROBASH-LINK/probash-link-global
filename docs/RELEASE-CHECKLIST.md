# GLOBAL V3.5 release approval checklist

| Gate | Evidence or action |
| --- | --- |
| Local candidate | Review the latest local commit on `release/v3.5-rc` against the `04c9261` continuation baseline. The integrated results below and WORK-CHECKPOINT.md record the exact verification. |
| Product acceptance | Use the existing [requirements matrix](REQUIREMENTS-MATRIX.md) for every open ID, owner and acceptance criterion. Record independent report, device, recovery and two-tenant evidence there. |
| GitHub | Owner will supply the exact GLOBAL repository and approve the target branch. Confirm repository ownership and protected review rules before any push. |
| Vercel | Owner will supply the team, project and exact HTTPS preview origin. Keep automatic Git deployments disabled. Project root is the repository root, Node 24, React Router SSR and npm run build. |
| Preview authentication | In the approved Preview environment set PLG_PREVIEW_ORIGIN to the exact HTTPS origin, SUPABASE_URL to the authorized dev project and SUPABASE_PUBLISHABLE_KEY to its matching publishable key. Keep credentials in the host settings. Add only the exact preview /auth/callback URL to the dev Auth redirect allowlist. Keep Google provider callback at the dev Supabase Auth endpoint. |
| Hosted contact | Hosted Preview and Production show the unavailable notice and reject submissions before reading contact details. Local submissions use the restricted loopback database role. Verify a separately authorized hosted intake connection and trusted rate limiting before opening contact submissions to the public. |
| Preview acceptance | After explicit preview approval, verify secure session cookies, Google callback, MFA, both executive roles, independent tenant permissions, private file access, reports and representative forms against the approved dev project. |
| Production decision | Obtain separate sign-off for the destination, data environment, open requirements, recovery evidence, DNS and release commit. Keep PLG_PAID_AI_ENABLED and external delivery disabled until specifically approved. Paid inference also requires the approved model, server credential and tenant budget reservation. |

The Vercel configuration disables automatic Git deployments on every branch. [Vercel Git configuration](https://vercel.com/docs/project-configuration/git-configuration)

## Prepared pull request

**Title** — Prepare the GLOBAL V3.5 release candidate for controlled preview

**Head** — `release/v3.5-rc`. The repository and base branch will be supplied by the owner. The local review range starts at `765a7bd`.

**Review summary** — The candidate localizes public and operational workflows, guards Preview Auth redirects and retains React Router server rendering. The release QA preparation creates two independent ordinary applicant and application chains in a separate local database. The VS Code preview continues to use the existing development server.

**Verification** — The application baseline at `bbd6bfa` passed TypeScript, ESLint, 88 unit tests, 51 Chrome tests and the Vercel SSR build. PostgreSQL evidence from the candidate series covers 108 passing checks and one skip. Local QA preparation checked independent ownership, unpublished openings, unconfirmed test identities, absence of elevated privileges and identical IDs on reuse. The subsequent localization delta passed TypeScript, changed-file ESLint and seven affected Chrome scenarios.

**Review decision** — The matrix has 133 of 165 requirements verified, including D14. Review the remaining acceptance criteria before approving publication. The next remote steps, after the owner supplies the destinations, are review of the proposed GitHub base and approval of a Preview-only deployment. The deployment configuration and exact redirect allowlist are specified above.

## Two-tenant Storage acceptance

The local QA manifest is in `.local/release-qa-bbd6bfa.json`. It belongs exclusively to the isolated native database. Its UUIDs and reserved email addresses are local fixtures.

1. For hosted acceptance, use two ordinary mailbox-backed QA accounts on dev project `sbrgxhsbpvtatayizjbg`. Each owner completes verification privately in a separate session. Existing executive sessions keep their governance roles.
2. Alpha and Bravo were staged in the approved dev project using the [isolated QA staging script](../tests/integration/hosted-storage-qa-stage.sql). Post-commit SQL confirmed two inactive, unlisted organizations, two unpublished openings and zero applications. Keep the openings unpublished.
3. Once both designated owners have signed in, bind the synthetic applications with the [private QA application script](../tests/integration/hosted-storage-qa-bind.sql) using their confirmed ordinary Auth UUIDs. Reuse any previously designated QA application if it already exists and belongs to that owner and tenant. Use the resulting hosted applications and synthetic file bytes only. Before upload, the hosted verifier checks each authenticated user’s office through `global_my_account` and requires an explicit null office for each user.
4. Run the hosted private-file check with both staged dev application IDs and private session inputs. It requires the synthetic application marker before upload. For each owner it records two fixture revisions and compares the SHA-256 of direct and signed downloads. In both directions it requires denial of peer version history, listing, signing and download. Record the outcome against M12-04 and D08. Keep session material and signed URLs outside Git and the release evidence.


## Targeted web release gates

| Classification | Requirement IDs and evidence | Minimum owner action |
| --- | --- | --- |
| Mandatory for the web release | M12-04 / D08 and M04-05, M11-05, M17-04, M21-08 / D13. Isolated fixtures cover two ordinary ownership chains. Hosted isolation requires authenticated owner reads, byte comparison, signed downloads and peer denials in both directions. | HIRU designates two ordinary mailbox-backed GLOBAL dev QA accounts and arranges independent sign-ins privately. The prepared fixture produces the application IDs. Employee and representative QA cases still require separate designations. |
| Mandatory for published executive reporting | M26-04 / D11. Existing fixtures cover UTC boundaries, missing metrics, currency provenance and peer exclusion. Synthetic content is acceptable when a verified GLOBAL executive session produces the snapshot against a designated dev tenant and an independent owner reconciles it. | HIRU and the finance owner designate the dev organization, UTC reporting dates and approved synthetic records. Finance supplies expected counts and ledger values by currency and book for comparison with the screen and CSV. |
| Mandatory before live agency onboarding, authority checks and publication of binding terms | M03-06, M15-04, M05-09 and M20-08. GLOBAL has native onboarding and country workflow evidence. Published licence details, regulatory checks and commercial agreements require current approval. | HIRU obtains the approved agency mapping and signed QA terms, identifies the test authority and routes the final legal and finance wording to its owners. |
| Separate integration acceptance when excluded from the approved web rollout | M09-06, M08-06 and M27-05. GLOBAL Contact replaces the WhatsApp shortcut until a sender is configured. | HIRU confirms the rollout scope. If WhatsApp is included, designate an approved GLOBAL sender and consenting test recipient. Activate each integration after its acceptance. |
| Separate distribution approval | D02 Android entry. The Original Android binary is bound to its own environment. | The mobile owner provides a signed GLOBAL APK and approved HTTPS download before exposing the Android link. |
| Deployment approval | The requirements matrix identifies QA, legal, recovery and governance dependencies. | HIRU provides the GLOBAL GitHub target, Vercel project and exact HTTPS Preview origin, then reviews the exact commit before approving publication. |


## Controlled QA approval and evidence

Prepared for GLOBAL dev project `sbrgxhsbpvtatayizjbg`. Review the target reference in the dev Dashboard immediately before an approved operation. The protected project and Original accounts are outside the batch. Keep identifiers for the designated dev sessions in the QA handoff. Use synthetic data and privately verified sessions.

| Acceptance IDs | Reusable evidence | Exact approval or input |
| --- | --- | --- |
| M12-04, D08 | Alpha and Bravo's organizations and unpublished openings are verified in GLOBAL dev. The application binding rehearsal passed with distinct stable IDs, rollback and missing-owner rejection. The hosted bucket is private. | Confirm two ordinary QA accounts and have each owner sign in privately in a separate profile. QA operators bind the applications and run live Storage verification. |
| M04-05, M11-05, M17-04, M21-08, D13 | Existing native grant/revocation, staff assignment and receiving fixtures demonstrate the local behavior. | Nominate the separate staff member and representative within the two designated dev tenants and identify the synthetic assignment and arrival case. Approve only the missing grants and assignments through the existing approval workflow. Keep applicant and staff/representative roles separate. |
| M26-04, D11 | The reusable [synthetic ledger reconciliation fixture](../tests/integration/report-reconciliation-fixture.json) specifies 1 February 2026 UTC, seven synthetic source rows and hand-computed expected results. Existing native operating-report and demand evidence remains applicable. | Designate one isolated GLOBAL dev QA organization and an existing MFA-verified executive. Approve synthetic report data through existing Finance workflows and nominate a Finance reviewer independent of the preparer. Historical UTC values are the reproducible local fixture. When hosted event dates are issued by the server, capture those dates and rederive a dated, signed comparison before generating the hosted snapshot. |

For the local report, select 1 February 2026 as both dates. The start is inclusive and the next midnight is exclusive. Compare zero CRM leads, successful closures, resolutions and complaints for this fixture. Compare the ledger by currency and book.

| Currency | Book | Reconciled rows | Expected net |
| --- | --- | ---: | ---: |
| BDT | partner | 1 | 4.00 |
| BDT | recruitment | 2 | 20.00 |
| SAR | recruitment | 1 | 10.00 |

Exclude the peer's BDT 900.00, the BDT 500.00 reconciled at the next UTC midnight and the unreconciled SAR 200.00. Finance records the approved tenant, UTC interval, snapshot ID, independent source receipts, observed screen and CSV figures, any discrepancy, and the acceptance decision. Local fixture runs leave the independent hosted decision open.

## Consolidated master release review after 04c9261

**Verified 133 of 165 requirements (80.61%).** The remaining 32 are eight partial and 24 externally blocked. The 28 module gates below include four verified at synthetic dev acceptance and 24 partial. Module gates and individual requirement totals measure different outcomes. D01–D14 contribute 11 verified and three partial items. The [requirements matrix](REQUIREMENTS-MATRIX.md) identifies the criteria and owners for each open item.

| Module | Gate status | Verified items | Remaining IDs |
| --- | --- | ---: | --- |
| M01 Identity, Authentication & Security | Partial | 4/5 | M01-05 |
| M02 Executive Governance & Dual Approval | Partial | 3/5 | M02-04, M02-05 |
| M03 Organization, Branch & Department | Partial | 5/6 | M03-06 |
| M04 User, Role, Permission & Delegation | Partial | 4/5 | M04-05 |
| M05 Subscription, Licensing & Entitlements | Partial | 8/10 | M05-09, M05-10 |
| M06 Business Partners & Digital Agreements | Verified in synthetic dev | 3/3 | — |
| M07 Service Marketplace & Orders | Verified in synthetic dev | 4/4 | — |
| M08 Marketing, Advertising & Lead Distribution | Partial | 5/6 | M08-06 |
| M09 CRM, WhatsApp & Communication | Partial | 5/6 | M09-06 |
| M10 Employer, Job Demand & Recruitment | Partial | 3/4 | M10-04 |
| M11 Candidate, Client Portal & Tracking | Partial | 4/5 | M11-05 |
| M12 Passport, Documents & Custody | Partial | 3/4 | M12-04 |
| M13 Medical, Takamol & Skill Training | Partial | 3/4 | M13-04 |
| M14 Processing Office & Inter-Agency Operations | Partial | 3/4 | M14-04 |
| M15 Visa, MOFA, Tasheer & Clearance | Partial | 3/4 | M15-04 |
| M16 BMET, Ticket & Departure | Partial | 2/3 | M16-03 |
| M17 Overseas Representatives & Airport Receiving | Partial | 3/4 | M17-04 |
| M18 Company Handover, Iqama & Employment | Partial | 3/4 | M18-04 |
| M19 Post-Arrival Support & Case Closure | Verified in synthetic dev | 3/3 | — |
| M20 Finance, Payments, Commission & Settlement | Partial | 7/8 | M20-08 |
| M21 Human Capital Management, Talent Acquisition & HRMS | Partial | 17/18 | M21-08 |
| M22 Complaints, Compensation & Disputes | Partial | 4/5 | M22-05 |
| M23 Travel, Tours & Air Ticketing | Partial | 6/7 | M23-07 |
| M24 Hajj & Umrah Management | Verified in synthetic dev | 5/5 | — |
| M25 Branding, Website & Digital Services | Partial | 2/4 | M25-03, M25-04 |
| M26 Executive Reporting & Business Intelligence | Partial | 3/4 | M26-04 |
| M27 AI Assistant, Automation & Integrations | Partial | 3/5 | M27-04, M27-05 |
| M28 Audit, Compliance, Backup & Recovery | Partial | 2/4 | M28-03, M28-04 |

### Workspace evidence

| Approved workspace | Evidence and remaining acceptance |
| --- | --- |
| Founder and Managing Director | Real Founder office and mobile drawer previously verified in its own session. The latest release check reused HIRU’s DMD session. |
| Co-Founder and Deputy Managing Director | Connected Chrome verified the retained session, executive report and retained record access. The report return preserved the organization and operating overview. A populated independent Finance report remains M26-04. |
| Organization, branch and administration | Authorized organization workspace and scoped role/placement controls have native and browser fixture evidence. Independent hosted grant and revocation sessions remain M04-05. |
| HR and employees | Synthetic hiring, placement, attendance, payroll, staff review and offboarding evidence. Separately scoped employee acceptance remains M21-08. |
| Finance and Accounts | Synthetic separate posting, reconciliation, reversal, payroll journals and ledger/report evidence. Approved chart, classifications and settlement policy remain M20-08. |
| Marketing and CRM | Native lead routing and attribution with scope and consent. Official advertising and WhatsApp acceptance remain M08-06 and M09-06. |
| Recruitment and applicant/client | Synthetic publication, application, review, approved medical payment activation and owner-only history. Separate applicant/representative acceptance and private Storage proof remain M11-05 and M12-04. |
| Processing office and providers | Synthetic contract assignment, custody, independently checked assessments and required clearance outcomes. Actual provider, independent counterparty and authority acceptance remain M13-04, M14-04 and M15-04. |
| Overseas representatives and employers | Synthetic authorized receiving and contract-based employment checks. Separate representative, traveler and employer acceptance remains M17-04 and M18-04. |
| Service partners, travel and pilgrimage | Synthetic agreements, service orders and pilgrimage gates pass. Live supplier issuance and digital client/provider acceptance remain M23-07 and M25-04. |
| Complaint investigators | Synthetic private intake, reviewer separation, appeals and case closure controls. Distinct hosted complainant and investigator sessions remain M22-05. |

### Workflow and release verification

- Reused the verified country and contract-bound stages from intake, employer demand and applicant review through payment, medical/Takamol, custody, visa and clearance, BMET and departure, assigned airport receiving, employment checks and final reconciliation. The final native batch exercised 13 independent rollback scenarios on the isolated loopback PostgreSQL database. It covered lead ownership, employer demand, medical/payment approval, assessment, scoped custody history, departure and receiving, terms and joining, complaint/closure gates, ticket reconciliation, retained records, payroll journaling, operating reports and issuer-scoped grants. One continuous hosted case with the approved counterparties remains outstanding.
- The saved executive report now retains its selected organization on return, validates the UTC date window before requesting a snapshot, and exports both net amounts and reconciled entry counts by currency and book. Mobile retained-record pagination stays visible. A real DMD session reached the report and archive. The report list was empty in that organization, so populated reconciliation used the independent dated synthetic fixture.
- TypeScript and ESLint passed. The local gate passed 112 Vitest cases, four focused Chrome scenarios and 13 native PostgreSQL scenarios. The local Vercel-preset SSR production build passed. The running VS Code preview served the browser checks.
- **Release decision:** Local candidate checks passed. Hosted acceptance, authorized recovery evidence, legal and Finance policies, and exact destination approval remain prerequisites for publication. Review [Targeted web release gates](#targeted-web-release-gates) and [Controlled QA approval and evidence](#controlled-qa-approval-and-evidence) for the minimum owner inputs. Keep unavailable providers and paid inference disabled. The local build created no deployment or domain cutover.

### Device and document verification delta after 676ac75

D08 now has browser evidence for locally calculated document checksums, prefilled version context and private response headers. M27-04 has simulated evidence for localized, on-device dictation, retry and cancellation without submitting a command. These checks supplement the previous local SSR gate. Fresh hosted two-owner Storage and physical microphone acceptance are still recorded separately in the matrix.

### Hosted Storage and physical dictation delta after 65fa7ee

- D08 and M12-04 still require two independently verified, ordinary GLOBAL dev QA sessions and two synthetic application IDs. The connected browser and verifier configuration did not supply them. Use separate profiles or isolated sessions, bind each QA application to its own tenant and test file, then verify owner checksums and signed bytes plus peer denials in both directions. Keep session material private.
- M27-04 now lets the operator explicitly install or retry a downloadable on-device language pack. Real Chrome reported en-US downloadable and bn-BD unavailable, and returned false when asked to install en-US with user activation. On a supported Chrome device, bring a local language pack to ready, then grant one-time microphone access and speak a synthetic phrase such as “My deadlines”. Verify that it fills the command and shows confirmation before any action. The two focused Chrome regression cases passed with TypeScript and affected ESLint. Physical dictation is still pending.
- Verified acceptance remains 133/165 (80.61%).

## Original organizations and disposable QA records

The five actual organizations in scope are AL ISLAH INTERNATIONAL, S.R.P. International Ltd., Thawabet Recruiting Agency, Mahmuda Global and AYMAN TOURS & TRAVELS. Reuse the [known legal names, Original assets and source hashes](reference-inventory/README.md#original-public-agency-record-recovery). The authorized dev lookup found no existing candidate or pending or verified registration by known name, code or RL. The separate Development Training Agency row is not a mapping for any of the five. It remains a development fixture outside this alignment.

| Organization | Verified-account registration draft | Confirm before submission |
| --- | --- | --- |
| AL ISLAH INTERNATIONAL | `/organizations/register?original=alislah` | Current legal name and RL-1628 evidence |
| S.R.P. International Ltd. | `/organizations/register?original=srp` | Current legal name and RL-33 evidence |
| Thawabet Recruiting Agency | `/organizations/register?original=thawabet` | Current legal name and RL-1439 evidence |
| Mahmuda Global | `/organizations/register?original=mahmuda` | Legal registration country, reference and provider category |
| AYMAN TOURS & TRAVELS | `/organizations/register?original=ayman` | Legal registration country, reference and travel-provider category |

Each designated ordinary owner signs in and confirms their legal fields. Reuse a verified GLOBAL record if the owner identifies one under an unrelated legacy code. The existing registration desk records independent legal verification and a separate two-executive activation decision against the signed operational agreement. Activation creates no staff access or public listing. After activation, assign approved staff through the bounded invitation flow, approved branches and departments through the structure desk, and actual workflow access through existing permission and entitlement gates. Publish only the confirmed logo, office and licence fields through the existing controls.

For live verification, keep the two independent ordinary applicant sessions for Alpha and Bravo. Use dedicated QA mailboxes for those lanes. Use separately authorized staff and receiving representative sessions with their real organization's named department or assignment for workspace acceptance. Recover their emails and active assignments from the authorized Original roster where available. Original administrator or founder status is nomination evidence only. GLOBAL assignments require their own scoped approval.

### Alpha and Bravo cleanup after security acceptance

- Keep both organizations inactive and unlisted, their jobs unpublished and their memberships and entitlements empty. Real operational portfolios and executive reports use active organizations. Use Alpha and Bravo only for approved isolated security testing.
- Complete D08 and M12-04 first. Record the evidence without session tokens or signed URLs. Run the [read-only cleanup inventory](../tests/integration/hosted-storage-qa-cleanup-check.sql) against the verified dev project. Confirm the exact staged records and review approved synthetic object keys, dependencies and retained audit evidence before authorizing removal.
- After HIRU approves the exact object list, use authorized Storage tooling for those synthetic objects. Keep audit records and leave the inactive QA records in place when retention or dependencies require it. Any record or account deletion requires its own scoped approval. Stop if the inventory shows non-fixture data or an unexpected dependency.

### Private Storage recovery evidence

Use the [private-object verifier](../scripts/verify-recovered-private-storage.mjs) with the approved source backup manifest and the bucket bytes exported from the independently restored destination. The manifest has `bucket: "global-private-applications"` and an `objects` array. Each entry supplies `path` as the stored owner/application/filename key, `bytes` and the source SHA-256 as `sha256`. Run `node scripts/verify-recovered-private-storage.mjs <approved-manifest.json> <recovered-bucket-directory>` from the GLOBAL workspace.

The verifier reports only the total objects and bytes on success. Record that result with the independent recovery evidence, then verify live Auth and two-way owner permissions in the restored project. Keep the manifest, object bytes and session material private.


## Executive operating batch for GLOBAL dev

**Applied to `sbrgxhsbpvtatayizjbg` after backup verification.** The TLS-verified PostgreSQL runner registered versions 088–094 and confirmed that 087 is absent from migration history. See the hosted checkpoint for the recovery archive and remaining acceptance. Check migration history and deployed objects against the verified 001–086 baseline. The SQL Editor may have schema changes without managed migration-history entries, so verify the schema before treating any file as pending. Migration 087 remains separately gated. Do not use an unfiltered migration command for this batch.

| Order | Migration | Confirm after applying |
| --- | --- | --- |
| 088 | [Staff work alerts](../supabase/migrations/202612040088_staff_work_alerts.sql) | `public.global_my_work_alerts(uuid)` is present. |
| 089 | [Receiving arrangements](../supabase/migrations/202612040089_receiving_arrangements.sql) | `public.global_receiving_contact_v2(uuid,uuid,integer,text,text,text,text,text,text,text)` is present, with the prior contact API still available. |
| 090 | [Executive provisioning](../supabase/migrations/202612040090_executive_provisioning.sql) | `public.global_provision_desk(uuid)` and the scoped approval and archive paths are present. |
| 091 | [Organization audit history](../supabase/migrations/202612040091_organization_audit_history.sql) | `public.global_organization_audit_access(uuid)` is present. |
| 092 | [Tour packages](../supabase/migrations/202612040092_tour_packages.sql) | `public.global_tour_quote(uuid,uuid,uuid,text,numeric,text,timestamptz)` is present. |
| 093 | [Module-scoped action grants](../supabase/migrations/202612040093_module_scoped_action_grants.sql) | `global_private.provision_permissions()` lists module-qualified shared actions such as `M23:order.fulfil`. A legacy grant and a module-qualified grant retain distinct behavior. |
| 094 | [Executive operational access](../supabase/migrations/202612040094_executive_operational_access.sql) | `public.global_executive_operations(uuid)` and `public.global_executive_operating_desk(uuid)` are present. The private request table has RLS and no browser role table grants. A scoped executive can retrieve the saved-report brief without model-provider use. |

Apply the checked-in files in order with their individual transactions. If a marker and the actual file disagree, inspect the schema before retrying. If any statement fails, stop at that migration and reconcile the committed state before proceeding. Preserve existing executive bindings and pending governance records. The batch does not insert organizations, users, memberships or executive grants by itself.

Post-apply acceptance uses previously authorized synthetic resources and separate verified office sessions. Check the selected organization’s available actions, self-approval denial, cross-tenant denial, AAL1 denial, effective action after the other office’s approval, and immediate expiry or release. Verify unaffected office assignments without recording credentials or session tokens. Preserve designated worker, representative, contract signer and Finance maker/checker boundaries. Keep 087, real onboarding and production activity outside this approval.
