import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Ledger } from './blockchain.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, '..');
export const DATA_DIR = path.join(ROOT, 'data');
export const UPLOAD_DIR = path.join(DATA_DIR, 'evidence');
const STATE_FILE = path.join(DATA_DIR, 'state.json');

const emptyState = () => ({
  version: 1,
  actors: [],
  programmes: [],
  vendors: [],
  validators: [],
  blocks: [],
});

class Store {
  constructor() {
    this.state = emptyState();
    this.ledger = null;
  }

  load() {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    if (fs.existsSync(STATE_FILE)) {
      this.state = { ...emptyState(), ...JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) };
    }
    this.#attachLedger();
    return this;
  }

  #attachLedger() {
    this.ledger = new Ledger({
      blocks: this.state.blocks,
      validators: this.state.validators,
      resolveKeys: (id) => this.actor(id),
    });
    this.state.blocks = this.ledger.blocks;
  }

  reset() {
    this.state = emptyState();
    this.#attachLedger();
    this.save();
    return this;
  }

  save() {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${STATE_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2));
    fs.renameSync(tmp, STATE_FILE);
  }

  get isEmpty() {
    return this.state.programmes.length === 0;
  }

  actor(id) {
    return this.state.actors.find((a) => a.id === id) ?? null;
  }

  actorsByRole(role) {
    return this.state.actors.filter((a) => a.role === role);
  }

  addActor(actor) {
    this.state.actors.push(actor);
    if (actor.isValidator) this.state.validators.push(actor.id);
    return actor;
  }

  programme(id) {
    return this.state.programmes.find((p) => p.id === id) ?? null;
  }

  addProgramme(programme) {
    this.state.programmes.push(programme);
    return programme;
  }

  /** The validator node that seals blocks for a given department. */
  validatorNode() {
    return this.actor(this.state.validators[0]);
  }
}

export const db = new Store();
