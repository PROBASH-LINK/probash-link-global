# Business rules · 04 December 2026

## Historical Saudi pre-departure rules

**Verified in V1 source.** The scope is the Saudi Pre-Departure Hub price book saudi-hub-20261127, with medical order configuration medical-local-2. The recorded fixed conversion for this book is BDT 125 per USD. It is a historical contract input. Global adoption and current official or provider tariffs need verification. Keep these figures outside the live catalogue and preserve the accepted price version on each order.

| Service and unit | Historical public rule in BDT | Collection and refund |
| --- | --- | --- |
| Medical per passport | Wafid slip USD 10 = 1,250, centre estimate 8,500, service 3,000 normal or 5,000 premium. Totals 12,750 and 14,750. | Only the slip is required upfront. Pay the centre at the centre. The service fee may be paid now or later on the same order. An unfit result refunds the paid service fee in full. The official and centre fees stay with the providers. |
| Takamol per passport | Official USD 85 = 10,625. Service 3,000 choice slip, 8,000 normal or 14,000 premium. Normal and premium include training and mock test. | Official fee upfront, service fee at booking. Failure leaves the official fee non-refundable. Retest booking is separate. |
| Police clearance per passport | Service 1,000 plus an unverified official fee. Public scope covers the police certificate. | Official fee upfront, service fee at application. The historical official fee was non-refundable. |
| MOFA attestation per document | Service 3,000 normal or 5,000 premium plus the applicable official fee, amount unverified. | Official fee upfront, service fee at submission. The historical official fee was non-refundable. |
| Pre-departure pack per passport | 10,000, with no official fee in this book. | Collect at booking. Cancellation before the session starts qualifies for a full refund. |

**Internal agency channel.** The same version records prepaid all-inclusive totals of BDT 20,000 medical, 25,000 Takamol, 10,000 police clearance, 10,000 MOFA per document and 10,000 pre-departure pack. Own passengers and contracted B2B cases share this channel in the reference. Keep internal terms behind contract-scoped access. Medical unfit returns the agency service share. Internal police clearance includes the attestation chain and courier. The earlier medical master plan proposed a BDT 20,000 general package with different component estimates. The later public medical offer uses the tiers above.

Sources in Original V1: src/lib/saudi-hub/price-book.ts, src/lib/saudi-hub/pricing.ts, src/lib/medical/customer-order.ts, docs/medical/master-plan-v1.md.

## Case and ledger safeguards

| Status | Evidence and rule |
| --- | --- |
| Verified in reference | Original V1 src/lib/okala-visa/medical-validity.ts uses 58 calendar days followed by 28. The final date remains valid through that date, using Asia/Dhaka for today. Bind this rule to the reviewed country, workflow version and evidence. Other countries and current official validity need verification. |
| Verified in reference | Original V1 docs/medical/master-plan-v1.md allows one payable per successfully verified collection task for the agreed fee up to BDT 500. A correction hold blocks outstanding settlement. The cap applies to the partner task. Keep it separate from customer pricing. |
| Verified in reference | Original V1 src/lib/medical-payments/model.ts parses BDT into integer poisha and records awaiting_proof, pending and completed states. A proof submission or payment choice alone cannot post a receipt. Correlate verified evidence, currency, amount, organization and order. Repeated confirmation must reuse the original receipt. |
| Verified in reference | Original V1 src/components/ayman-finance/MasterPolicyEditor.tsx defines medical, base-payment and delivery staff installments. The native Ayman finance migration 20261119034000_native_finance_core.sql uses collections strictly greater than the configured threshold for the base-payment installment. These are agency staff commission terms. The reference supplies no universal candidate installment schedule. |
| Verified in reference | Rose Way CLIENT_VISA_PAYMENT_MODULE_V7167_BN.md calculates visa due as recorded total less approved payments. Pending requests are separate. |
| Proposed for Global | Store version, currency, tenant, contract, effective date and approval evidence for financial terms. Record payment, approval, posting, correction and reconciliation separately. Append reversals with the original entry relationship. |
| Proposed for Global | Keep passport ownership, physical custody, assigned processor and employment evidence separate. A transfer must record both parties, timestamp, evidence and receipt. Successful closure requires employment verification, applicable evidence, reconciliation and clearance of critical complaints. |
| Needs Verification | Applicable signed agreements, platform appointment authorities, current tariffs and official conditions, candidate installment milestones, refund timelines, deductions, compensation authority, statutory retention, employer commitments and each country's stage ordering. |

Visa price configuration, medical fitness and employment verification must each identify the authorized decision maker. Development fixtures and external integrations have separate acceptance records.