# PROBASH LINK GLOBAL final user acceptance

Baseline `ce72930`. Local UAT uses the existing [VS Code preview](http://localhost:5175). The [requirements matrix](REQUIREMENTS-MATRIX.md) and [approved acceptance criteria](ACCEPTANCE-TESTS.md) provide the business criteria and earlier engineering evidence. A local user decision applies to the observed journey, in the stated session and data environment.

## Local UAT checklist

| Order | Journey and acceptance observation | HIRU decision |
| --- | --- | --- |
| 1 | **Public website.** From Home, change the hero scene and open and close Explore. Follow Work permits through Saudi Arabia and Warehouse worker to filtered opportunities, then open a clearly labelled training opportunity from Home. Review the footer's Privacy link, Contact page and the directory's RL verification view. Review the navigation and layout on the current device. | **Accepted by HIRU for local UAT.** These paths opened in actual Chrome on the running preview. The browser exercised the hero selector and Escape dismissal and preserved the country and profession filters. Job and contact forms were viewed. |
| 2 | **Executive dashboards.** Open the [executive desk](http://localhost:5175/executive) in HIRU's existing DMD session. Review office and portfolio context, permissions, proposal visibility, learning and report navigation. Review the Founder desk in an independently authorized existing session. Use the isolated two-organization evidence for branches absent from the connected DMD portfolio. | **DMD accepted by HIRU for local UAT.** The portfolio showed one training organization. The report page opened and returned with that organization selected. The saved report and proposal lists were empty. Learning and Governance navigation reached their sections. **Founder walkthrough verified in a separate SRP INTERNATIONAL Chrome profile.** The existing session opened the Founder desk. Portfolio and report return retained the same training organization. Learning opened the lesson and exercise, and Governance showed an empty proposal queue. The owner's Founder acceptance decision remains open. |
| 3 | **Role-based workspaces.** Start at [My workspaces](http://localhost:5175/workspace). Follow the actor's authorized sidebar and actions through organization/branch administration, HR and staff, Finance, recruitment and client tracking, processing and providers, overseas representative and employer, service/travel/pilgrimage partners, and complaint investigation. Use existing isolated fixtures for ordinary roles and confirm their own case and actor boundaries. | **Executive scope observed in actual Chrome.** My workspaces showed no assigned organizations for both DMD and Founder. The DMD's own application and service-order pages displayed empty states. Existing isolated evidence covers the role workflows in the release checklist. Separate scoped sessions are required for ordinary-role acceptance. |
| 4 | **Complete workflow trials.** Follow the module bundles below in order. Record the original action, the next actor's view and the outcome through the existing test case. | **Existing isolated evidence mapped below.** The integrated release check exercised 13 rollback scenarios. A continuous case across independently authorized actors remains open. |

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

[Prior workspace and isolated workflow evidence](RELEASE-CHECKLIST.md#workspace-evidence) supports the modules above. Its registered acceptance results are retained. Separate Founder and ordinary-role decisions, an authorized multi-actor case, populated report reconciliation and independent governance decisions remain open for live UAT.

## Findings and decisions

HIRU accepted the local public and DMD executive walkthroughs. The National RL verification view opened with the official OEP handoff. Hosted National RL dataset acceptance remains separate. The Founder desk was verified in its separate existing Chrome profile. Real multi-actor workflow and ordinary-role verification still require the independently assigned sessions. Earlier isolated-role results remain evidence for their recorded environments.

- **UAT-EXEC-01 · Fixed and verified locally.** Returning from the Founder report to Operating overview scrolled the desktop executive sidebar out of view. The sidebar now stays below the top bar while the main content scrolls. On the same Founder route in Chrome, Governance was visible in the sidebar and opened directly from the scrolled position.

Record confirmed findings and decisions here using the affected journey, observed behavior and environment, expected outcome, decision and any verified fix.

## Hosted and production acceptance

- **Hosted acceptance** uses separately authorized existing sessions, verified provider/authority evidence and the approved recovery destination. See the [release checklist](RELEASE-CHECKLIST.md) for the named open gates. Local observations and isolated synthetic outcomes remain in the local checklist above.
- **Production acceptance** requires the exact approved destination and release decision. Current status is awaiting approval.
