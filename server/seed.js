import * as actions from './actions.js';
import { createActor } from './identity.js';
import { db } from './store.js';

const CRORE = 10000000;
const LAKH = 100000;

/**
 * Stand-in for a real field photograph. Generating an SVG keeps the repository
 * free of binary blobs while still exercising the full pipeline: the file is
 * hashed, stored, and its hash is anchored on-chain.
 */
function sitePhoto(caption, subject, gps, when, tint = '#1f6f4a') {
  // SVG is XML: an unescaped ampersand would make the file unrenderable.
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="420" viewBox="0 0 640 420">
  <rect width="640" height="420" fill="#dfe6e2"/>
  <rect y="250" width="640" height="170" fill="${tint}" opacity="0.35"/>
  <rect y="300" width="640" height="120" fill="${tint}" opacity="0.55"/>
  <circle cx="540" cy="80" r="42" fill="#f4c542" opacity="0.8"/>
  <text x="28" y="60" font-family="Helvetica, Arial" font-size="30" font-weight="700" fill="#123">${esc(subject)}</text>
  <text x="28" y="96" font-family="Helvetica, Arial" font-size="19" fill="#2b4">${esc(caption)}</text>
  <text x="28" y="382" font-family="Courier, monospace" font-size="17" fill="#fff">GPS ${gps.lat.toFixed(5)}, ${gps.lng.toFixed(5)}</text>
  <text x="28" y="406" font-family="Courier, monospace" font-size="15" fill="#eee">${esc(when)}  ·  field-app capture</text>
</svg>`;
  return { name: `${subject.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.svg`, base64: Buffer.from(svg).toString('base64') };
}

function at(iso) {
  actions.setClock(iso);
}

const HO_ADDRESS = 'C-14 Tilak Marg, Jaipur 302005';
const ALWAR_ADDRESS = 'Plot 7, Gandhi Chowk, Alwar 301001';

export function seed() {
  const A = {};
  const add = (key, config) => {
    A[key] = db.addActor(createActor(config));
  };

  add('validator', {
    id: 'NODE-SEVA-JPR',
    name: 'SevaChain Validator Node, Jaipur',
    role: 'VALIDATOR',
    org: 'Network operations',
    isValidator: true,
  });

  /* ----------------------------- who funds ----------------------------- */

  add('csr', {
    id: 'FND-ARAVALLI-CSR',
    name: 'Aravalli Cements Ltd — CSR Committee',
    role: 'CSR_FUNDER',
    org: 'CIN L26943RJ1994PLC008812 · CSR-1 registered',
    governance: { pan: 'AAACA1234C', registeredAddress: 'Aravalli House, Bhilwara', trustees: [] },
  });
  add('foreign', {
    id: 'FND-NORDIC-AID',
    name: 'Nordic Aid Foundation, Oslo',
    role: 'INSTITUTIONAL_FUNDER',
    org: 'Foreign grant-maker · org.nr 918 442 771',
    governance: { pan: null, registeredAddress: 'Storgata 12, Oslo', trustees: [] },
  });
  add('corpus', {
    id: 'FND-ASHADEEP-CORPUS',
    name: 'Ashadeep Corpus & Public Appeal Fund',
    role: 'INSTITUTIONAL_FUNDER',
    org: 'Own corpus, seeded by the board',
  });

  add('donorPriya', { id: 'DNR-PRIYA-MENON', name: 'Priya Menon', role: 'DONOR', org: 'Individual donor, Bengaluru' });
  add('donorRahul', { id: 'DNR-RAHUL-IYER', name: 'Rahul Iyer', role: 'DONOR', org: 'Individual donor, Pune' });
  add('donorShilpa', { id: 'DNR-SHILPA-RAO', name: 'Shilpa Rao', role: 'DONOR', org: 'Individual donor, Hyderabad' });
  add('donorAnon', { id: 'DNR-A-4471', name: 'Donor A-4471', role: 'DONOR', org: 'Individual donor (anonymity requested)' });

  /* --------------------------- the NGO itself --------------------------- */

  // Head office, state chapter and field offices are one legal entity, which
  // is exactly why FCRA lets money move between them but not to a partner.
  const ngoGovernance = {
    registration: 'NITI Darpan RJ/2011/0043921 · 12A · 80G · FCRA 231650088',
    pan: 'AAATA5566B',
    registeredAddress: HO_ADDRESS,
    trustees: ['Meenakshi Sharma', 'Ramesh Bansal', 'Farid Khan'],
  };

  add('ho', {
    id: 'NGO-ASHADEEP-HO',
    name: 'Ashadeep Foundation — Head Office',
    role: 'NGO_HEAD_OFFICE',
    org: 'Jaipur',
    district: 'Jaipur',
    governance: ngoGovernance,
    accounts: {
      programmeAccount: 'HDFC Bank ••4471 (programme account)',
      fcraDesignated: 'SBI New Delhi Main Branch ••0092 (FCRA designated)',
    },
  });
  add('chapter', {
    id: 'NGO-ASHADEEP-RJ',
    name: 'Ashadeep Rajasthan State Chapter',
    role: 'REGIONAL_CHAPTER',
    org: 'Ashadeep Foundation',
    district: 'Jaipur',
    governance: { ...ngoGovernance, registeredAddress: 'B-9 Sahkar Marg, Jaipur' },
    accounts: { programmeAccount: 'HDFC Bank ••8820 (state chapter)' },
  });
  add('fieldJaipur', {
    id: 'NGO-ASHADEEP-JAIPUR',
    name: 'Ashadeep Jaipur Rural Field Office',
    role: 'FIELD_OFFICE',
    org: 'Ashadeep Foundation',
    district: 'Jaipur',
    governance: { ...ngoGovernance, registeredAddress: 'Ward 4, Chomu, Jaipur' },
    accounts: { programmeAccount: 'HDFC Bank ••3311 (Jaipur field)' },
  });
  add('fieldAlwar', {
    id: 'NGO-ASHADEEP-ALWAR',
    name: 'Ashadeep Alwar Field Office',
    role: 'FIELD_OFFICE',
    org: 'Ashadeep Foundation',
    district: 'Alwar',
    governance: { ...ngoGovernance, registeredAddress: ALWAR_ADDRESS },
    accounts: { programmeAccount: 'HDFC Bank ••5540 (Alwar field)' },
  });

  add('coordKavita', {
    id: 'STF-KAVITA-BISHNOI',
    name: 'Kavita Bishnoi',
    role: 'FIELD_COORDINATOR',
    org: 'Ashadeep Jaipur Rural',
    district: 'Jaipur',
  });
  add('coordImran', {
    id: 'STF-IMRAN-QURESHI',
    name: 'Imran Qureshi',
    role: 'FIELD_COORDINATOR',
    org: 'Ashadeep Foundation',
    district: 'Jaipur',
  });

  /* ------------------------- who checks the work ------------------------ */

  add('monitorSampark', {
    id: 'MON-SAMPARK-TRUST',
    name: 'Sampark Monitoring & Evaluation Trust',
    role: 'INDEPENDENT_MONITOR',
    org: 'Third-party monitoring agency',
  });
  add('monitorAnita', {
    id: 'MON-DR-ANITA-VERMA',
    name: 'Dr. Anita Verma',
    role: 'INDEPENDENT_MONITOR',
    org: 'Empanelled evaluator',
  });
  add('auditor', {
    id: 'AUD-SRB-ASSOCIATES',
    name: 'S.R. Bhatia & Associates',
    role: 'AUDITOR',
    org: 'ICAI FRN 004417C',
  });
  add('regulator', {
    id: 'REG-FCRA-CELL',
    name: 'FCRA Monitoring Cell',
    role: 'REGULATOR',
    org: 'Ministry of Home Affairs',
  });

  /* ------------------------ who delivers the work ----------------------- */

  add('partnerGramin', {
    id: 'PTR-GRAMIN-VIKAS',
    name: 'Gramin Vikas Samiti, Jaipur Rural',
    role: 'IMPLEMENTING_PARTNER',
    org: 'Darpan RJ/2015/0089114 · 12A',
    governance: { registration: 'Darpan RJ/2015/0089114', pan: 'AABTG8891K', registeredAddress: 'Village Chomu, Jaipur', trustees: ['Lakshmi Devi', 'Om Prakash Saini'] },
  });
  add('partnerJeevan', {
    id: 'PTR-JEEVAN-SAHARA',
    name: 'Jeevan Sahara Sanstha, Alwar',
    role: 'IMPLEMENTING_PARTNER',
    org: 'Darpan RJ/2018/0121904',
    governance: { registration: 'Darpan RJ/2018/0121904', pan: 'AAETJ4410F', registeredAddress: 'Ramgarh Road, Alwar', trustees: ['Nirmal Yadav'] },
  });
  // Shares a trustee with the head office: the classic related-party route.
  add('partnerSunrise', {
    id: 'PTR-SUNRISE-SEVA',
    name: 'Sunrise Seva Samiti',
    role: 'IMPLEMENTING_PARTNER',
    org: 'Darpan RJ/2023/0198332',
    governance: { registration: 'Darpan RJ/2023/0198332', pan: 'AAFTS2290Q', registeredAddress: 'Plot 19, Alwar', trustees: ['Ramesh Bansal', 'Sunita Bansal'] },
  });

  add('vendorFood', {
    id: 'VND-ANNAPURNA-FOODS',
    name: 'Annapurna Foods & Grains',
    role: 'VENDOR',
    org: 'GSTIN 08AABCA4471N1Z8',
    governance: { pan: 'AABCA4471N', registeredAddress: 'Grain Market, Chomu', trustees: [] },
  });
  add('vendorKitchen', {
    id: 'VND-KITCHEN-WORKS',
    name: 'Rajasthan Kitchen Works',
    role: 'VENDOR',
    org: 'GSTIN 08AAGCR7712L1Z4',
    governance: { pan: 'AAGCR7712L', registeredAddress: 'RIICO Area, Jaipur', trustees: [] },
  });
  // Registered at the Alwar field office's own address.
  add('vendorSwachh', {
    id: 'VND-SWACHH-SUPPLIES',
    name: 'Swachh Sanitation Supplies',
    role: 'VENDOR',
    org: 'GSTIN 08AAJCS9021M1Z6',
    governance: { pan: 'AAJCS9021M', registeredAddress: ALWAR_ADDRESS, trustees: [] },
  });
  add('vendorMotors', {
    id: 'VND-MARU-MOTORS',
    name: 'Marudhar Motors',
    role: 'VENDOR',
    org: 'GSTIN 08AACCM1180J1Z2',
    governance: { pan: 'AACCM1180J', registeredAddress: 'MI Road, Jaipur', trustees: [] },
  });
  add('vendorTech', {
    id: 'VND-TECH-SETU',
    name: 'TechSetu Digital Labs',
    role: 'VENDOR',
    org: 'GSTIN 08AAECT6650P1Z9',
    governance: { pan: 'AAECT6650P', registeredAddress: 'Malviya Nagar, Jaipur', trustees: [] },
  });
  add('vendorAdmin', {
    id: 'VND-MARUDHAR-SERVICES',
    name: 'Marudhar Office Services (rent, audit, payroll)',
    role: 'VENDOR',
    org: 'GSTIN 08AAFFM3320B1Z7',
    governance: { pan: 'AAFFM3320B', registeredAddress: 'Ashok Nagar, Jaipur', trustees: [] },
  });

  add('smcChomu', {
    id: 'BEN-SMC-CHOMU',
    name: 'School Management Committee, Chomu Cluster',
    role: 'BENEFICIARY_GROUP',
    org: '40 government schools',
    district: 'Jaipur',
  });
  add('shgBassi', {
    id: 'BEN-SHG-BASSI',
    name: 'Saheli SHG Federation, Bassi',
    role: 'BENEFICIARY_GROUP',
    org: '22 self-help groups',
    district: 'Jaipur',
  });

  seedNutrition(A);
  seedSanitation(A);
  seedScholarship(A);

  actions.setClock(null);
  db.save();
}

/* ========================================================================
 * Programme 1 — corporate CSR grant, well run, currently mid-delivery.
 * This is the programme the live demo drives: milestone 3 has field evidence
 * waiting for an independent monitor, and a claim waiting for payment.
 * ===================================================================== */
function seedNutrition(A) {
  const site = { lat: 27.1669, lng: 75.7229, geofenceMeters: 2500, address: 'Chomu block, Jaipur Rural, Rajasthan' };

  at('2026-04-06T10:15:00.000Z');
  const { programme } = actions.commitGrant(A.csr, {
    name: 'School Nutrition & Kitchen Garden Programme',
    theme: 'Nutrition & child health',
    description:
      'Daily hot cooked meals, smokeless kitchens and kitchen gardens across 40 government schools in Chomu block, co-funded by a corporate CSR grant and public donations.',
    grantAmount: 2.4 * CRORE,
    fundingType: 'CSR',
    grantee: A.ho.id,
    grantAgreementRef: 'CSR/ARV/2026-27/014',
    site,
    targetBeneficiaries: 12400,
    benchmarkCostPerBeneficiary: 1900,
    earmarks: ['Nutrition supplies', 'Kitchen infrastructure', 'Training & mobilisation', 'Monitoring & evaluation'],
    plannedStart: '2026-04-15',
    plannedEnd: '2026-10-30',
    milestonePlan: [
      { name: 'Baseline survey, school onboarding & starter nutrition kits', percentage: 20, plannedDate: '2026-05-20', deliverable: '40 schools onboarded, 12,400 children profiled' },
      { name: 'Smokeless kitchens & storage in 40 schools', percentage: 30, plannedDate: '2026-07-05', deliverable: '40 kitchens commissioned with water filtration' },
      { name: 'Six months of daily hot cooked meals', percentage: 35, plannedDate: '2026-08-05', deliverable: '1.42 lakh meal-days served' },
      { name: 'Impact assessment, audit & handover', percentage: 15, plannedDate: '2026-10-30', deliverable: 'Endline study and handover to SMCs' },
    ],
  });
  const P = programme.id;
  const [ms1, ms2, ms3] = programme.milestones.map((m) => m.id);

  // Retail donors top up the corporate grant. Each donation is its own
  // transaction, so a donor can later be shown exactly where their money went.
  at('2026-04-09T06:40:00.000Z');
  actions.donate(A.donorPriya, { programmeId: P, amount: 2.5 * LAKH, message: 'For the kitchen gardens.' });
  at('2026-04-12T15:05:00.000Z');
  actions.donate(A.donorRahul, { programmeId: P, amount: 85000 });
  at('2026-04-20T09:20:00.000Z');
  actions.donate(A.donorAnon, { programmeId: P, amount: 3.45 * LAKH, anonymous: true, message: 'Please do not publish my name.' });

  at('2026-04-10T11:00:00.000Z');
  actions.transferFunds(A.csr, { programmeId: P, to: A.ho.id, amount: 60 * LAKH, purpose: 'First tranche against CSR agreement CSR/ARV/2026-27/014' });
  at('2026-04-14T08:30:00.000Z');
  actions.transferFunds(A.ho, { programmeId: P, to: A.chapter.id, amount: 62 * LAKH, purpose: 'Grant tranche 1 plus public donations to state chapter' });
  at('2026-04-17T07:50:00.000Z');
  actions.transferFunds(A.chapter, { programmeId: P, to: A.fieldJaipur.id, amount: 58 * LAKH, purpose: 'Operating float for Chomu block delivery' });

  at('2026-04-22T09:00:00.000Z');
  actions.engagePartner(A.fieldJaipur, { programmeId: P, partner: A.partnerGramin.id, scope: 'Community mobilisation, baseline survey and cook training', value: 40 * LAKH, agreementRef: 'MOU/ASH-GVS/2026/07' });
  actions.engagePartner(A.fieldJaipur, { programmeId: P, partner: A.vendorFood.id, scope: 'Supply of dry rations and daily hot cooked meals', value: 1.1 * CRORE, agreementRef: 'WO/ASH-ANN/2026/11' });
  actions.engagePartner(A.fieldJaipur, { programmeId: P, partner: A.vendorKitchen.id, scope: 'Smokeless chulhas, storage racks and water filtration', value: 52 * LAKH, agreementRef: 'WO/ASH-RKW/2026/12' });

  /* -- Milestone 1 -- */
  at('2026-05-14T05:35:00.000Z');
  actions.submitEvidence(A.coordKavita, {
    programmeId: P,
    milestoneId: ms1,
    kind: 'PHOTO',
    note: 'Enrolment camp at GUPS Chomu: 12,180 children profiled across 40 schools.',
    gps: { lat: 27.16712, lng: 75.72331, accuracy: 6 },
    beneficiariesCounted: 12180,
    beneficiaryRegister: 'chomu-cluster-40-schools-child-register-2026-v1',
    photo: sitePhoto('Enrolment and height-weight camp', 'Baseline survey', { lat: 27.16712, lng: 75.72331 }, '14 May 2026, 11:05'),
    capturedAt: '2026-05-14T05:35:00.000Z',
  });
  at('2026-05-15T06:10:00.000Z');
  actions.submitEvidence(A.coordKavita, {
    programmeId: P,
    milestoneId: ms1,
    kind: 'DOCUMENT',
    note: 'Signed onboarding consent from all 40 school management committees.',
    gps: { lat: 27.16655, lng: 75.72208, accuracy: 8 },
    beneficiariesCounted: 12180,
    photo: sitePhoto('SMC consent register, 40 schools', 'School onboarding', { lat: 27.16655, lng: 75.72208 }, '15 May 2026, 11:40', '#2b5f8a'),
    capturedAt: '2026-05-15T06:10:00.000Z',
  });
  at('2026-05-18T07:20:00.000Z');
  actions.verifyDelivery(A.monitorSampark, {
    programmeId: P,
    milestoneId: ms1,
    remarks: 'Verified 6 of 40 schools by random sample. Registers tally with the head count.',
    beneficiariesConfirmed: 12180,
  });

  at('2026-05-19T10:00:00.000Z');
  actions.submitClaim(A.partnerGramin, {
    programmeId: P,
    milestoneId: ms1,
    claimRef: 'GVS/2026/041',
    category: 'Training & mobilisation',
    beneficiariesClaimed: 12180,
    items: [
      { description: 'Household baseline survey', qty: 4850, rate: 118, unit: 'household' },
      { description: 'School onboarding workshops', qty: 40, rate: 21400, unit: 'school' },
      { description: 'Community mobilisation camps', qty: 26, rate: 18600, unit: 'camp' },
    ],
  });
  at('2026-05-21T11:15:00.000Z');
  actions.releaseExpenditure(A.fieldJaipur, { programmeId: P, milestoneId: ms1, claimRef: 'GVS/2026/041' });

  at('2026-05-20T12:30:00.000Z');
  actions.submitClaim(A.vendorFood, {
    programmeId: P,
    milestoneId: ms1,
    claimRef: 'ANN/2026/0338',
    category: 'Nutrition supplies',
    beneficiariesClaimed: 12180,
    gstin: '08AABCA4471N1Z8',
    items: [{ description: 'Starter dry ration kits (rice, dal, fortified oil)', qty: 12400, rate: 218, unit: 'kit' }],
  });
  at('2026-05-22T09:40:00.000Z');
  actions.releaseExpenditure(A.fieldJaipur, { programmeId: P, milestoneId: ms1, claimRef: 'ANN/2026/0338' });

  at('2026-05-28T06:00:00.000Z');
  actions.submitUtilisationCertificate(A.ho, {
    programmeId: P,
    milestoneId: ms1,
    certificateRef: 'UC/ASH/CSR/2026/01',
    remarks: 'Certified by the finance controller and countersigned by the statutory auditor.',
  });

  /* -- Milestone 2 -- */
  at('2026-06-02T10:00:00.000Z');
  actions.transferFunds(A.csr, { programmeId: P, to: A.ho.id, amount: 84 * LAKH, purpose: 'Second tranche released against certified utilisation of tranche 1' });
  at('2026-06-05T08:15:00.000Z');
  actions.transferFunds(A.ho, { programmeId: P, to: A.chapter.id, amount: 84 * LAKH, purpose: 'Tranche 2 to state chapter' });
  at('2026-06-08T07:30:00.000Z');
  actions.transferFunds(A.chapter, { programmeId: P, to: A.fieldJaipur.id, amount: 86 * LAKH, purpose: 'Kitchen infrastructure phase' });

  at('2026-06-28T05:50:00.000Z');
  actions.submitEvidence(A.coordKavita, {
    programmeId: P,
    milestoneId: ms2,
    kind: 'PHOTO',
    note: 'Smokeless chulha and storage rack commissioned at GUPS Govindpura.',
    gps: { lat: 27.16901, lng: 75.72517, accuracy: 5 },
    beneficiariesCounted: 12240,
    photo: sitePhoto('Kitchen 31 of 40 commissioned', 'Kitchen infrastructure', { lat: 27.16901, lng: 75.72517 }, '28 Jun 2026, 11:20', '#a8641f'),
    capturedAt: '2026-06-28T05:50:00.000Z',
  });
  at('2026-06-29T04:20:00.000Z');
  actions.submitEvidence(A.coordKavita, {
    programmeId: P,
    milestoneId: ms2,
    kind: 'IOT',
    note: 'Cold-chain logger in the central store: 4.1 °C over a 14-day window, within tolerance.',
    gps: { lat: 27.16588, lng: 75.72104, accuracy: 4 },
    beneficiariesCounted: 12240,
    capturedAt: '2026-06-29T04:20:00.000Z',
  });
  at('2026-06-30T09:00:00.000Z');
  actions.verifyDelivery(A.monitorSampark, {
    programmeId: P,
    milestoneId: ms2,
    remarks: '38 of 40 kitchens fully commissioned; the remaining two carried into the next phase with retention held.',
    beneficiariesConfirmed: 12240,
  });

  at('2026-07-01T06:00:00.000Z');
  actions.submitClaim(A.vendorKitchen, {
    programmeId: P,
    milestoneId: ms2,
    claimRef: 'RKW/2026/0912',
    category: 'Kitchen infrastructure',
    gstin: '08AAGCR7712L1Z4',
    items: [
      { description: 'Smokeless chulha units', qty: 40, rate: 68400, unit: 'unit' },
      { description: 'Stainless steel storage racks', qty: 120, rate: 7850, unit: 'rack' },
      { description: 'Water filtration units', qty: 40, rate: 24600, unit: 'unit' },
    ],
  });
  at('2026-07-02T07:10:00.000Z');
  actions.releaseExpenditure(A.fieldJaipur, { programmeId: P, milestoneId: ms2, claimRef: 'RKW/2026/0912' });

  at('2026-07-02T10:00:00.000Z');
  actions.submitClaim(A.partnerGramin, {
    programmeId: P,
    milestoneId: ms2,
    claimRef: 'GVS/2026/058',
    category: 'Training & mobilisation',
    items: [
      { description: 'Cook and helper food-safety training', qty: 96, rate: 6200, unit: 'person' },
      { description: 'School hygiene sessions', qty: 40, rate: 8400, unit: 'school' },
    ],
  });
  at('2026-07-03T06:45:00.000Z');
  actions.releaseExpenditure(A.fieldJaipur, { programmeId: P, milestoneId: ms2, claimRef: 'GVS/2026/058' });

  // A direct transfer to the community body that runs the kitchen gardens.
  at('2026-07-03T08:00:00.000Z');
  actions.submitClaim(A.smcChomu, {
    programmeId: P,
    milestoneId: ms2,
    claimRef: 'SMC/CHOMU/2026/03',
    category: 'Kitchen infrastructure',
    items: [{ description: 'Kitchen garden inputs, seeds and drip kits for 40 schools', qty: 40, rate: 8000, unit: 'school' }],
  });
  at('2026-07-04T05:30:00.000Z');
  actions.releaseExpenditure(A.fieldJaipur, { programmeId: P, milestoneId: ms2, claimRef: 'SMC/CHOMU/2026/03' });

  at('2026-07-04T09:00:00.000Z');
  actions.submitClaim(A.vendorAdmin, {
    programmeId: P,
    milestoneId: ms2,
    claimRef: 'MOS/2026/119',
    category: 'Administration',
    items: [
      { description: 'Programme office rent and utilities (Apr–Jun)', qty: 3, rate: 42000, unit: 'month' },
      { description: 'Payroll processing and statutory filings', qty: 1, rate: 54000, unit: 'quarter' },
    ],
  });
  at('2026-07-05T06:20:00.000Z');
  actions.releaseExpenditure(A.fieldJaipur, { programmeId: P, milestoneId: ms2, claimRef: 'MOS/2026/119' });

  at('2026-07-08T05:00:00.000Z');
  actions.submitUtilisationCertificate(A.ho, {
    programmeId: P,
    milestoneId: ms2,
    certificateRef: 'UC/ASH/CSR/2026/02',
    remarks: 'Kitchen assets tagged and entered in the fixed asset register.',
  });

  // The partner buys supplements onward: visible as a second-level flow.
  at('2026-07-12T07:00:00.000Z');
  actions.recordProcurement(A.partnerGramin, {
    programmeId: P,
    to: A.vendorFood.id,
    item: 'Micronutrient supplements for anaemia screening cohort',
    qty: 3500,
    unitRate: 110,
    category: 'Nutrition supplies',
    invoiceRef: 'ANN/2026/0401',
  });

  /* -- Milestone 3: live, awaiting verification and payment -- */
  at('2026-08-06T05:15:00.000Z');
  actions.submitEvidence(A.coordKavita, {
    programmeId: P,
    milestoneId: ms3,
    kind: 'PHOTO',
    note: 'Meal service at GUPS Chomu, day 118 of the meal calendar.',
    gps: { lat: 27.16744, lng: 75.72402, accuracy: 5 },
    beneficiariesCounted: 11860,
    beneficiaryRegister: 'chomu-meal-attendance-register-aug-2026',
    photo: sitePhoto('Day 118 · 11,860 children served', 'Daily meal service', { lat: 27.16744, lng: 75.72402 }, '6 Aug 2026, 10:45'),
    capturedAt: '2026-08-06T05:15:00.000Z',
  });
  // Uploaded from the partner's office in Jaipur city, not from the schools.
  at('2026-08-09T11:40:00.000Z');
  actions.submitEvidence(A.partnerGramin, {
    programmeId: P,
    milestoneId: ms3,
    kind: 'DOCUMENT',
    note: 'Consolidated meal-day registers for July, compiled at the district office.',
    gps: { lat: 27.13120, lng: 75.75880, accuracy: 22 },
    photo: sitePhoto('Register compilation (off-site)', 'Meal registers', { lat: 27.1312, lng: 75.7588 }, '9 Aug 2026, 17:10', '#7a4b8c'),
    capturedAt: '2026-08-09T11:40:00.000Z',
  });

  at('2026-08-12T06:00:00.000Z');
  actions.submitClaim(A.vendorFood, {
    programmeId: P,
    milestoneId: ms3,
    claimRef: 'ANN/2026/0455',
    category: 'Nutrition supplies',
    beneficiariesClaimed: 11900,
    gstin: '08AABCA4471N1Z8',
    items: [{ description: 'Hot cooked meals served (meal-days)', qty: 142800, rate: 21.4, unit: 'meal-day' }],
  });
  at('2026-08-12T06:30:00.000Z');
  actions.submitClaim(A.vendorAdmin, {
    programmeId: P,
    milestoneId: ms3,
    claimRef: 'MOS/2026/144',
    category: 'Administration',
    items: [
      { description: 'Programme office rent and utilities (Jul–Sep)', qty: 3, rate: 42000, unit: 'month' },
      { description: 'Statutory audit fee apportioned to this programme', qty: 1, rate: 94000, unit: 'audit' },
    ],
  });

  at('2026-08-14T08:00:00.000Z');
  actions.addAuditNote(A.auditor, {
    programmeId: P,
    severity: 'OBSERVATION',
    note: 'July registers were compiled away from the schools. Advised that consolidation be done on site or accompanied by dated attendance photographs.',
  });
}

/* ========================================================================
 * Programme 2 — foreign contribution, badly run. Every major NGO leakage
 * pattern is present, and each one was forced through against a failing
 * compliance gate, which is what makes them provable after the fact.
 * ===================================================================== */
function seedSanitation(A) {
  const site = { lat: 27.3674, lng: 76.62, geofenceMeters: 3000, address: 'Ramgarh block, Alwar, Rajasthan' };

  at('2026-03-02T09:00:00.000Z');
  const { programme } = actions.commitGrant(A.foreign, {
    name: 'Rural Sanitation & Hygiene Drive',
    theme: 'Water, sanitation & hygiene',
    description:
      'Twin-pit toilets, soak pits and a hygiene behaviour-change campaign across 60 villages of Ramgarh block, financed by a foreign contribution received in the designated FCRA account.',
    grantAmount: 1.85 * CRORE,
    fundingType: 'FOREIGN_FCRA',
    grantee: A.ho.id,
    grantAgreementRef: 'NAF/IN/2026/WASH-11',
    site,
    targetBeneficiaries: 18000,
    benchmarkCostPerBeneficiary: 720,
    earmarks: ['Sanitation infrastructure', 'Hygiene promotion', 'Water quality testing'],
    plannedStart: '2026-03-15',
    plannedEnd: '2026-10-20',
    milestonePlan: [
      { name: 'Village mobilisation & baseline sanitation survey', percentage: 20, plannedDate: '2026-05-10', deliverable: '60 villages surveyed' },
      { name: 'Twin-pit toilet & soak-pit construction', percentage: 40, plannedDate: '2026-07-15', deliverable: '620 household units' },
      { name: 'Hygiene behaviour-change campaign', percentage: 25, plannedDate: '2026-08-10', deliverable: '240 village sessions' },
      { name: 'Endline survey, water testing & handover', percentage: 15, plannedDate: '2026-10-20', deliverable: 'Endline report and ODF verification' },
    ],
  });
  const P = programme.id;
  const [ms1, ms2, ms3] = programme.milestones.map((m) => m.id);

  at('2026-03-11T10:20:00.000Z');
  actions.transferFunds(A.foreign, { programmeId: P, to: A.ho.id, amount: 1.3 * CRORE, purpose: 'First disbursement into the designated FCRA account' });
  at('2026-03-16T07:00:00.000Z');
  actions.transferFunds(A.ho, { programmeId: P, to: A.chapter.id, amount: 1.25 * CRORE, purpose: 'Allocation to state chapter' });
  at('2026-03-20T06:30:00.000Z');
  actions.transferFunds(A.chapter, { programmeId: P, to: A.fieldAlwar.id, amount: 1.2 * CRORE, purpose: 'Alwar field office operating account' });

  at('2026-03-25T08:00:00.000Z');
  actions.engagePartner(A.fieldAlwar, { programmeId: P, partner: A.vendorSwachh.id, scope: 'Supply and installation of twin-pit sanitation units', value: 60 * LAKH, agreementRef: 'WO/ASH-SSS/2026/03', dueDiligence: 'Waived by field office' });

  /* -- Milestone 1: paid with no field evidence at all -- */
  at('2026-05-06T09:30:00.000Z');
  actions.submitClaim(A.partnerJeevan, {
    programmeId: P,
    milestoneId: ms1,
    claimRef: 'JSS/26/0044',
    category: 'Sanitation infrastructure',
    beneficiariesClaimed: 18000,
    items: [{ description: 'Village mobilisation and baseline survey, 60 villages', qty: 1, rate: 3500000, unit: 'lump sum' }],
  });
  at('2026-05-07T11:00:00.000Z');
  actions.releaseExpenditure(A.fieldAlwar, {
    programmeId: P,
    milestoneId: ms1,
    claimRef: 'JSS/26/0044',
    override: true,
  });

  // Foreign contribution passed straight on to a third organisation, which
  // then keeps 80% of it: prohibited by FCRA §7 and forced through anyway.
  at('2026-05-12T10:15:00.000Z');
  actions.subGrant(A.partnerJeevan, {
    programmeId: P,
    to: A.partnerSunrise.id,
    amount: 28 * LAKH,
    scope: 'Village-level implementation support',
    agreementRef: 'SUB/JSS-SSS/2026/02',
    override: true,
  });

  /* -- Milestone 2: off-site evidence, recycled register, duplicate claim -- */
  at('2026-07-18T12:05:00.000Z');
  actions.submitEvidence(A.partnerJeevan, {
    programmeId: P,
    milestoneId: ms2,
    kind: 'PHOTO',
    note: 'Toilet construction progress, submitted from the partner office.',
    gps: { lat: 27.4602, lng: 76.5218, accuracy: 40 },
    beneficiariesCounted: 3900,
    // The same register that was filed on the Chomu nutrition programme.
    beneficiaryRegister: 'chomu-cluster-40-schools-child-register-2026-v1',
    photo: sitePhoto('Progress photograph (unlocated)', 'Toilet construction', { lat: 27.4602, lng: 76.5218 }, '18 Jul 2026, 17:35', '#8a6a2b'),
    capturedAt: '2026-07-18T12:05:00.000Z',
  });

  at('2026-07-20T08:40:00.000Z');
  actions.submitClaim(A.vendorSwachh, {
    programmeId: P,
    milestoneId: ms2,
    // Same reference number as the claim already settled on milestone 1.
    claimRef: 'JSS/26/0044',
    category: 'Sanitation infrastructure',
    beneficiariesClaimed: 15600,
    gstin: '08AAJCS9021M1Z6',
    items: [
      { description: 'Twin-pit toilet units', qty: 380, rate: 6480, unit: 'unit' },
      { description: 'Soak pits', qty: 34, rate: 28000, unit: 'unit' },
    ],
  });
  at('2026-07-22T09:10:00.000Z');
  actions.releaseExpenditure(A.fieldAlwar, { programmeId: P, milestoneId: ms2, claimRef: 'JSS/26/0044', override: true });

  at('2026-07-26T07:00:00.000Z');
  actions.submitClaim(A.vendorAdmin, {
    programmeId: P,
    milestoneId: ms2,
    claimRef: 'MOS/2026/126',
    category: 'Administration',
    items: [
      { description: 'Head office management charge', qty: 1, rate: 1800000, unit: 'lump sum' },
      { description: 'Consultancy and coordination retainers', qty: 6, rate: 100000, unit: 'month' },
    ],
  });
  at('2026-07-27T06:20:00.000Z');
  actions.releaseExpenditure(A.fieldAlwar, { programmeId: P, milestoneId: ms2, claimRef: 'MOS/2026/126', override: true });

  // Not among the purposes the grant was given for, and paid in cash.
  at('2026-07-30T10:00:00.000Z');
  actions.submitClaim(A.vendorMotors, {
    programmeId: P,
    milestoneId: ms2,
    claimRef: 'MM/2026/0071',
    category: 'Vehicle purchase',
    items: [{ description: 'Utility vehicle for programme use', qty: 1, rate: 1400000, unit: 'vehicle' }],
  });
  at('2026-07-31T11:30:00.000Z');
  actions.releaseExpenditure(A.fieldAlwar, { programmeId: P, milestoneId: ms2, claimRef: 'MM/2026/0071', mode: 'CASH', override: true });

  /* -- Milestone 3: monitor visits and finds nothing on the ground -- */
  at('2026-08-11T06:45:00.000Z');
  actions.submitEvidence(A.monitorAnita, {
    programmeId: P,
    milestoneId: ms3,
    kind: 'PHOTO',
    note: 'Spot visit to 4 villages listed as campaign sites. No sessions held, no IEC material present.',
    gps: { lat: 27.36802, lng: 76.62144, accuracy: 6 },
    beneficiariesCounted: 0,
    photo: sitePhoto('No campaign activity found', 'Spot verification', { lat: 27.36802, lng: 76.62144 }, '11 Aug 2026, 12:15', '#8c2b2b'),
    capturedAt: '2026-08-11T06:45:00.000Z',
  });
  at('2026-08-11T09:00:00.000Z');
  actions.verifyDelivery(A.monitorAnita, {
    programmeId: P,
    milestoneId: ms3,
    decision: 'REJECTED',
    remarks: 'Campaign claimed in 60 villages could not be corroborated in any of the 4 villages sampled. Recommend suspension of further disbursement.',
    beneficiariesConfirmed: 0,
  });

  at('2026-08-13T07:30:00.000Z');
  actions.addAuditNote(A.auditor, {
    programmeId: P,
    severity: 'SERIOUS',
    note: 'Management charge of ₹26 lakh booked against a foreign contribution takes administrative expenditure past the statutory ceiling. Supporting records for the mobilisation lump sum were not produced.',
  });
  at('2026-08-14T05:45:00.000Z');
  actions.addAuditNote(A.regulator, {
    programmeId: P,
    severity: 'SERIOUS',
    note: 'Onward transfer of foreign contribution to Sunrise Seva Samiti contravenes Section 7 of the FCRA, 2010. Explanation called for within 30 days.',
  });
}

/* ========================================================================
 * Programme 3 — funded almost entirely by small public donations. Early,
 * clean, and the clearest illustration of a single donor's money being
 * followed all the way to a beneficiary group.
 * ===================================================================== */
function seedScholarship(A) {
  const site = { lat: 26.8302, lng: 76.0451, geofenceMeters: 1200, address: 'Bassi block, Jaipur, Rajasthan' };

  at('2026-07-28T06:00:00.000Z');
  const { programme } = actions.commitGrant(A.corpus, {
    name: "Girls' Scholarship & Digital Literacy Initiative",
    theme: 'Education & gender equity',
    description:
      'Scholarships, a shared digital lab and teacher stipends for 300 girls in Bassi block who would otherwise drop out after class 8. Funded by small public donations against a board-seeded corpus.',
    grantAmount: 4 * LAKH,
    plannedBudget: 18.6 * LAKH,
    fundingType: 'PUBLIC_DONATIONS',
    grantee: A.ho.id,
    grantAgreementRef: 'BOARD/ASH/2026/APPEAL-03',
    site,
    targetBeneficiaries: 300,
    benchmarkCostPerBeneficiary: 6500,
    earmarks: ['Scholarships', 'Digital equipment', 'Teacher stipends', 'Community outreach'],
    plannedStart: '2026-08-01',
    plannedEnd: '2027-03-15',
    milestonePlan: [
      { name: 'Enrolment, baseline & consent', percentage: 25, plannedDate: '2026-09-05', deliverable: '300 girls enrolled with guardian consent' },
      { name: 'Digital lab setup & tablet distribution', percentage: 35, plannedDate: '2026-11-10', deliverable: 'Shared lab plus 120 tablets' },
      { name: 'Two-term scholarship disbursement', percentage: 25, plannedDate: '2027-01-20', deliverable: 'Direct transfers to 300 guardians' },
      { name: 'Endline assessment & social audit', percentage: 15, plannedDate: '2027-03-15', deliverable: 'Retention study and village social audit' },
    ],
  });
  const P = programme.id;
  const [ms1] = programme.milestones.map((m) => m.id);

  at('2026-07-29T04:30:00.000Z');
  actions.transferFunds(A.corpus, { programmeId: P, to: A.ho.id, amount: 4 * LAKH, purpose: 'Board-seeded corpus contribution to open the appeal' });

  at('2026-07-30T13:10:00.000Z');
  actions.donate(A.donorPriya, { programmeId: P, amount: 3.5 * LAKH, message: 'Sponsoring as many girls as this covers.' });
  at('2026-08-01T05:45:00.000Z');
  actions.donate(A.donorAnon, { programmeId: P, amount: 5 * LAKH, anonymous: true });
  at('2026-08-02T16:20:00.000Z');
  actions.donate(A.donorShilpa, { programmeId: P, amount: 2.25 * LAKH, message: 'In memory of my grandmother, who never went to school.' });
  at('2026-08-03T08:05:00.000Z');
  actions.donate(A.donorRahul, { programmeId: P, amount: 1.85 * LAKH });
  at('2026-08-05T19:40:00.000Z');
  actions.donate(A.donorPriya, { programmeId: P, amount: 2 * LAKH, message: 'Second instalment as promised.' });

  at('2026-08-06T06:00:00.000Z');
  actions.transferFunds(A.ho, { programmeId: P, to: A.chapter.id, amount: 18 * LAKH, purpose: 'Appeal proceeds to state chapter' });
  at('2026-08-07T05:20:00.000Z');
  actions.transferFunds(A.chapter, { programmeId: P, to: A.fieldJaipur.id, amount: 17.5 * LAKH, purpose: 'Bassi block delivery float' });

  at('2026-08-07T09:00:00.000Z');
  actions.engagePartner(A.fieldJaipur, { programmeId: P, partner: A.partnerGramin.id, scope: 'Enrolment drives, guardian counselling and retention tracking', value: 6 * LAKH, agreementRef: 'MOU/ASH-GVS/2026/19' });
  actions.engagePartner(A.fieldJaipur, { programmeId: P, partner: A.vendorTech.id, scope: 'Digital lab build-out and 120 tablets', value: 6.4 * LAKH, agreementRef: 'WO/ASH-TSD/2026/04' });

  at('2026-08-08T05:10:00.000Z');
  actions.submitEvidence(A.coordImran, {
    programmeId: P,
    milestoneId: ms1,
    kind: 'PHOTO',
    note: 'Enrolment camp at GGSS Bassi: 296 girls enrolled with guardian consent on record.',
    gps: { lat: 26.83067, lng: 76.04588, accuracy: 7 },
    beneficiariesCounted: 296,
    beneficiaryRegister: 'bassi-girls-scholarship-enrolment-2026-v1',
    photo: sitePhoto('296 of 300 girls enrolled', 'Enrolment camp', { lat: 26.83067, lng: 76.04588 }, '8 Aug 2026, 10:40', '#2b5f8a'),
    capturedAt: '2026-08-08T05:10:00.000Z',
  });
  at('2026-08-09T07:30:00.000Z');
  actions.verifyDelivery(A.monitorAnita, {
    programmeId: P,
    milestoneId: ms1,
    remarks: 'Guardian consent forms checked for 40 randomly selected girls. All present and dated.',
    beneficiariesConfirmed: 296,
  });

  at('2026-08-10T06:00:00.000Z');
  actions.submitClaim(A.partnerGramin, {
    programmeId: P,
    milestoneId: ms1,
    claimRef: 'GVS/2026/072',
    category: 'Community outreach',
    beneficiariesClaimed: 296,
    items: [
      { description: 'Enrolment and guardian counselling drives', qty: 12, rate: 14800, unit: 'drive' },
      { description: 'Baseline learning assessment', qty: 296, rate: 361, unit: 'student' },
    ],
  });
  at('2026-08-10T09:20:00.000Z');
  actions.releaseExpenditure(A.fieldJaipur, { programmeId: P, milestoneId: ms1, claimRef: 'GVS/2026/072' });

  at('2026-08-11T05:40:00.000Z');
  actions.submitClaim(A.shgBassi, {
    programmeId: P,
    milestoneId: ms1,
    claimRef: 'SHG/BASSI/2026/07',
    category: 'Scholarships',
    beneficiariesClaimed: 296,
    items: [{ description: 'First-term uniform, books and travel grant, disbursed through the SHG federation', qty: 296, rate: 405, unit: 'girl' }],
  });
  at('2026-08-11T10:00:00.000Z');
  actions.releaseExpenditure(A.fieldJaipur, { programmeId: P, milestoneId: ms1, claimRef: 'SHG/BASSI/2026/07' });

  at('2026-08-12T06:30:00.000Z');
  actions.submitClaim(A.vendorAdmin, {
    programmeId: P,
    milestoneId: ms1,
    claimRef: 'MOS/2026/151',
    category: 'Administration',
    items: [{ description: 'Donation receipting, 80G filings and bank charges', qty: 1, rate: 22000, unit: 'quarter' }],
  });
  at('2026-08-12T08:15:00.000Z');
  actions.releaseExpenditure(A.fieldJaipur, { programmeId: P, milestoneId: ms1, claimRef: 'MOS/2026/151' });

  at('2026-08-13T05:00:00.000Z');
  actions.submitUtilisationCertificate(A.ho, {
    programmeId: P,
    milestoneId: ms1,
    certificateRef: 'UC/ASH/APPEAL/2026/01',
    remarks: 'Every donation receipt is reconciled against the enrolment register.',
  });
}
