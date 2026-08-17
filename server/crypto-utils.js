import crypto from 'node:crypto';

/**
 * Deterministic JSON serialisation. Two structurally identical objects must
 * always produce the same string, otherwise hashes would not be reproducible
 * and the chain could not be re-verified by an auditor.
 */
export function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
}

export function sha256(input) {
  const data = typeof input === 'string' ? input : canonical(input);
  return crypto.createHash('sha256').update(data).digest('hex');
}

export function sha256Buffer(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

/** Merkle root over transaction hashes; odd nodes are promoted unchanged. */
export function merkleRoot(hashes) {
  if (hashes.length === 0) return sha256('empty');
  let level = [...hashes];
  while (level.length > 1) {
    const next = [];
    for (let i = 0; i < level.length; i += 2) {
      next.push(i + 1 < level.length ? sha256(level[i] + level[i + 1]) : level[i]);
    }
    level = next;
  }
  return level[0];
}

export function newKeyPair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  return {
    publicKey: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
    privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
  };
}

export function sign(message, privateKeyPem) {
  const key = crypto.createPrivateKey(privateKeyPem);
  return crypto.sign(null, Buffer.from(message), key).toString('base64');
}

export function verifySignature(message, signatureB64, publicKeyPem) {
  try {
    const key = crypto.createPublicKey(publicKeyPem);
    return crypto.verify(null, Buffer.from(message), key, Buffer.from(signatureB64, 'base64'));
  } catch {
    return false;
  }
}

/** Short, human-readable fingerprint of a key, shown in the UI. */
export function keyFingerprint(publicKeyPem) {
  return sha256(publicKeyPem).slice(0, 16).toUpperCase().match(/.{4}/g).join('-');
}

export function randomId(prefix) {
  return `${prefix}-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
}
