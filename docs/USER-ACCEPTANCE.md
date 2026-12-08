# PROBASH LINK GLOBAL final user acceptance

Baseline `ce72930`. Local UAT uses the existing [VS Code preview](http://localhost:5175). The [requirements matrix](REQUIREMENTS-MATRIX.md) and [approved acceptance criteria](ACCEPTANCE-TESTS.md) provide the business criteria and earlier engineering evidence. A local user decision applies to the observed journey, in the stated session and data environment.

## Local UAT checklist

| Order | Journey and acceptance observation | HIRU decision |
| --- | --- | --- |
| 1 | **Public website.** From Home, change the hero scene and open and close Explore. Follow Work permits through Saudi Arabia and Warehouse worker to filtered opportunities, then open a clearly labelled training opportunity from Home. Review the footer's Privacy link, Contact page and the directory's RL verification view. Review the navigation and layout on the current device. | **Accepted by HIRU for local UAT.** These paths opened in actual Chrome on the running preview. The browser exercised the hero selector and Escape dismissal and preserved the country and profession filters. Job and contact forms were viewed. |
| 2 | **Executive dashboards.** Open the [executive desk](http://localhost:5175/executive) in HIRU's existing DMD session. Review office and portfolio context, permissions, proposal visibility, learning and report navigation. Review the Founder desk in an independently authorized existing session. Use the isolated two-organization evidence for branches absent from the connected DMD portfolio. | **DMD accepted by HIRU for local UAT.** The portfolio showed one training organization. The report page opened and returned with that organization selected. The saved report and proposal lists were empty. Learning and Governance navigation reached their sections. **Founder accepted by HIRU for local UAT.** The walkthrough used the existing Founder session in a separate SRP INTERNATIONAL Chrome profile. Portfolio and report return retained the same training organization. Learning opened the lesson and exercise, and Governance showed an empty proposal queue. |
| 3 | **Role-based workspaces.** Start at [My workspaces](http://localhost:5175/workspace). Follow the actor's authorized sidebar and actions through organization/branch administration, HR and staff, Finance, recruitment and client tracking, processing and providers, overseas representative and employer, service/travel/pilgrimage partners, and complaint investigation. Use existing isolated fixtures for ordinary roles and confirm their own case and actor boundaries. | **Executive scope observed in actual Chrome.** My workspaces showed no assigned organizations for both DMD and Founder. The DMD's own application and service-order pages displayed empty states. The Founder also opened Order dispute review, Custody recovery and Processing agreements. All three review queues were empty. Existing isolated evidence covers the role workflows in the release checklist. Independently scoped ordinary-role acceptance is **Pending**. |
| 4 | **Complete workflow trials.** Follow the module bundles below in order. Record the original action, the next actor's view and the outcome through the existing test case. | **Existing isolated evidence mapped below.** The integrated release check exercised 13 rollback scenarios. A continuous case across independently authorized actors is **Pending**. |

### Modules and end-to-end outcomes

| Order | Approved modules | What the user should observe |
| --- | --- | --- |
| A | M01–M05 · Identity, governance, organizations, permissions, subscriptions | Open the appropriate workspace from an existing verified session. Follow the organization and role decision to bounded access, then verify what the permitted user sees when an entitlement changes. |
| B | M06–M09 · Agreements, orders, campaigns, CRM | Follow the test agreement to a consented enquiry, correct tenant/handler, service quote and authorized acceptance or escalation. |
| C | M10–M12 · Employer demand, applicant portal, documents and custody | Follow published demand to an application, owner-visible tracking and protected document or custody history. |
| D | M13–M19 · Assessments, processing, clearance, departure, receiving, employment and closure | Follow the same synthetic case through recorded medical payment and assessment, evidence approvals, visa/clearance, ticket and departure, assigned airport receiving and employment verification. Review permitted closure and exception or complaint behavior. |
| E | M20–M22 · Finance, HRMS, complaints | Follow separate posting and reconciliation, an employee action under its own scope, and an independent complaint or appeal outcome. |
| F | M23–M25 · Travel, pilgrimage, brand and digital services | Follow approved ticket change or cancellation with consent and reconciliation, a pilgrimage service, and a digital-delivery decision against the approved terms. Review domain branding using its available fixture evidence. |
| G | M26–M28 · Reporting, assistant, audit and recovery | Compare a saved synthetic report with its source and export, use an approved assistant command with its confirmation step, and match each action to its audit or recovery evidence. |

[Prior workspace and isolated workflow evidence](RELEASE-CHECKLIST.md#workspace-evidence) supports the modules above. Its registered acceptance results are retained. Independently scoped ordinary-role sessions, an authorized multi-actor case, populated report reconciliation and independent governance decisions remain open for live UAT.

## Findings and decisions

HIRU accepted the local Public, DMD and Founder walkthroughs. The National RL verification view opened with the official OEP handoff. The Founder review queues opened on the existing local preview using the separate Founder profile. Their empty states establish access to the review surfaces. Earlier isolated-role and rollback results remain evidence for their recorded environments.

- **UAT-EXEC-01 · Fixed and verified locally.** Returning from the Founder report to Operating overview scrolled the desktop executive sidebar out of view. The sidebar now stays below the top bar while the main content scrolls. On the same Founder route in Chrome, Governance was visible in the sidebar and opened directly from the scrolled position.

## Final pending acceptance gates

| Gate | Final status and dependency |
| --- | --- |
| Live roles and private Storage | **Pending.** Separate existing verified ordinary QA owners and their synthetic applications are required for two-way Storage and version history isolation (M12-04/D08). Independently authorized staff, applicant, processor and representative sessions are needed for scoped role acceptance and one continuous authorized case (including M04-05, M11-05, M14-04, M17-04, M18-04, M21-08, M22-05 and D13). |
| Live governance, Finance and recovery | **Pending.** An authorized two-person decision and recovery rehearsal, a populated executive report with independent Finance reconciliation, and authorized backup and restore evidence remain open (M02-04, M02-05, M20-08, M26-04/D11 and M28-04). |
| Hosted dependencies and approvals | **Pending.** The [release checklist](RELEASE-CHECKLIST.md) and [requirements matrix](REQUIREMENTS-MATRIX.md) retain the itemized legal, security, DNS, device, email and provider acceptance gates. |
| Production | **Pending approval.** The exact release commit, approved Preview and production destinations, and mandatory release evidence require separate owner sign-off. |

The local UAT cycle is closed at the extent supported by the available sessions. The engineering acceptance baseline remains 133/165 (80.61%). The [single remaining approval and evidence list](REQUIREMENTS-MATRIX.md#consolidated-approvals-and-acceptance-inputs) maps all 32 open criteria to shared verification bundles.
