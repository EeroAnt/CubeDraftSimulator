// A WebSocket client that talks to the game server the way the React
// frontend does: messages are JSON, encrypted with the shared key, and every
// message from the server is acknowledged with an Ack.
import WebSocket from 'ws';
import { encrypt, decrypt } from '../../service/encryption.js';

const DEFAULT_TIMEOUT = 8000;

export class TestClient {
  // clientId: sent with every message, like the frontend's per-tab id.
  // autoPong: false makes the client ignore the server's pings, so to the
  // server it looks like a connection that died without closing.
  constructor(url, { clientId, autoPong = true } = {}) {
    this.url = url;
    this.clientId = clientId;
    this.autoPong = autoPong;
    this.inbox = [];
    this.waiters = [];
    this.autoAck = true;
  }

  async connect() {
    this.ws = new WebSocket(this.url, { autoPong: this.autoPong });
    this.closed = new Promise(resolve =>
      this.ws.once('close', code => resolve(code)));
    this.ws.on('message', raw => this.#onMessage(raw));
    await new Promise((resolve, reject) => {
      this.ws.once('open', resolve);
      this.ws.once('error', reject);
    });
    return this;
  }

  #onMessage(raw) {
    const { message } = JSON.parse(raw.toString());
    const data = JSON.parse(decrypt(message, process.env.MY_ENCRYPTION));
    if (this.autoAck && data.ackToken) {
      this.send({ type: 'Ack', ackToken: data.ackToken });
    }
    this.inbox.push(data);
    this.waiters = this.waiters.filter(waiter => {
      if (waiter.predicate(data)) {
        waiter.resolve(data);
        return false;
      }
      return true;
    });
  }

  send(message) {
    const full = this.clientId ? { ...message, clientId: this.clientId }
      : message;
    const encrypted = encrypt(
      JSON.stringify(full),
      process.env.MY_ENCRYPTION
    );
    this.ws.send(encrypted);
  }

  // Resolves with the first message (already received or arriving later)
  // that matches. Already-seen messages are only checked from `since`.
  waitFor(predicate, { timeout = DEFAULT_TIMEOUT, since = 0, label } = {}) {
    const seen = this.inbox.slice(since).find(predicate);
    if (seen) return Promise.resolve(seen);
    return new Promise((resolve, reject) => {
      const waiter = { predicate, resolve };
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter(w => w !== waiter);
        reject(new Error(
          `Timed out waiting for ${label || predicate.toString()}. ` +
          `Last messages: ${JSON.stringify(this.inbox.slice(-3))}`
        ));
      }, timeout);
      waiter.resolve = (data) => {
        clearTimeout(timer);
        resolve(data);
      };
      this.waiters.push(waiter);
    });
  }

  // Waits for a message that arrives after this call.
  next(predicate, options = {}) {
    return this.waitFor(predicate, { ...options, since: this.inbox.length });
  }

  waitForType(type, options = {}) {
    return this.waitFor(m => m.type === type, { label: type, ...options });
  }

  waitForStatus(status, options = {}) {
    return this.waitFor(m => m.status === status,
      { label: status, ...options });
  }

  latestDraftState() {
    return [...this.inbox].reverse().find(m => m.type === 'DraftState');
  }

  close() {
    return new Promise(resolve => {
      if (this.ws.readyState === WebSocket.CLOSED) return resolve();
      this.ws.once('close', resolve);
      this.ws.close();
    });
  }
}

export const isDraftState = m => m.type === 'DraftState';
export const hasPack = m => isDraftState(m) && m.state?.packAtHand?.length > 0;
