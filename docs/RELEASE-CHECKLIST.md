# GLOBAL V3.5 release approval checklist

| Gate | Evidence or action |
| --- | --- |
| Local candidate | Review the committed diff from 765a7bd on release/v3.5-rc. Use WORK-CHECKPOINT.md for the exact verified results. |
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
2. Reuse approved dev QA organizations and published test openings when available. Otherwise register the two synthetic organizations through `/organizations/register`, obtain the applicable independent approvals and publish one designated QA opening per tenant through the existing workflow.
3. Each ordinary owner applies to their own designated opening through `/jobs/:id`. Use the resulting hosted application and its document workspace with that owner's session. Use synthetic file bytes only. Before creating any objects the verifier checks each authenticated user’s office through global_my_account and requires an explicit null office for both users.
4. Run the existing hosted private-file check with both dev application IDs and private session inputs. Record the owner reads and signed downloads, matching bytes and both peer denials against M12-04. Store session material outside Git and the release evidence.


## Targeted web release gates

| Classification | Requirement IDs and evidence | Minimum owner action |
| --- | --- | --- |
| Mandatory for the web release | M12-04 / D08 and M04-05, M11-05, M17-04, M21-08 / D13. Isolated fixtures cover two ordinary ownership chains. Hosted isolation requires authenticated owner reads, byte comparison, signed downloads and peer denials in both directions. | HIRU designates two ordinary mailbox-backed GLOBAL dev QA accounts and their application IDs, then assigns the employee and representative QA cases. QA administrators arrange independent sessions privately. |
| Mandatory for published executive reporting | M26-04 / D11. Existing fixtures cover UTC boundaries, missing metrics, currency provenance and peer exclusion. Synthetic content is acceptable when a verified GLOBAL executive session produces the snapshot against a designated dev tenant and an independent owner reconciles it. | HIRU and the finance owner designate the dev organization, UTC reporting dates and approved synthetic records. Finance supplies expected counts and ledger values by currency and book for comparison with the screen and CSV. |
| Mandatory before live agency onboarding, authority checks and publication of binding terms | M03-06, M15-04, M05-09 and M20-08. GLOBAL has native onboarding and country workflow evidence. Published licence details, regulatory checks and commercial agreements require current approval. | HIRU obtains the approved agency mapping and signed QA terms, identifies the test authority and routes the final legal and finance wording to its owners. |
| Separate integration acceptance when excluded from the approved web rollout | M09-06, M08-06 and M27-05. GLOBAL Contact replaces the WhatsApp shortcut until a sender is configured. | HIRU confirms the rollout scope. If WhatsApp is included, designate an approved GLOBAL sender and consenting test recipient. Activate each integration after its acceptance. |
| Separate distribution approval | D02 Android entry. The Original Android binary is bound to its own environment. | The mobile owner provides a signed GLOBAL APK and approved HTTPS download before exposing the Android link. |
| Deployment approval | The requirements matrix identifies QA, legal, recovery and governance dependencies. | HIRU provides the GLOBAL GitHub target, Vercel project and exact HTTPS Preview origin, then reviews the exact commit before approving publication. |


## Controlled QA approval and evidence

Prepared for GLOBAL dev project `sbrgxhsbpvtatayizjbg`. Review the target reference in the dev Dashboard immediately before an approved operation. The protected project and Original accounts are outside the batch. Keep identifiers for the designated dev sessions in the QA handoff. Use synthetic data and privately verified sessions.

| Acceptance IDs | Reusable evidence | Exact approval or input |
| --- | --- | --- |
| M12-04, D08 | The verified native release QA manifest has Alpha and Bravo ordinary applicant, organization, unpublished-opening and application chains. The hosted verifier checks two explicitly ordinary sessions before upload. | Approve reusing two ordinary GLOBAL dev accounts and their applications. If either lane is absent, authorize only the missing mailbox-backed QA account, QA organization, designated QA opening and application for that lane through the normal workflow. Each owner verifies their own account privately. |
| M04-05, M11-05, M17-04, M21-08, D13 | Existing native grant/revocation, staff assignment and receiving fixtures demonstrate the local behavior. | Nominate the separate staff member and representative within the two designated dev tenants and identify the synthetic assignment and arrival case. Approve only the missing grants and assignments through the existing approval workflow. Keep applicant and staff/representative roles separate. |
| M26-04, D11 | The reusable [synthetic ledger reconciliation fixture](../tests/integration/report-reconciliation-fixture.json) specifies 1 February 2026 UTC, seven synthetic source rows and hand-computed expected results. Existing native operating-report and demand evidence remains applicable. | Designate one isolated GLOBAL dev QA organization and an existing MFA-verified executive. Approve synthetic report data through existing Finance workflows and nominate a Finance reviewer independent of the preparer. Historical UTC values are the reproducible local fixture. When hosted event dates are issued by the server, capture those dates and rederive a dated, signed comparison before generating the hosted snapshot. |

For the local report, select 1 February 2026 as both dates. The start is inclusive and the next midnight is exclusive. Compare zero CRM leads, successful closures, resolutions and complaints for this fixture. Compare the ledger by currency and book.

| Currency | Book | Reconciled rows | Expected net |
| --- | --- | ---: | ---: |
| BDT | partner | 1 | 4.00 |
| BDT | recruitment | 2 | 20.00 |
| SAR | recruitment | 1 | 10.00 |

Exclude the peer's BDT 900.00, the BDT 500.00 reconciled at the next UTC midnight and the unreconciled SAR 200.00. Finance records the approved tenant, UTC interval, snapshot ID, independent source receipts, observed screen and CSV figures, any discrepancy, and the acceptance decision. Local fixture runs leave the independent hosted decision open.
