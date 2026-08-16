# ParikshaChain — blockchain-based public fund tracking

A working prototype of a tamper-evident pipeline that follows a sanctioned government
infrastructure project from budget allocation to physical completion: permissioned ledger,
geotagged proof of work, milestone smart-contract payments, a public transparency portal
and a corruption-risk analytics layer.

Runs with **zero dependencies** — only Node.js 20+ is required.

```bash
node server/index.js      # or: npm start
# open http://localhost:4000
```

The demo network is seeded automatically on first run. PIN for every demo identity is `1234`.

| Surface | URL | Who uses it |
| --- | --- | --- |
| Transparency portal | `/` | Citizens (no sign-in) |
| Project ledger | `/project?id=PRJ-2026-0001` | Citizens |
| Government console | `/gov` | Centre, state, district, agency, contractors, suppliers, auditor |
| Field engineer app | `/field` | Junior engineers on site (mobile) |
| Auditor console | `/audit` | Independent auditors |

`npm run reset` rebuilds the seeded ledger from scratch.

## The five-minute demo

1. **Portal (`/`)** — three sanctioned projects with live risk scores. The park project is
   broadly well run (risk 40), the rural road is not (risk 100), the school is clean (15).
2. **Project ledger (`/project?id=PRJ-2026-0001`)** — the fund-flow diagram traces ₹10 Cr from
   the Consolidated Fund through the ministry, state department, district collectorate and the
   implementing agency down to contractors, a subcontractor and a cement supplier. Scroll to
   milestone 3: it has two geotagged uploads, one of which was captured **3.1 km from the site**,
   and the payment gate shows exactly which conditions are blocking release.
3. **Field app (`/field`)** — sign in as *Er. Meera Nair*, pick milestone 3, and sign the
   inspection. (Use *Simulate on-site capture* to upload fresh evidence first; the button exists
   because the demo does not physically run in Jaipur.)
4. **Government console (`/gov`)** — sign in as *Jaipur Municipal Corporation, Engineering Wing*.
   The payment panel now shows **all eight contract conditions passing** and offers to release
   ₹1.38 Cr against the contractor's invoice. Execute it and it is sealed into a new block.
5. **Auditor console (`/audit`)** — press **Silently inflate a contractor payment**. This edits a
   committed transaction directly in storage, exactly as an insider with database access would.
   Re-verification immediately reports the block, the transaction ID, a hash mismatch and an
   invalid signature. **Restore the ledger** puts it back.
   *Swap a site photograph* shows the same for evidence files: the chain still verifies, but the
   photograph no longer hashes to the value anchored on chain.

Compare with the road project (`PRJ-2026-0002`) to see the risk engine on a bad project:
payments released before inspection, a milestone paid with no geotagged proof at all, one invoice
reference billed twice, 85% of the package sublet through an intermediary, and a unit cost 48%
above the regional benchmark.

## How it works

### Permissioned ledger (`server/blockchain.js`)

There is no mining. Authorised validator nodes seal blocks, which is how Hyperledger Fabric or
Quorum style networks agree — the prototype models that with a single treasury validator node.

Every transaction carries: project ID, sender, receiver, amount, timestamp, previous transaction
hash **for that project**, the payload (purpose, milestone, invoice reference, GPS, document
hash) and an **Ed25519 digital signature** produced with the acting identity's private key.
Blocks carry the previous block hash, a Merkle root over their transaction hashes, the validator
ID and the validator's signature.

`Ledger.verify()` trusts nothing: it recomputes every block hash, Merkle root and transaction
hash from the stored data, re-checks every signature against the signer's public key, walks the
previous-hash chain from genesis, and confirms every fund movement was signed by the account it
debits. `GET /api/chain/verify` also re-hashes every evidence file on disk against the hash
anchored on chain.

### Identity and authorisation (`server/identity.js`)

Ten roles (central government, state department, district authority, implementing agency, field
engineer, contractor, subcontractor, supplier, auditor, citizen) each carry a permission set. Every
identity holds a real Ed25519 key pair and a key fingerprint shown in the UI. Actions are refused
at the API boundary when the role lacks the permission, and refused again at verification time if
a transaction was signed by anyone other than the payer.

### Milestone smart contract (`server/contracts.js`)

Funds are never released as a lump sum. A milestone payment executes only if **all** of these hold,
each evaluated against ledger-derived state at the moment of payment:

| Condition | Why it exists |
| --- | --- |
| Milestone not already settled | blocks duplicate payment |
| Previous milestones fully paid | enforces staged release (20/30/30/20) |
| Geotagged evidence inside the project geofence | proof the work exists, at the right place |
| Inspection signed by an authorised engineer | proof someone accountable looked at it |
| Verifier independent of the evidence uploader | separation of duties |
| Unpaid invoice on record, within the milestone ceiling | blocks inflated and re-billed invoices |
| Disbursing authority holds the funds on-chain | money cannot appear out of nowhere |
| Payment stays inside the sanctioned budget | blocks cost overrun by stealth |

Fund releases between offices have their own gate: money may only flow to a *lower*
administrative tier, and only if the sender's on-chain project balance covers it.

An official can force a blocked payment with an explicit override — and that override, plus the
list of conditions bypassed, is written into the payment transaction permanently. That is the
realistic design: the system does not pretend administrative discretion can be abolished, it makes
it undeniable. The road project in the seed data was settled this way twice.

### Geotagging and proof of work (`server/actions.js`, `public/js/field.js`)

Field uploads carry GPS coordinates, accuracy, capture time, device ID, an observation note and an
optional photograph. The photograph is hashed with SHA-256, stored on disk under its hash, and only
the hash goes on chain. Distance from the sanctioned site is computed with the haversine formula
and compared against the project geofence; captures outside it are still recorded (nothing is ever
deleted) but do not satisfy the payment gate and are flagged by the risk engine. Evidence types
cover photographs, drone survey and IoT sensor readings.

### Corruption-risk analytics (`server/analytics.js`)

Thirteen explainable rules produce a 0–100 score per project with a severity band: payment before
inspection, milestone paid without geotagged proof, evidence captured off-site, round-number
invoices, duplicate invoice references, pass-through contractors, subcontracting depth, the same
vendor concentrated across unrelated projects, unit cost above the regional benchmark, schedule
slippage, funds parked without disbursement, payment after a rejected inspection, and ledger
integrity failures.

In production these weights are the bootstrap labelling function for a model trained on audited
historical projects; the rules stay as the explainable layer, because an auditor has to be told
*why* a project was flagged, not just that a model disliked it.

## Layout

```
server/
  index.js          HTTP server, static files, evidence delivery
  api.js            REST routes, tamper demonstration, portfolio analytics
  blockchain.js     blocks, Merkle roots, signing, full-chain verification
  crypto-utils.js   canonical JSON, SHA-256, Ed25519 keys and signatures
  identity.js       roles, permissions, key pairs, session tokens
  contracts.js      milestone payment gate, fund release gate, geofence
  project-state.js  replays the chain into current project state
  actions.js        the write operations, each permission- and rule-checked
  analytics.js      corruption-risk rule engine
  seed.js           three demo projects with a realistic six-month history
  store.js          JSON persistence
public/             citizen portal, project ledger, gov console, field app, auditor console
data/state.json     the ledger and world state (regenerate with npm run reset)
data/evidence/      uploaded evidence files, named by their SHA-256 hash
```

## API

```
GET  /api/meta                          network, roles, transaction types
GET  /api/actors                        identity directory (public keys only)
POST /api/session/login                 { actorId, pin } -> signed session token
GET  /api/projects                      portfolio summary with risk scores
GET  /api/projects/:id                  full project view: flows, milestones, gates, ledger, risk
POST /api/projects                      sanction a project            (SANCTION_PROJECT)
POST /api/projects/:id/release          release funds downstream      (RELEASE_FUNDS)
POST /api/projects/:id/work-orders      award a work order            (AWARD_WORK_ORDER)
POST /api/projects/:id/evidence         upload geotagged evidence     (SUBMIT_EVIDENCE)
POST /api/projects/:id/verify           record an inspection          (VERIFY_MILESTONE)
POST /api/projects/:id/invoices         submit an itemised invoice    (SUBMIT_INVOICE)
POST /api/projects/:id/pay              authorise milestone payment   (AUTHORISE_PAYMENT)
POST /api/projects/:id/subcontract      record a subcontract          (AWARD_SUBCONTRACT)
POST /api/projects/:id/purchase         record a material purchase    (RECORD_PURCHASE)
POST /api/projects/:id/audit-notes      append an audit observation   (ADD_AUDIT_NOTE)
GET  /api/chain                         block explorer feed
GET  /api/chain/verify                  independent verification + evidence file re-hashing
POST /api/chain/tamper                  demonstration: edit history in storage
POST /api/chain/restore                 undo the demonstration
GET  /api/analytics                     portfolio risk, patterns, vendor concentration
POST /api/admin/reseed                  rebuild the demo network
```

A blocked write returns HTTP 422 with the full condition list, so the UI can show precisely which
rule refused the payment.

## What is real and what is simulated

**Real:** Ed25519 key pairs, digital signatures and signature verification; SHA-256 hashing,
Merkle roots and previous-hash chaining; full independent chain re-verification; document hash
anchoring for evidence files; role-based authorisation; the milestone and fund-release rule
engines; haversine geofencing; the risk rule engine.

**Simulated:** a single-node ledger with one validator instead of a multi-organisation Fabric or
Quorum network with real consensus; private keys held server-side instead of in smart cards or an
HSM; no bank rails — treasury references (PFMS, UTR) are recorded as data rather than fetched from
PFMS, state treasury or procurement systems; evidence photographs in the seed data are generated
placeholders; and the risk score is the rule ensemble described above rather than a trained model.

## Taking it to production

1. Move the ledger to Hyperledger Fabric with one organisation per stakeholder, the payment gate
   as chaincode, and private data collections for commercially sensitive invoice detail.
2. Issue identities from the existing government PKI, keep signing keys in smart cards or an HSM,
   and never let the application hold a private key.
3. Integrate with PFMS, state treasuries and the procurement platform so financial events are
   recorded from the authoritative source rather than typed in — the ledger should observe
   payments, not become a parallel payment system.
4. Harden the field app: offline capture queues, device attestation, camera-only capture with EXIF
   retention, and satellite or drone imagery cross-checks for large works.
5. Train the risk model on audited historical projects and publish per-project explanations
   alongside the score.
6. Publish the citizen portal as read-only over a separate replica, with personal and banking
   identifiers excluded by design — as in this prototype, only institutional identities appear.
# ngo-tracker
