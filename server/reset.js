import fs from 'node:fs';
import { seed } from './seed.js';
import { UPLOAD_DIR, db } from './store.js';

db.load();
fs.rmSync(UPLOAD_DIR, { recursive: true, force: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
db.reset();
seed();

console.log(`Ledger rebuilt: ${db.state.programmes.length} programmes, ${db.ledger.blocks.length} blocks, ${db.ledger.allTransactions().length} transactions.`);
console.log(`Chain verification: ${db.ledger.verify().valid ? 'VALID' : 'INVALID'}`);
