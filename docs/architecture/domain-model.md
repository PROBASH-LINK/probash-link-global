# Proposed relational model and module dependencies

Status **Proposed**. The consolidated model describes the target platform across M01–M28. Versioned migrations are the source for the installed schema. Domain names in this design do not establish that database relations or integrations already exist.

```mermaid
erDiagram
  AUTH_USER ||--|| IDENTITY : identifies
  IDENTITY ||--o{ MEMBERSHIP : holds
  ORGANIZATION ||--o{ MEMBERSHIP : authorizes
  MEMBERSHIP ||--o{ SCOPE_GRANT : receives
  ROLE ||--o{ SCOPE_GRANT : confers
  ORGANIZATION ||--o{ SUBSCRIPTION : purchases
  SUBSCRIPTION ||--o{ ENTITLEMENT : provides
  IDENTITY ||--o{ EXECUTIVE_ASSIGNMENT : holds
  PROTECTED_PROPOSAL ||--o{ PROTECTED_VOTE : collects
  EXECUTIVE_ASSIGNMENT ||--o{ PROTECTED_VOTE : qualifies
  PROTECTED_PROPOSAL ||--o| PROTECTED_EXECUTION : authorizes
  ORGANIZATION ||--o{ AGREEMENT : participates
  AGREEMENT ||--o{ SERVICE_TERM : restricts
  CONTACT ||--o{ LEAD : generates
  LEAD ||--o{ LEAD_ASSIGNMENT : routes
  CONTACT ||--o{ CONVERSATION : opens
  CONVERSATION ||--o{ MESSAGE : contains
  EMPLOYER ||--o{ JOB_DEMAND : requests
  JOB_DEMAND ||--o{ OVERSEAS_VACANCY : publishes
  PERSON ||--o{ CANDIDATE : registers
  CANDIDATE ||--o{ RECRUITMENT_CASE : applies
  WORKFLOW_VERSION ||--o{ STAGE_DEFINITION : orders
  RECRUITMENT_CASE ||--o{ CASE_STAGE : progresses
  CASE_STAGE ||--o{ STAGE_EVIDENCE : requires
  DOCUMENT ||--|{ DOCUMENT_VERSION : versions
  DOCUMENT_VERSION ||--o{ STAGE_EVIDENCE : proves
  DOCUMENT ||--o{ CUSTODY_TRANSFER : moves
  RECRUITMENT_CASE ||--o{ PROCESSING_REQUEST : assigns
  AGREEMENT ||--o{ PROCESSING_REQUEST : permits
  RECRUITMENT_CASE ||--o{ RECEIVING_ASSIGNMENT : arranges
  RECRUITMENT_CASE ||--o{ PLACEMENT : places
  PLACEMENT ||--o{ EMPLOYMENT_CHECK : verifies
  RECRUITMENT_CASE ||--o{ CASE_COMPLAINT : concerns
  COMPLAINT ||--o{ CASE_COMPLAINT : attaches
  COMPLAINT ||--o{ COMPLAINT_RESOLUTION : resolves
  RECRUITMENT_CASE ||--o{ CLOSURE_REVIEW : concludes
  POLICY_VERSION ||--o{ INVOICE : governs
  JOURNAL ||--|{ JOURNAL_LINE : posts
  LEDGER_ACCOUNT ||--o{ JOURNAL_LINE : receives
  RECONCILIATION ||--o{ RECONCILIATION_ITEM : matches
  JOURNAL_LINE ||--o{ RECONCILIATION_ITEM : reconciles
  STAFF_REQUISITION ||--o{ CORPORATE_VACANCY : authorizes
  CORPORATE_VACANCY ||--o{ APPLICATION : receives
  APPLICATION ||--o{ OFFER : earns
  PERSON ||--o{ EMPLOYEE : joins
  EMPLOYEE ||--o{ EMPLOYMENT_ASSIGNMENT : holds
  SERVICE ||--o{ QUOTATION : prices
  QUOTATION ||--o{ SERVICE_ORDER : fulfills
  SERVICE_ORDER ||--o{ DELIVERABLE : delivers
  SERVICE_ORDER ||--o{ BOOKING : reserves
  BOOKING ||--o{ TRAVELER : includes
  BOOKING ||--o{ TRAVEL_LEG : schedules
  TRAVEL_LEG ||--o{ TICKET : issues
  PILGRIMAGE_GROUP ||--o{ GROUP_MEMBER : groups
  METRIC_DEFINITION ||--o{ REPORT_SNAPSHOT : measures
  ASSISTANT_THREAD ||--o{ TOOL_REQUEST : requests
  INTEGRATION_BINDING ||--o{ INTEGRATION_JOB : executes
  BACKUP_MANIFEST ||--o{ RESTORE_REHEARSAL : validates
```

## Relational specification

Each row denotes one proposed relation. The second column identifies foreign keys or typed relationships rather than embedding copies of mutable business records. The diagram summarizes the primary paths and the dictionaries specify the remaining relationships and integrity rules. Country and module codes use a controlled catalog; monetary fields use constrained decimal amounts and explicit ISO currency.

### Identity, governance and tenancy

| Relation | Parent or reference | Integrity and lifecycle |
| --- | --- | --- |
| `identity` | auth user (unique verified subject) | Application person binding. A confirmed Auth subject alone grants no operational scope. |
| `organization` | — | Legal entity, verification state and brand. License and jurisdiction form a verified key where applicable. |
| `branch` | organization | Unique branch code per organization. |
| `department` | organization, branch (optional) | Department belongs to its organization; optional branch must match. |
| `membership` | identity, organization | One canonical membership per identity and organization with activation, suspension and revocation. |
| `role` | organization (optional) | Platform or organization base role. Job designations are independent. |
| `permission` | — | Unique action code. |
| `role_permission` | role, permission | Unique role/action binding. |
| `scope_grant` | membership, role, grantor identity; optional branch, department or case | Enforce one valid scope target and time window. Revocation ends access. |
| `invitation` | organization, inviting identity, proposed role | Expires; binds the recipient once after identity verification. |
| `executive_assignment` | identity, agreement | Platform authority with approved terms, dates and revocation. No activated executives in fixtures used outside tests. |
| `protected_proposal` | proposer identity, policy_version | Immutable target, action, canonical payload digest, expiry and review state. |
| `protected_vote` | protected_proposal, executive_assignment, identity | Unique proposal and identity; records verified assurance and independent decision. |
| `protected_execution` | protected_proposal, audit_event | Proposal is unique; locks, revalidates current authority and applies change atomically. |
| `plan` | — | Commercial terms have effective versions. |
| `plan_module` | plan, module code | Per-module quotas and essential-access exceptions. |
| `subscription` | organization, plan, agreement (optional) | Effective period and billing currency. |
| `entitlement` | subscription, module code | Dated overrides and approved contract limits. |
| `usage_event` | subscription, entitlement | Immutable metered consumption keyed by producer and event. |
| `brand_domain` | organization | Verified hostname unique globally; one active routing target. |
| `agreement` | provider organization, receiving organization | Versioned contract; authorized signatories, allowed services and expiry. |
| `agreement_signature` | agreement, identity | Immutable signature over a specific signed version. |
| `service_term` | agreement, service | Scope of case data, fees and assigned provider. |
| `audit_event` | actor identity (system actor for verified automation), organization (when scoped) | Append-only actor, subject, correlation ID, action and time. Keep secrets and unnecessary private data out of the log. |
| `backup_manifest` | — | Encrypted snapshot identifiers, integrity metadata and restricted recovery custody. |
| `restore_rehearsal` | backup_manifest | Isolated target, actual recovery point/time and verification evidence. |

### Recruitment, CRM and international operations

| Relation | Parent or reference | Integrity and lifecycle |
| --- | --- | --- |
| `channel` | organization (or authorized central platform channel) | Verified integration binding and credential reference. |
| `campaign` | channel, organization | Source, approved purpose and spend scope. |
| `campaign_spend` | campaign | Dated amount and currency. |
| `contact` | organization | Consented communication identity. |
| `lead` | contact, campaign (optional), owner organization | Intake and authorized routing state. |
| `lead_assignment` | lead, membership | Dated history with a single current handling assignment. |
| `conversation` | contact, channel, lead | Sticky owner and takeover status. |
| `message` | conversation | Unique external event ID per provider/channel. |
| `follow_up` | conversation, membership | Due time, consent and delivery outcome. |
| `employer` | organization, agreement (when external) | Verified employer and jurisdiction. |
| `job_demand` | employer, organization | Employment terms, approved capacity and owner. |
| `overseas_vacancy` | job_demand | Public, approved subset and publication window. |
| `person` | — | Stable private person record. No account is provisioned by creation. |
| `candidate` | person, organization | Tenant-bound candidate record. |
| `client_binding` | candidate, identity | Verified personal link, revocable. |
| `workflow_version` | organization, country | Published immutable country/contract sequence. |
| `stage_definition` | workflow_version | Required/conditional applicability, ordering, evidence and approvals. |
| `recruitment_case` | candidate, job_demand, workflow_version, owner organization | Source agency can differ from case owner. |
| `case_stage` | recruitment_case, stage_definition, accountable organization and membership | Deadline, status, required approval and history. |
| `stage_event` | case_stage, actor identity | Immutable decision or transition. |
| `document` | owner organization, authorized subject | Private logical document. Use typed case, complaint, application or order association tables. |
| `document_version` | document | Immutable object key and integrity digest; evidence retention applies. |
| `stage_evidence` | case_stage, document_version | Immutable evidence link. |
| `processing_request` | recruitment_case, agreement, assigned processing organization, licensed agency organization | Owner and source stay independent of processing office. |
| `processing_assignment` | processing_request, membership | Officer, acceptance, deadlines and permission window. |
| `custody_transfer` | document, prior transfer, sending and receiving party | Signed handover/return chain. Lock current custody during transfer. |
| `custody_receipt` | custody_transfer, document_version, acknowledging identity | Immutable receipt. |
| `assessment` | case_stage, provider organization, policy_version | Medical, Takamol, visa, fingerprint or clearance verification; type-specific fields require explicit validators. |
| `placement` | recruitment_case, employer | Proposed position, contract and company handover. |
| `travel_leg` | booking, traveler | Confirmed itinerary leg with times, airports and tracking reference. |
| `departure` | recruitment_case, travel_leg | Applicable BMET/clearance and receiving preconditions. |
| `receiving_assignment` | recruitment_case, travel_leg, representative membership | Verified contact, expected pickup, accommodation and transport. |
| `receiving_event` | receiving_assignment, document_version | Actual receipt or exception. |
| `employment_check` | placement, verifier identity, document_version | Iqama, actual duty, joining, employer and contract-compliance outcome. |
| `support_case` | recruitment_case, membership | Post-arrival follow-up and deadline. |
| `complaint` | reporter identity or verified subject, owner organization | Confidential allegation and severity; separate complaint subject bindings. |
| `complaint_subject` | complaint, subject identity or organization | Determines conflicts, with typed party links. |
| `complaint_assignment` | complaint, reviewer membership | Independence and reassignment history. |
| `complaint_evidence` | complaint, document_version | Confidential private objects. |
| `case_complaint` | recruitment_case, complaint | Foreign organizations need explicit case agreement. |
| `complaint_resolution` | complaint, reviewer identity | Reason, appeal window and authorized compensation link. |
| `appeal` | complaint_resolution, appellant identity | Independent adjudication. |
| `closure_review` | recruitment_case, decision maker identity | Outcome, evidence and unresolved items; compensation is distinct from actual employment. |

### Commercial services, finance, workforce and intelligence

| Relation | Parent or reference | Integrity and lifecycle |
| --- | --- | --- |
| `service` | provider organization | Reusable market offering, approved terms and entitlements. |
| `quotation` | service, agreement, customer organization | Versioned prices, currency and expiry. |
| `service_order` | quotation, provider and customer organization | Accepted immutable terms and unique customer request ID. |
| `deliverable` | service_order, document_version (optional) | Submitted work or service evidence. |
| `order_acceptance` | deliverable, authorized client identity | Accept, return or dispute with reason. |
| `package` | service, provider organization | Versioned travel or pilgrimage package. |
| `booking` | service_order, package (optional) | Supplier, confirmation state and cancellation terms. |
| `traveler` | booking, person | Authorized traveler identity. |
| `ticket` | travel_leg, supplier organization | PNR, issuance, revisions, cancellation and refund events. |
| `pilgrimage_group` | package, verified operator organization | Travel period, hotel, transport and support. |
| `group_member` | pilgrimage_group, traveler | Verified eligibility and documents. |
| `accommodation` | booking, pilgrimage_group (optional) | Stay, room allocation and authorized supplier. |
| `policy_version` | owner organization, approving identity | Immutable effective policy and currency. Historical reference or proposed price never activates it. |
| `invoice` | organization, policy_version, agreement | Distinct invoice types for recruitment, subscription and partner settlement; typed obligation links. |
| `invoice_line` | invoice | Currency, exact decimal amount, obligation and due date. |
| `ledger_account` | organization | Ledger classification and currency. |
| `journal` | organization, policy_version, posting identity, reversed journal (optional) | Idempotent commitment with maker, independent checker, currency and reason. |
| `journal_line` | journal, ledger_account, invoice_line (optional) | Balanced entries per currency; no mutable posted rows. |
| `receipt` | journal | Confirmed payment evidence. |
| `reconciliation` | organization, independent reconciler identity | Statement and approved settlement scope. |
| `reconciliation_item` | reconciliation, journal_line | Reconciled amount and exception. |
| `compensation` | complaint_resolution, journal (on approval) | Separate resolution and financial settlement. |
| `designation` | organization | Configurable job title, independent from authority. |
| `staff_requisition` | organization, department, designation | Budget approval, headcount and reporting line. |
| `corporate_vacancy` | staff_requisition | Separate from overseas demand. |
| `application` | corporate_vacancy, person | Applicant data and withdrawal state. |
| `application_document` | application, document_version | Private CV, photo and qualifications. |
| `assessment_round` | application, interview panel identities | Schedule, scores and human recommendation. |
| `offer` | application, approving identity | Versioned offer, expiry, acceptance and appointment. |
| `employee` | organization, person, offer (when hired through portal) | Employment identity and lifecycle, separate from login. |
| `employment_assignment` | employee, department, designation, reporting employee | Dated duties, probation and transfers. |
| `employee_account_binding` | employee, identity | Independent approved provisioning and offboarding. |
| `shift` | department | Schedule and applicable policy. |
| `attendance` | employee, shift | Time record and correction decisions. |
| `leave_request` | employee, approving membership | Leave, overtime or authorized exception. |
| `pay_run` | organization, approved policy_version | Pay period and separated authorization. |
| `pay_item` | pay_run, employee, journal | Approved payroll entries. |
| `training_course` | organization | Curriculum and assessment policy. |
| `training_result` | training_course, employee | Assessment evidence and certification. |
| `performance_review` | employee, reviewer membership | Measured KPI, evaluation period and source. |
| `staff_task` | employment_assignment | Assignee, deadline, status and evidence. |
| `metric_definition` | organization or platform scope | Explicit source, denominator, exclusions and aggregation period. |
| `report_snapshot` | metric_definition, requester identity | Scope and timestamp; exports enforce current access. |
| `assistant_thread` | identity, organization (when scoped) | Private conversation history and retention. |
| `tool_request` | assistant_thread, actor identity, approval reference (when required) | Model lacks direct database credentials; authorization repeated by service. |
| `integration_binding` | organization or authorized platform scope | Provider, environment, secret reference, verified capability status. |
| `integration_job` | integration_binding, authorized request | Idempotent job, retry, consent and budget. |
| `outbox_event` | business transaction and integration binding | Write in the initiating transaction; perform approved effects after commit. |

## Tenant and transaction invariants

- Give tenant-owned records a composite unique key on organization and record ID. Child foreign keys include the owning organization. Where provider and owner are deliberately different, link the parties by an approved agreement and an explicit case/order assignment. Those links never alter case ownership.
- Bind document access to explicit parent foreign keys and a private storage object. Keep a version digest and retention metadata. Polymorphic display labels alone cannot authorize access. The same applies to governance payload targets and audit visibility.
- Store timestamps in UTC using time-zone-aware fields, plus the business time zone where local deadlines or payroll days matter. Store an immutable reference to the actual workflow, agreement or policy version used.
- Mark state transitions, custody, approvals, finance and audit as immutable event history for ordinary service actors. Use unique idempotency constraints, state preconditions, row locks and transaction-local audit writes. One active handover, bounded receiving assignment and non-negative capacity need concurrent transaction tests.
- Process execution of protected changes inside a transaction; validate current signers and distinct identities, immutable payload, MFA, effective authority and expiry. Mark proposals consumed once. Enforce independent finance and complaint review.
- Keep internal schemas and private storage restricted. RLS, restrictive grants, controlled projections and server-side services enforce the same identity, entitlement and row/field scope. Each migration specifies a recovery path and requires target verification.

## Module dependency map

The right column names domain contracts consumed at runtime. For a reciprocal relationship, publish a small stable interface or event. The arrows express business dependencies, not package imports or a migration sort order. Build identity/tenancy/permission/audit first, then add domain workflows and finally aggregates and optional integrations.

| Consumer | Contracts consumed |
| --- | --- |
| M01 Identity, Authentication & Security | M28 |
| M02 Executive Governance & Dual Approval | M01, M04, M28 |
| M03 Organization, Branch & Department | M01, M04, M28 |
| M04 User, Role, Permission & Delegation | M01, M03, M05, M28 |
| M05 Subscription, Licensing & Entitlements | M03, M28 |
| M06 Business Partners & Digital Agreements | M02, M03, M04, M28 |
| M07 Service Marketplace & Orders | M05, M06, M20, M22 |
| M08 Marketing, Advertising & Lead Distribution | M03, M04, M09, M26 |
| M09 CRM, WhatsApp & Communication | M01, M03, M04, M28 |
| M10 Employer, Job Demand & Recruitment | M03, M04, M11, M28 |
| M11 Candidate, Client Portal & Tracking | M01, M03, M04, M28 |
| M12 Passport, Documents & Custody | M04, M11, M14, M28 |
| M13 Medical, Takamol & Skill Training | M10, M11, M12, M20 |
| M14 Processing Office & Inter-Agency Operations | M03, M04, M06, M10 |
| M15 Visa, MOFA, Tasheer & Clearance | M10, M12, M14, M28 |
| M16 BMET, Ticket & Departure | M10, M15, M17, M23 |
| M17 Overseas Representatives & Airport Receiving | M03, M04, M10, M12 |
| M18 Company Handover, Iqama & Employment | M10, M12, M17, M28 |
| M19 Post-Arrival Support & Case Closure | M18, M20, M22, M28 |
| M20 Finance, Payments, Commission & Settlement | M03, M04, M06, M28 |
| M21 Human Capital Management, Talent Acquisition & HRMS | M01, M03, M04, M12, M20 |
| M22 Complaints, Compensation & Disputes | M01, M03, M04, M12, M28 |
| M23 Travel, Tours & Air Ticketing | M05, M06, M07, M20 |
| M24 Hajj & Umrah Management | M06, M07, M12, M20, M23 |
| M25 Branding, Website & Digital Services | M03, M06, M07, M28 |
| M26 Executive Reporting & Business Intelligence | M02, M04, M08, M10, M18, M20, M21 |
| M27 AI Assistant, Automation & Integrations | M01, M02, M04, M26, M28 |
| M28 Audit, Compliance, Backup & Recovery | M01, M04 |
