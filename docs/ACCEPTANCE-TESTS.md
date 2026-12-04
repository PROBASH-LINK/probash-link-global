# Acceptance tests

Run against synthetic fixtures inside a separately identified development database. Create two organizations, an unrelated user, a user with two memberships, a delegated officer, a case-bound partner, independent mock executives, and a complaint involving a privileged staff member. Give each identity only the assignments required by its scenario. Isolate runs and remove only disposable test databases. Use local provider simulators for messages and payments. This document defines expected outcomes. Record actual executed checks, pass/fail/skip counts and build revision in the checkpoint.

<a id="ac-01"></a>

### AC-01 · Identity, Authentication & Security

Exercise the authorized workflow. Verified identity, active session and verified MFA step-up on privileged work. Validate the persisted result using a separate read. Expired, unverified and revoked access fails at the server and database. Repeat with an unrelated tenant or identity and check that denied operations have no business-side effects.

<a id="ac-02"></a>

### AC-02 · Executive Governance & Dual Approval

Exercise the authorized workflow. Request a protected change, obtain two independent authorized decisions, execute it once. Validate the persisted result using a separate read. Concurrent retries execute once. Expired or altered payload, repeated identity and unilateral changes fail. Repeat with an unrelated tenant or identity and check that denied operations have no business-side effects.

<a id="ac-03"></a>

### AC-03 · Organization, Branch & Department

Exercise the authorized workflow. Create an organization under approved authority and manage its branches, departments and brand. Validate the persisted result using a separate read. A multi-member can switch organizations. Foreign branches and inactive memberships are excluded. Repeat with an unrelated tenant or identity and check that denied operations have no business-side effects.

<a id="ac-04"></a>

### AC-04 · User, Role, Permission & Delegation

Exercise the authorized workflow. Invite or bind an existing identity and grant bounded, expiring scopes. Validate the persisted result using a separate read. Revocation takes effect on next sensitive operation. A delegate cannot grant more than their own authority. Repeat with an unrelated tenant or identity and check that denied operations have no business-side effects.

<a id="ac-05"></a>

### AC-05 · Subscription, Licensing & Entitlements

Exercise the authorized workflow. Resolve dated plan, contract, package, allowance and essential-service exceptions. Validate the persisted result using a separate read. An expired ordinary entitlement blocks its action. Complaint access and authorized export follow policy. Repeat with an unrelated tenant or identity and check that denied operations have no business-side effects.

<a id="ac-06"></a>

### AC-06 · Business Partners & Digital Agreements

Exercise the authorized workflow. Verify counterparties and authorize bilateral services within a signed agreement. Validate the persisted result using a separate read. Expired terms and out-of-scope service requests fail. Each signatory sees only authorized records. Repeat with an unrelated tenant or identity and check that denied operations have no business-side effects.

<a id="ac-07"></a>

### AC-07 · Service Marketplace & Orders

Exercise the authorized workflow. Accept a quote, place an order, record delivery, acceptance and dispute. Validate the persisted result using a separate read. Duplicate order submission is idempotent. Funds and evidence remain tied to the agreed counterparties. Repeat with an unrelated tenant or identity and check that denied operations have no business-side effects.

<a id="ac-08"></a>

### AC-08 · Marketing, Advertising & Lead Distribution

Exercise the authorized workflow. Track consent and channel, distribute eligible leads by policy, preserve ownership. Validate the persisted result using a separate read. Duplicate inbound event retains the lead and conversation owner. Routing honors eligibility and availability. Repeat with an unrelated tenant or identity and check that denied operations have no business-side effects.

<a id="ac-09"></a>

### AC-09 · CRM, WhatsApp & Communication

Exercise the authorized workflow. Verify inbound messages, deduplicate, accept staff takeover and schedule consented follow-up. Validate the persisted result using a separate read. Invalid signatures are rejected. Opt-out and human takeover suppress automated delivery. Repeat with an unrelated tenant or identity and check that denied operations have no business-side effects.

<a id="ac-10"></a>

### AC-10 · Employer, Job Demand & Recruitment

Exercise the authorized workflow. Approve employer demand, publish an overseas job, version applicable recruitment stages. Validate the persisted result using a separate read. An eligible application for a published demand opens exactly one case. A draft cannot accept applications. Repeat with an unrelated tenant or identity and check that denied operations have no business-side effects.

<a id="ac-11"></a>

### AC-11 · Candidate, Client Portal & Tracking

Exercise the authorized workflow. Register applicant and allow a verified client to access their own case and authorized history. Validate the persisted result using a separate read. Public tracking gives a uniform response. A verified client sees only personally bound records. Repeat with an unrelated tenant or identity and check that denied operations have no business-side effects.

<a id="ac-12"></a>

### AC-12 · Passport, Documents & Custody

Exercise the authorized workflow. Register a private document and record a signed chain of custody. Validate the persisted result using a separate read. A return or handover requires current custody; competing handovers cannot both succeed. Repeat with an unrelated tenant or identity and check that denied operations have no business-side effects.

<a id="ac-13"></a>

### AC-13 · Medical, Takamol & Skill Training

Exercise the authorized workflow. Apply approved price/policy version and country rules for appointment, result and optional training. Validate the persisted result using a separate read. A missing or inapplicable policy cannot silently approve a payment or mandatory stage. Repeat with an unrelated tenant or identity and check that denied operations have no business-side effects.

<a id="ac-14"></a>

### AC-14 · Processing Office & Inter-Agency Operations

Exercise the authorized workflow. A counterparty accepts assigned work with accountable officer, due date, and scoped case access. Validate the persisted result using a separate read. A processing organization can see only contracted cases and fields. Case ownership remains with its owner. Repeat with an unrelated tenant or identity and check that denied operations have no business-side effects.

<a id="ac-15"></a>

### AC-15 · Visa, MOFA, Tasheer & Clearance

Exercise the authorized workflow. Record only applicable checks, evidence, outcome and verification for the workflow version. Validate the persisted result using a separate read. A missing mandatory check blocks progression. Updating a template preserves running case history. Repeat with an unrelated tenant or identity and check that denied operations have no business-side effects.

<a id="ac-16"></a>

### AC-16 · BMET, Ticket & Departure

Exercise the authorized workflow. Verify clearances, book approved travel and condition departure on applicable receiving arrangements. Validate the persisted result using a separate read. A required missing receiver contact blocks departure. Confirmed legs reference the correct traveler. Repeat with an unrelated tenant or identity and check that denied operations have no business-side effects.

<a id="ac-17"></a>

### AC-17 · Overseas Representatives & Airport Receiving

Exercise the authorized workflow. Assign the representative, record verified contact, actual arrival and receiving evidence. Validate the persisted result using a separate read. A representative can acknowledge only their assigned traveler and flight. Repeat with an unrelated tenant or identity and check that denied operations have no business-side effects.

<a id="ac-18"></a>

### AC-18 · Company Handover, Iqama & Employment

Exercise the authorized workflow. Verify employer handover, actual role, contract compliance, joining evidence and Iqama. Validate the persisted result using a separate read. Arrival alone leaves employment pending. An independent verification references evidence and outcome. Repeat with an unrelated tenant or identity and check that denied operations have no business-side effects.

<a id="ac-19"></a>

### AC-19 · Post-Arrival Support & Case Closure

Exercise the authorized workflow. Track follow-up and close by the approved outcome once employment, complaints and ledger checks allow it. Validate the persisted result using a separate read. An open critical complaint or missing joining evidence prevents successful closure. Exceptions retain distinct outcomes. Repeat with an unrelated tenant or identity and check that denied operations have no business-side effects.

<a id="ac-20"></a>

### AC-20 · Finance, Payments, Commission & Settlement

Exercise the authorized workflow. Post approved balanced ledger entries, receipts and settlements with separate approval and reconciliation. Validate the persisted result using a separate read. A duplicate external key cannot double-post. Corrections use reversing entries in the original currency. Repeat with an unrelated tenant or identity and check that denied operations have no business-side effects.

<a id="ac-21"></a>

### AC-21 · Human Capital Management, Talent Acquisition & HRMS

Exercise the authorized workflow. Publish a corporate vacancy, assess applicants, approve an offer, onboard and manage employment. Validate the persisted result using a separate read. Applying or accepting an offer grants no system authority. Activation requires independent approved assignment. Repeat with an unrelated tenant or identity and check that denied operations have no business-side effects.

Local M21 coverage uses synthetic applications and a separate approver. The transaction suite checks future interview scheduling, assessment privacy, independent offer approval, stale revisions, withdrawal, offer expiry, cross-organization denial and onboarding without a membership grant. Hosted authenticated browser acceptance remains open.

<a id="ac-22"></a>

### AC-22 · Complaints, Compensation & Disputes

Exercise the authorized workflow. Accept confidential cases, assign an independent reviewer, investigate, appeal and record resolution. Validate the persisted result using a separate read. A report subject cannot close their complaint. Subscription expiry preserves essential access. Repeat with an unrelated tenant or identity and check that denied operations have no business-side effects.

<a id="ac-23"></a>

### AC-23 · Travel, Tours & Air Ticketing

Exercise the authorized workflow. Quote and book suppliers, itineraries, travelers and tickets; settle changes and refunds. Validate the persisted result using a separate read. Cancellation ties to applicable terms, approved financial treatment and booking history. Repeat with an unrelated tenant or identity and check that denied operations have no business-side effects.

<a id="ac-24"></a>

### AC-24 · Hajj & Umrah Management

Exercise the authorized workflow. Verify operator, package, pilgrim eligibility, group, travel, hotel and support. Validate the persisted result using a separate read. Booking closes only with verified operator and applicable traveler, travel and support requirements. Repeat with an unrelated tenant or identity and check that denied operations have no business-side effects.

<a id="ac-25"></a>

### AC-25 · Branding, Website & Digital Services

Exercise the authorized workflow. Deliver an approved digital service order and receive client acceptance; serve organization branding. Validate the persisted result using a separate read. A custom host resolves only the verified organization. Clients may accept only their own deliveries. Repeat with an unrelated tenant or identity and check that denied operations have no business-side effects.

<a id="ac-26"></a>

### AC-26 · Executive Reporting & Business Intelligence

Exercise the authorized workflow. Aggregate authorized metrics with provenance, period and scope. Validate the persisted result using a separate read. Unverified or unavailable sources are visibly absent. Scoped exports exclude all unauthorized records. Repeat with an unrelated tenant or identity and check that denied operations have no business-side effects.

<a id="ac-27"></a>

### AC-27 · AI Assistant, Automation & Integrations

Exercise the authorized workflow. Execute bounded actions through existing permission-checked services and authorized integrations. Validate the persisted result using a separate read. A write denied to the actor is denied through the assistant. Sensitive effects require approval. Repeat with an unrelated tenant or identity and check that denied operations have no business-side effects.

<a id="ac-28"></a>

### AC-28 · Audit, Compliance, Backup & Recovery

Exercise the authorized workflow. Append audit facts, protect evidence and rehearse an isolated restore to a documented recovery point. Validate the persisted result using a separate read. An audited transaction records its actor and result. A restore demonstrates completeness and access isolation. Repeat with an unrelated tenant or identity and check that denied operations have no business-side effects.

## Security and recovery suites

- Authenticate both executive test identities independently, including fresh AAL2. Fail on identical actor identities, old MFA assurance, demotion, expiry, payload mutation and duplicate execution. Parallel approvals and retries must produce one execution and one corresponding audit transition. Verify revocation between vote and execution.
- Exercise RLS with separate transaction-local claims or genuine local sessions for anonymous, client, employee, partner and platform actors. Validate SELECT, INSERT, UPDATE and DELETE controls on exposed records. Assert both SQL role privileges and policies. Use independent tenant data and composite foreign keys for parent-child mismatches. Verify view and function caller privileges as well as tables.
- For private evidence, verify exact parent linkage on upload, read and download, including time-bounded signed URLs and retention. Test document moves, case expiry, changed membership and sensitive-field restrictions. Verify reads are logged where policy requires them.
- Exercise login, verification, recovery, safe organization switching and direct route access. A client cannot use a passport string alone to discover a case. Rate limits and generic challenge responses apply to existing and unknown identifiers.
- Verify double-entry balance by currency, immutable posted ledger lines, transaction idempotency, maker/checker/reconciler separation, disputed payments and refunds. Compare reports to posted entries in the requested currency and period.
- Rehearse migrations against an empty development instance and a disposable prior-version copy. Restore from an isolated backup and compare expected data, private evidence, RLS and privileges. Log measured recovery time and lost-write interval, validation results and missing operator dependencies. Encrypt backups and restrict access.
- Walk public navigation, authenticated navigation, both application types, complaints, invited access, tenant switching and denial states. Inspect actual browser console and HTTP failures. Record functional checks and desktop, tablet and mobile evidence at all five specified widths.
- Check page titles, landmarks, form labels, inline errors, announced results, keyboard reachability, visible focus, contrast, reduced motion, and RTL behavior. Test keyboard navigation manually as well as automated accessibility checks.
- Record strict TypeScript, lint, unit, integration, database, E2E, security and production build separately. An unrun or skipped suite cannot pass a release gate. Confirm the local user journey before requesting release approval.
