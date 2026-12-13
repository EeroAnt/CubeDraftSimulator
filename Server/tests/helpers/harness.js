// Starts a fake Flask API and the real game server on free ports, and gives
// tests a few helpers for driving lobbies and drafts over WebSockets.
import { startServer } from '../../service/StartServer.js';
import {
  intervalIDs,
  retryTimers,
  drafts,
} from '../../service/State.js';
import { startFakeFlask } from './fakeFlask.js';
import { TestClient, hasPack } from './testClient.js';

let tokenCounter = 0;
export const uniqueToken = (prefix = 'T') =>
  `${prefix}${Date.now().toString(36)}${tokenCounter++}`;

// serverOptions go to startServer (e.g. a short heartbeatMs).
export async function startHarness(flaskOptions = {}, serverOptions = {}) {
  const flask = await startFakeFlask(flaskOptions);
  process.env.FLASK_URL = flask.url;
  const server = await startServer({
    port: 0, host: '127.0.0.1', ...serverOptions
  });
  const clients = [];

  const harness = {
    flask,
    server,
    drafts,

    // options go to TestClient (clientId, autoPong).
    async client(username, options = {}) {
      const client = new TestClient(`ws://127.0.0.1:${server.port}`, options);
      await client.connect();
      clients.push(client);
      if (username) {
        client.username = username;
        client.send({ type: 'Login', username });
      }
      return client;
    },

    async createLobby(host, options = {}) {
      const token = options.token || uniqueToken();
      host.token = token;
      host.send({
        type: 'Create Lobby',
        token,
        player_count: 2,
        number_of_rounds: 1,
        multi_ratio: 3,
        generic_ratio: 2,
        colorless_ratio: 3,
        land_ratio: 2,
        commander_pack_included: false,
        partner_rules: 0,
        allow_npc_only: false,
        ...options,
      });
      await host.waitForStatus('Setup OK');
      return token;
    },

    async join(client, token) {
      client.token = token;
      const since = client.inbox.length;
      client.send({ type: 'Join Lobby', token });
      return client.waitFor(m => m.type === 'Playerlist', { since });
    },

    // Creates a lobby, fills it with the given clients and starts the
    // draft. Resolves once every client has its first pack.
    async startDraft(players, options = {}) {
      const [host, ...rest] = players;
      const token = await harness.createLobby(host, {
        player_count: players.length + (options.npcs || 0),
        ...options,
      });
      for (const player of rest) await harness.join(player, token);
      for (let i = 0; i < (options.npcs || 0); i++) {
        host.send({ type: 'Add NPC', token });
      }
      await host.waitFor(
        m => m.type === 'Playerlist' &&
          Object.keys(m.players).length ===
          players.length + (options.npcs || 0),
        { label: 'full Playerlist' }
      );
      host.send({ type: 'Start Draft', token });
      await Promise.all(players.map(p => p.waitFor(hasPack, {
        label: 'first pack',
      })));
      return token;
    },

    async stop() {
      await Promise.all(clients.map(c => c.close()));
      await server.close();
      await flask.close();
      Object.values(intervalIDs).forEach(id => clearInterval(id));
      Object.values(retryTimers).forEach(id => clearTimeout(id));
    },
  };
  return harness;
}

// Makes a client pick a card whenever it holds a pack, until the server says
// the draft is over. `choose` picks which card to take from the pack.
// Returns a stop function and a promise for the "Post Draft" message.
export function autoPick(client, {
  zone = 'main',
  choose = pack => pack[0],
} = {}) {
  const picked = new Set();
  let stopped = false;

  const tryPick = () => {
    if (stopped) return;
    const latest = client.latestDraftState();
    const pack = latest?.state?.packAtHand || [];
    // A DraftState queued before our last pick still shows the old pack;
    // it contains a card we already took, so skip it.
    if (pack.length === 0 || pack.some(card => picked.has(card.id))) return;
    const card = choose(pack);
    picked.add(card.id);
    client.send({ type: 'Pick', card: card.id, zone, token: client.token });
  };

  const timer = setInterval(tryPick, 50);
  const done = client.waitForType('Post Draft', { timeout: 30000 })
    .finally(() => clearInterval(timer));

  return {
    picked,
    done,
    stop: () => { stopped = true; clearInterval(timer); },
  };
}
