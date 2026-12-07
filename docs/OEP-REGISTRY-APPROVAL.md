# OEP licence registry approval and operation

## Source finding · 8 December 2026

The [OEP Agency List](https://www.oep.gov.bd/agencies) displayed 2,866 entries and seven columns including its row number, licence number, registered name, address, published office phone, status and validity date. [RAIMS](https://raims.oep.gov.bd/agencies) exposes a separate public view. A documented public API, dataset-specific reuse terms and a permissible automated refresh rate were not established. Bangladesh's [open-data FAQ](https://data.gov.bd/faqs) directs reusers to confirm terms for each dataset. The live page was reviewed read-only as three Original RL checks and two name lookups.

| Original record | OEP finding | Resolution required |
| --- | --- | --- |
| AL ISLAH · RL-1628 | OEP shows RL1628, Active through 12 December 2027. The registered name is styled differently. OEP lists Shantinagar/Paltan while Original lists Khilkhet. | Confirm the GLOBAL organization ID, current registered office and the published office contact against the OEP row before approving changes. |
| SRP · RL-33 | OEP presents RL0033, Active through 31 December 2028. OEP lists VIP Road/Nayapaltan while Original lists Khilkhet. | Preserve OEP's zero-padded identifier. Confirm the GLOBAL ID, registered address and office contact. |
| Thawabet · RL-1439 | OEP shows RL1439, Active through 21 February 2029. OEP lists Vatara while Original lists Purana Paltan. | Confirm the GLOBAL ID and resolve the address and office-contact differences with the record owner. |
| Mahmuda Global | Original has no RL number. The available OEP list returned no exact match for MAHMUDA. | Obtain the exact registered recruiting identity and RL, or confirm the non-recruiting provider classification. |
| AYMAN TOURS & TRAVELS | Original has no RL number. The available OEP list returned no exact match for AYMAN TOURS. | Confirm the travel-provider legal classification and registration with its own authority. Obtain an RL only if a separately verified recruiting entity exists. |

Published office numbers were present in the three OEP rows. Use the live row and the approved partner mapping when confirming the appropriate office contact. The registry renders only the public office-phone field when it resembles a phone listing. An anomalous field such as an email remains confined to the source snapshot. Original logos and other business information remain in the separate [reference inventory](reference-inventory/README.md).

## Draft for approval

- **Source authority.** Confirm with BMET/OEP whether GLOBAL may retain and publicly reproduce these agency fields, including office contacts, and how to attribute the source. Ask for the documented API or an approved export format, permitted frequency, throttling and withdrawal procedure. Until confirmation, use the official link and an empty public registry. Review dates and proposed fields separately from worker records.
- **Manual ingest.** After approval, the authorized operator provides a complete reviewed snapshot with source URL, UTC retrieval time, declared row count, approval reference, and one row per RL. Each row uses string fields rl, sourceId, name, address, phone, status and validityText, plus ISO validThrough or null when explicitly absent. Preserve the source row identifier and raw display strings. The operator joins fields only within the government dataset. The code does not create organizations, roles or memberships.
- **Refresh and failure handling.** Propose a daily off-peak Asia/Dhaka pull after API/reuse approval. The current refresh is manual. Use the authorized source and provide its timestamp and declared row count. Review duplicates, validity conflicts, a large unexpected count drop or a format change before importing. Each accepted snapshot is immutable and older timestamp submissions are rejected. Failed retrieval or a rejected import leaves the last accepted snapshot available. The UI flags snapshots older than 36 hours. Keep the public OEP verification link available. If automated access is approved, honor source limits and Retry-After and avoid repeated retries during errors.
- **Partner classification.** For each partner, record its GLOBAL ID, legal identity, verified RL if applicable, distinct provider type, authorized logo, publication permissions and signed scope of service. A processing office, travel provider or business partner needs its own lawful responsibility and agreement. Preserve the existing partition between authority evidence and operational access. These are approval drafts.
- **Dev change.** Migration 087 has a separate approval boundary for the exact GLOBAL dev project. The schema stores isolated snapshots and change history. Only a privileged operator can invoke the importer. Browser callers get the limited current projection. Enable hosted reads only after dev migration, approved data availability and separate release authorization.

## Local commands

Run in GLOBAL's VS Code Integrated PowerShell. The script rejects databases outside GLOBAL's isolated local cluster.

```powershell
node scripts/oep-registry.mjs --apply-local-schema
node scripts/oep-registry.mjs --import-local .local/oep-approved-snapshot.json
```

Do not put provider exports, credentials or contact records into Git. The preview remains available with the government source link before the first authorized import.
