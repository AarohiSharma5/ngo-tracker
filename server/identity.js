import crypto from 'node:crypto';
import { keyFingerprint, newKeyPair, randomId } from './crypto-utils.js';

/**
 * Roles in an NGO funding chain. `tier` is the position in the money flow:
 * funds may only ever move to a higher tier number, which is what stops money
 * travelling sideways between field offices or back up to the head office.
 *
 * In a real deployment these map onto certificate attributes issued by the
 * network CA and are bound to a Darpan / FCRA / CIN registration rather than
 * to a username.
 */
export const ROLES = {
  DONOR: {
    label: 'Individual Donor',
    tier: 0,
    permissions: ['DONATE'],
  },
  CSR_FUNDER: {
    label: 'Corporate CSR Funder',
    tier: 0,
    permissions: ['COMMIT_GRANT', 'MOVE_FUNDS', 'READ_ALL'],
  },
  INSTITUTIONAL_FUNDER: {
    label: 'Institutional / Foreign Grant-maker',
    tier: 0,
    permissions: ['COMMIT_GRANT', 'MOVE_FUNDS', 'READ_ALL'],
  },
  NGO_HEAD_OFFICE: {
    label: 'NGO Head Office',
    tier: 1,
    permissions: ['MOVE_FUNDS', 'ENGAGE_PARTNER', 'AUTHORISE_PAYMENT', 'SUBMIT_UTILISATION_CERTIFICATE', 'READ_ALL'],
  },
  REGIONAL_CHAPTER: {
    label: 'State / Regional Chapter',
    tier: 2,
    permissions: ['MOVE_FUNDS', 'ENGAGE_PARTNER', 'AUTHORISE_PAYMENT', 'READ_ALL'],
  },
  FIELD_OFFICE: {
    label: 'District Field Office',
    tier: 3,
    permissions: ['MOVE_FUNDS', 'ENGAGE_PARTNER', 'AUTHORISE_PAYMENT', 'READ_ALL'],
  },
  FIELD_COORDINATOR: {
    label: 'Field Coordinator',
    tier: 3,
    permissions: ['SUBMIT_EVIDENCE', 'READ_ALL'],
  },
  INDEPENDENT_MONITOR: {
    label: 'Independent Monitor',
    tier: 3,
    // Monitors verify delivery. They may also upload their own evidence, but
    // the payment gate refuses to let anyone approve what they themselves filed.
    permissions: ['VERIFY_DELIVERY', 'SUBMIT_EVIDENCE', 'READ_ALL'],
  },
  IMPLEMENTING_PARTNER: {
    label: 'Implementing Partner NGO',
    tier: 4,
    permissions: ['SUBMIT_EVIDENCE', 'SUBMIT_CLAIM', 'SUB_GRANT', 'RECORD_PROCUREMENT'],
  },
  VENDOR: {
    label: 'Vendor / Service Provider',
    tier: 5,
    permissions: ['SUBMIT_CLAIM'],
  },
  BENEFICIARY_GROUP: {
    label: 'Beneficiary Group',
    tier: 5,
    // School management committees, self-help groups and village committees
    // receive money directly, file a utilisation statement for it, and
    // acknowledge receipt on the ledger.
    permissions: ['SUBMIT_EVIDENCE', 'SUBMIT_CLAIM'],
  },
  AUDITOR: {
    label: 'Independent Auditor',
    tier: 9,
    permissions: ['READ_ALL', 'ADD_AUDIT_NOTE'],
  },
  REGULATOR: {
    label: 'Regulator (FCRA / CSR compliance)',
    tier: 9,
    permissions: ['READ_ALL', 'ADD_AUDIT_NOTE'],
  },
  PUBLIC: {
    label: 'Public',
    tier: 9,
    permissions: [],
  },
  VALIDATOR: {
    label: 'Validator Node',
    tier: 9,
    permissions: ['READ_ALL'],
  },
};

/** Roles that are legally separate organisations from the grantee NGO. */
export const EXTERNAL_ORGANISATIONS = ['IMPLEMENTING_PARTNER', 'VENDOR', 'BENEFICIARY_GROUP'];

export function createActor({
  id,
  name,
  role,
  org,
  district = null,
  isValidator = false,
  pin = '1234',
  governance = null,
  accounts = null,
}) {
  const keys = newKeyPair();
  return {
    id: id ?? randomId('ID'),
    name,
    role,
    org,
    district,
    isValidator,
    pin,
    // Registration and governance details are what make related-party
    // transactions detectable: shared trustees, PAN or registered address.
    governance,
    // Designated bank accounts. Foreign contributions may only be received in
    // the designated FCRA account, so the account itself is part of compliance.
    accounts,
    publicKey: keys.publicKey,
    privateKey: keys.privateKey,
    fingerprint: keyFingerprint(keys.publicKey),
    createdAt: new Date().toISOString(),
  };
}

export function can(actor, permission) {
  if (!actor) return false;
  return (ROLES[actor.role]?.permissions ?? []).includes(permission);
}

/** Never leak private keys or PINs to any client. */
export function publicActor(actor) {
  if (!actor) return null;
  const { privateKey, pin, ...rest } = actor;
  return {
    ...rest,
    roleLabel: ROLES[actor.role]?.label ?? actor.role,
    tier: ROLES[actor.role]?.tier ?? 9,
    permissions: ROLES[actor.role]?.permissions ?? [],
  };
}

const SESSION_SECRET = crypto.randomBytes(32);

export function issueToken(actorId) {
  const payload = Buffer.from(JSON.stringify({ actorId, iat: Date.now() })).toString('base64url');
  const mac = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${mac}`;
}

export function readToken(token) {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const [payload, mac] = token.split('.');
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  if (mac.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) return null;
  try {
    return JSON.parse(Buffer.from(payload, 'base64url').toString()).actorId;
  } catch {
    return null;
  }
}
