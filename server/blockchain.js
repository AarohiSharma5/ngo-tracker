import { canonical, merkleRoot, randomId, sha256, sign, verifySignature } from './crypto-utils.js';

export const TX = {
  GRANT_COMMITTED: 'GRANT_COMMITTED',
  DONATION: 'DONATION',
  GRANT_TRANCHE: 'GRANT_TRANCHE',
  INTERNAL_TRANSFER: 'INTERNAL_TRANSFER',
  PARTNER_AGREEMENT: 'PARTNER_AGREEMENT',
  FIELD_EVIDENCE: 'FIELD_EVIDENCE',
  DELIVERY_VERIFIED: 'DELIVERY_VERIFIED',
  DELIVERY_REJECTED: 'DELIVERY_REJECTED',
  UTILISATION_CLAIM: 'UTILISATION_CLAIM',
  PROGRAMME_EXPENDITURE: 'PROGRAMME_EXPENDITURE',
  BENEFICIARY_TRANSFER: 'BENEFICIARY_TRANSFER',
  SUB_GRANT: 'SUB_GRANT',
  PROCUREMENT: 'PROCUREMENT',
  UTILISATION_CERTIFICATE: 'UTILISATION_CERTIFICATE',
  AUDIT_NOTE: 'AUDIT_NOTE',
};

/** Transaction types that actually move money. */
export const MONEY_TX = [
  TX.DONATION,
  TX.GRANT_TRANCHE,
  TX.INTERNAL_TRANSFER,
  TX.PROGRAMME_EXPENDITURE,
  TX.BENEFICIARY_TRANSFER,
  TX.SUB_GRANT,
  TX.PROCUREMENT,
];

const ZERO_HASH = '0'.repeat(64);

/** Fields that are covered by the transaction hash and the signature. */
function txPreimage(tx) {
  return canonical({
    id: tx.id,
    type: tx.type,
    programmeId: tx.programmeId,
    from: tx.from,
    to: tx.to,
    amount: tx.amount,
    timestamp: tx.timestamp,
    prevTxHash: tx.prevTxHash,
    data: tx.data,
  });
}

function blockPreimage(block) {
  return canonical({
    index: block.index,
    timestamp: block.timestamp,
    prevHash: block.prevHash,
    merkleRoot: block.merkleRoot,
    validator: block.validator,
  });
}

/**
 * Permissioned ledger. There is no mining: a small set of authorised validator
 * nodes seal blocks and sign them, which is how
 * Hyperledger Fabric / Quorum style networks reach agreement.
 */
export class Ledger {
  constructor({ blocks = [], validators = [], resolveKeys }) {
    this.blocks = blocks;
    this.validators = validators;
    this.resolveKeys = resolveKeys;
    if (this.blocks.length === 0) this.#createGenesis();
  }

  #createGenesis() {
    const block = {
      index: 0,
      timestamp: new Date('2026-04-01T00:00:00.000Z').toISOString(),
      prevHash: ZERO_HASH,
      transactions: [],
      merkleRoot: merkleRoot([]),
      validator: 'GENESIS',
      signature: null,
    };
    block.hash = sha256(blockPreimage(block));
    this.blocks.push(block);
  }

  get head() {
    return this.blocks[this.blocks.length - 1];
  }

  allTransactions() {
    return this.blocks.flatMap((b) =>
      b.transactions.map((t) => ({ ...t, blockIndex: b.index, blockHash: b.hash })),
    );
  }

  transactionsFor(programmeId) {
    return this.allTransactions().filter((t) => t.programmeId === programmeId);
  }

  #lastTxHashFor(programmeId) {
    const txs = this.transactionsFor(programmeId);
    return txs.length ? txs[txs.length - 1].hash : ZERO_HASH;
  }

  /**
   * Builds and signs a transaction. `signer` must hold the private key, which in
   * production would live in a smart card / HSM rather than on the server.
   */
  createTransaction({ type, programmeId, from = null, to = null, amount = 0, data = {}, prevTxHash, timestamp }, signer) {
    const tx = {
      id: randomId('TX'),
      type,
      programmeId,
      from,
      to,
      amount,
      timestamp: timestamp ?? new Date().toISOString(),
      prevTxHash: prevTxHash ?? this.#lastTxHashFor(programmeId),
      data,
    };
    tx.hash = sha256(txPreimage(tx));
    tx.signedBy = signer.id;
    tx.signature = sign(txPreimage(tx), signer.privateKey);
    return tx;
  }

  /** Seals the given transactions into a new block signed by a validator node. */
  commit(transactions, validator, timestamp) {
    const block = {
      index: this.head.index + 1,
      timestamp: timestamp ?? new Date().toISOString(),
      prevHash: this.head.hash,
      transactions,
      merkleRoot: merkleRoot(transactions.map((t) => t.hash)),
      validator: validator.id,
    };
    block.hash = sha256(blockPreimage(block));
    block.signature = sign(block.hash, validator.privateKey);
    this.blocks.push(block);
    return block;
  }

  /**
   * Full independent re-validation of the chain. An auditor runs exactly this:
   * nothing is trusted, every hash and signature is recomputed from the data.
   */
  verify() {
    const issues = [];
    const lastTxHash = new Map();

    this.blocks.forEach((block, i) => {
      const where = { blockIndex: block.index };

      if (block.index !== i) {
        issues.push({ ...where, code: 'BLOCK_INDEX', message: `Block index ${block.index} out of order (expected ${i}).` });
      }
      if (i === 0) {
        if (block.prevHash !== ZERO_HASH) {
          issues.push({ ...where, code: 'GENESIS', message: 'Genesis block does not point at the zero hash.' });
        }
      } else if (block.prevHash !== this.blocks[i - 1].hash) {
        issues.push({ ...where, code: 'BROKEN_LINK', message: `Block ${block.index} does not link to block ${block.index - 1}.` });
      }

      const expectedRoot = merkleRoot(block.transactions.map((t) => t.hash));
      if (expectedRoot !== block.merkleRoot) {
        issues.push({ ...where, code: 'MERKLE', message: `Merkle root of block ${block.index} does not match its transactions.` });
      }
      if (sha256(blockPreimage(block)) !== block.hash) {
        issues.push({ ...where, code: 'BLOCK_HASH', message: `Stored hash of block ${block.index} does not match its contents.` });
      }

      if (block.index > 0) {
        const validator = this.resolveKeys(block.validator);
        if (!validator || !this.validators.includes(block.validator)) {
          issues.push({ ...where, code: 'UNKNOWN_VALIDATOR', message: `Block ${block.index} was sealed by unauthorised node "${block.validator}".` });
        } else if (!verifySignature(block.hash, block.signature, validator.publicKey)) {
          issues.push({ ...where, code: 'VALIDATOR_SIGNATURE', message: `Validator signature on block ${block.index} is invalid.` });
        }
      }

      for (const tx of block.transactions) {
        const txWhere = { ...where, txId: tx.id };
        if (sha256(txPreimage(tx)) !== tx.hash) {
          issues.push({ ...txWhere, code: 'TX_HASH', message: `Transaction ${tx.id} was modified after it was recorded.` });
        }
        const signer = this.resolveKeys(tx.signedBy);
        if (!signer) {
          issues.push({ ...txWhere, code: 'UNKNOWN_SIGNER', message: `Transaction ${tx.id} was signed by unknown identity "${tx.signedBy}".` });
        } else if (!verifySignature(txPreimage(tx), tx.signature, signer.publicKey)) {
          issues.push({ ...txWhere, code: 'TX_SIGNATURE', message: `Digital signature on transaction ${tx.id} does not verify.` });
        }
        if (tx.from && tx.signedBy !== tx.from) {
          issues.push({ ...txWhere, code: 'SIGNER_MISMATCH', message: `Transaction ${tx.id} moves funds from ${tx.from} but was signed by ${tx.signedBy}.` });
        }
        const expectedPrev = lastTxHash.get(tx.programmeId) ?? ZERO_HASH;
        if (tx.prevTxHash !== expectedPrev) {
          issues.push({ ...txWhere, code: 'TX_LINK', message: `Transaction ${tx.id} does not link to the previous entry of programme ${tx.programmeId}.` });
        }
        lastTxHash.set(tx.programmeId, tx.hash);
      }
    });

    return {
      valid: issues.length === 0,
      blocks: this.blocks.length,
      transactions: this.allTransactions().length,
      checkedAt: new Date().toISOString(),
      issues,
    };
  }
}
