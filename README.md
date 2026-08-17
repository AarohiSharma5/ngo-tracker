# SevaChain — NGO fund traceability network

A working prototype of a blockchain-based system for tracking NGO money end to end: from the
corporate CSR committee, foreign grant-maker or individual donor who gives it, through the NGO's
head office, state chapter and district field offices, to the implementing partners, vendors and
community groups who finally receive it — and, at every step, the proof that something was actually
delivered to real people.

Nothing here is mocked. There is a real hash-linked chain, real Ed25519 signatures, real geofencing
maths, real file hashing and a real rules engine. It runs on Node's standard library alone: no
dependencies, no build step, no external network.

```bash
npm start          # http://localhost:4000
npm run reset      # rebuild the demo ledger from scratch
```

## The problem

Money donated to an NGO passes through four or five hands before it reaches anyone. A donor sees a
photograph and an annual report; a corporate CSR committee sees a utilisation certificate; the
regulator sees a return filed a year later. None of them can see the actual chain of payments, and
none of them can tell whether the beneficiaries being billed for exist.

The leakage routes are well known to anyone who has audited this sector:

- money is drawn against beneficiary numbers far larger than the people actually served
- the same beneficiary list is recycled across several programmes
- "vendors" turn out to share a trustee or a registered address with the NGO itself
- foreign contribution is quietly passed on to another organisation, which FCRA prohibits
- administrative overheads drift past the statutory cap
- restricted grants are spent on things the donor never agreed to fund
- payments are released before anyone has visited the site

Every one of those is a pattern in the ledger. If the ledger is shared, signed and tamper-evident,
they stop being audit findings discovered two years later and become conditions that can be checked
before the money moves.

## What the prototype does

**A permissioned ledger shared by everyone involved.** Blocks are hash-linked with a Merkle root over
their transactions and signed by a validator node. Each transaction is separately signed by the
identity that authored it, and transactions are also chained per programme, so an entry cannot be
removed from a programme's history without breaking the link. Verification recomputes all of it from
the stored data.

**Digital identities with real key pairs.** Every actor — funder, head office, chapter, field office,
coordinator, monitor, partner, vendor, beneficiary group, auditor, regulator, donor — holds an
Ed25519 key pair and a role. Roles carry permissions and a position in the funding chain; money may
only ever move downwards.

**Geotagged proof of delivery.** Field staff capture GPS coordinates and photographs. Distance from
the programme area is computed with the haversine formula and the result is recorded on chain, so an
upload from the district office 5 km away is permanently marked as such. Photographs are hashed with
SHA-256 and only the hash is anchored, so swapping the file later is detectable.

**Beneficiary registers without publishing beneficiaries.** Only the SHA-256 hash of the register
goes on chain. That is enough to prove which list existed at the time and to catch the same list
being reused on another programme, without exposing a single name.

**Payment gates that actually block.** Before any money reaches a partner or vendor, twelve
conditions are re-evaluated against ledger-derived state. A payment can still be forced through, but
the override and the exact conditions bypassed are written into the transaction for ever.

**A risk engine, explained in plain language.** Twenty weighted rules produce a diversion-risk score
per programme with human-readable findings, because a donor or regulator has to be told *why* a
programme is flagged.

## Try it in five minutes

Every demo identity uses PIN `1234`.

1. **Portal** (`/`) — three programmes: a corporate CSR grant, a foreign FCRA grant and one funded by
   small public donations. Note the risk scores: 40, 100 and 15.
2. **A donor's trail** — open the girls' scholarship programme. The donations panel lists each
   contribution with its 80G receipt; the flow diagram shows those donations converging with the
   board's seed corpus and continuing all the way down to the SHG federation that received them.
3. **A payment that is blocked** — open the nutrition programme and scroll to milestone 3. The claim
   for ₹30.56 lakh is on record and the geotagged evidence is in, but two conditions fail because no
   independent monitor has verified the delivery. Try to pay it in the NGO console (sign in as
   **Ashadeep Jaipur Rural Field Office**) and the contract refuses.
4. **Unblock it properly** — in the field app sign in as **Kavita Bishnoi** and file a geotagged
   capture with a head count (use "simulate on-site capture"). Then sign in as **Sampark Monitoring &
   Evaluation Trust** and verify the delivery. Return to the console: the gate is green and the
   payment executes.
5. **Try the same thing dishonestly** — verify with the same identity that uploaded the evidence. The
   separation-of-duties condition fails and the payment stays blocked.
6. **Watch FCRA enforcement** — sign in as **Jeevan Sahara Sanstha** on the sanitation programme and
   try to sub-grant. The ledger refuses under FCRA §7 before the money moves.
7. **Audit console** (`/audit`) — the sanitation programme scores 100 with seventeen findings: ₹63
   lakh of foreign contribution passed to two other organisations, 18,000 beneficiaries billed
   against zero counted, a register copied byte-for-byte from another programme, overheads at 22.4%
   against a 20% cap, a ₹14 lakh vehicle bought outside the earmarks and paid in cash, a vendor
   registered at the field office's own address, a partner sharing a trustee with head office, and a
   claim reference billed twice.
8. **Tamper with it** — signed in as **S.R. Bhatia & Associates**, the statutory auditor, inflate a
   payment or swap a photograph, then re-run verification. The report names the exact transaction and
   the exact file.

## The three seeded programmes

| Programme | Funding | Committed | State |
| --- | --- | --- | --- |
| School Nutrition & Kitchen Garden, Chomu | Corporate CSR, 5% overhead cap | ₹2.47 Cr incl. ₹6.8 L from 3 donors | Well run. Milestone 3 live and awaiting verification |
| Rural Sanitation & Hygiene, Ramgarh | Foreign contribution (FCRA), 20% cap | ₹1.85 Cr | Every major leakage pattern, each forced past a failing gate |
| Girls' Scholarship & Digital Literacy, Bassi | Public donations, 15% cap | ₹18.6 L — ₹14.6 L from 4 donors plus a ₹4 L corpus | Clean and early. Clearest donor-to-beneficiary trail |

## Conditions checked before money moves

On programme expenditure (`expenditureGate`):

| Condition | What it prevents |
| --- | --- |
| Milestone not already settled | Paying twice for the same phase |
| Previous milestones settled | Skipping ahead to draw a later tranche |
| Geotagged evidence from inside the programme area | Paying for work nobody visited |
| Verified by an independent monitor | Self-certification |
| Verifier independent of whoever filed the evidence | One person filing and approving their own proof |
| Beneficiary numbers backed by a verified head count | Ghost beneficiaries |
| Unpaid claim on record, within the tranche ceiling | Payments with no bill, or above the agreed amount |
| Spend inside the donor's earmarked purposes | Diversion of a restricted grant |
| Overhead within the cap | Overheads eating the programme |
| Permitted under the foreign contribution rules | FCRA §7 breaches |
| Disbursing office holds the funds | Spending money that was never received |
| Inside the committed funding | Overspending the grant |

On transfers between organisations (`transferGate`): direction of travel, positive amount and
sufficient balance. When a funder releases a further tranche, three more apply — a utilisation
certificate for every settled milestone, at least 70% absorption of what was already released, and
the correct designated account (the FCRA account for foreign contribution). A tranche tied to a
specific milestone also requires that milestone to have been verified on the ground.

## Risk rules

| Rule | Weight | Rule | Weight |
| --- | --- | --- | --- |
| Ledger tampered with | 40 | Pass-through partner | 20 |
| Foreign contribution passed onward | 35 | Cost per beneficiary above benchmark | 20 |
| Payment before verification | 30 | Milestone paid after a rejection | 20 |
| Ghost beneficiaries | 30 | High cash spending | 15 |
| Beneficiary register reused | 25 | Evidence captured away from the area | 15 |
| Milestone settled without field proof | 25 | Settled tranche with no certificate | 15 |
| Overhead above the cap | 25 | Same vendor across many programmes | 15 |
| Spending outside the earmarks | 25 | Suspiciously round claim amounts | 10 |
| Related-party vendor | 25 | Repeated milestone delays | 10 |
| Duplicate claim reference | 25 | Funds parked without reaching the field | 10 |

Related-party detection compares a payee's trustees, PAN and registered address against the NGO's own
governance record, while deliberately ignoring the NGO's chapters and field offices, which share
those details legitimately because they are one legal entity.

## Architecture

```
server/
  blockchain.js      Blocks, Merkle roots, per-programme transaction chaining, verification
  crypto-utils.js    SHA-256, Ed25519 keys, canonical JSON, Merkle root
  identity.js        Roles, permissions, funding-chain tiers, governance records, sessions
  contracts.js       expenditureGate, transferGate, geofencing, FCRA checks
  programme-state.js Replays a programme's ledger into current state
  analytics.js       Nineteen risk rules, vendor / register / related-party indexes
  actions.js         Permission-checked writes; the only place that appends to the chain
  api.js             REST surface, tamper demonstration, portfolio analytics
  seed.js            Three programmes with a realistic multi-month history
public/
  index.html         Donor and public portal
  programme.html     One programme: flow, milestones, gates, donations, compliance, ledger
  gov.html           NGO operations console, panels chosen by the signed-in role
  field.html         Field app: GPS capture, head count, register hash, verification
  audit.html         Audit and compliance console, block explorer, tamper demonstration
```

Money is only ever counted once. Programme expenditure and direct beneficiary transfers count as
utilisation; onward procurement and sub-grants by a partner are shown in the flow diagram but not
double-counted, since the ledger already counted them when they left the NGO.

## API

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/meta` | Network, roles, transaction types, funding types |
| GET | `/api/actors` | Every identity with its public key and role |
| POST | `/api/session/login` | Sign in as an identity and receive a session token |
| GET | `/api/programmes` | Portfolio summary with risk scores |
| POST | `/api/programmes` | Commit a grant and open a programme ledger |
| GET | `/api/programmes/:id` | Full state: milestones, gates, flows, donations, risk |
| POST | `/api/programmes/:id/donate` | Donate as a member of the public |
| POST | `/api/programmes/:id/transfer` | Grant tranche or internal transfer |
| POST | `/api/programmes/:id/partners` | Engage an implementing partner or vendor |
| POST | `/api/programmes/:id/evidence` | File geotagged field evidence |
| POST | `/api/programmes/:id/verify` | Record a verification outcome |
| POST | `/api/programmes/:id/claims` | Submit a utilisation claim |
| POST | `/api/programmes/:id/pay` | Release programme expenditure through the gate |
| POST | `/api/programmes/:id/sub-grant` | Pass funds to another organisation |
| POST | `/api/programmes/:id/procurement` | Record onward procurement |
| POST | `/api/programmes/:id/utilisation-certificate` | Certify a tranche to the funder |
| POST | `/api/programmes/:id/audit-notes` | Append an auditor or regulator observation |
| GET | `/api/chain`, `/api/chain/verify` | Block explorer and independent verification |
| POST | `/api/chain/tamper`, `/api/chain/restore` | Tamper demonstration |
| GET | `/api/analytics` | Network-wide risk, patterns and payee concentration |

## Real versus simulated

**Real:** the hash chain and Merkle roots; Ed25519 signing and verification of every transaction and
block; per-programme transaction chaining; canonical JSON so hashes are deterministic; SHA-256
file hashing and integrity re-checking; haversine geofencing; beneficiary-register hashing; all
contract conditions; all risk rules; role-based permissions; session tokens.

**Simulated for the prototype:** a single validator node stands in for a multi-organisation consensus
network (Fabric or Quorum in a real deployment); keys live in the state file rather than in an HSM or
a CA-issued certificate; bank transfers are ledger entries rather than NPCI or FCRA account
instructions; field photographs are generated SVGs rather than camera captures; and the risk weights
are hand-tuned rather than learned — in production these rules become the labelling function for a
model trained on audited historical grants, with the rules retained as the explainable layer.

**Deliberately not built:** donor KYC and 80G certificate generation, Darpan and FCRA registry
integration, statutory report generation (FC-4, CSR-2), and a mobile app. All are integration work
rather than anything that changes the design.
