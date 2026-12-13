// A stand-in for the Flask DB API. It answers the same HTTP routes the game
// server calls (see service/DataBaseCommunications.js), so the real axios
// code runs, but nothing touches PostgreSQL.
import http from 'http';

let nextCardId = 1;

export function makeCard(overrides = {}) {
  const id = nextCardId++;
  // 1887 is Canal Dredger, which has special handling. Never hand it out
  // unless a test asks for it explicitly.
  if (id === 1887) return makeCard(overrides);
  return {
    id,
    name: `Card ${id}`,
    draft_pool: 'white',
    color_identity: 'W',
    types: 'Creature',
    mana_value: 2,
    oracle_text: '',
    ...overrides,
  };
}

function makePack(size, cardOverrides) {
  return {
    cards: Array.from({ length: size }, () => makeCard(cardOverrides)),
    picks: [],
  };
}

// Builds the same shape as Flask_server/src/operations/draft/draft_setup.py
export function buildSetup({
  playerCount,
  normalRounds,
  commanderPacks,
  packSize = 3,
  commanderPackSize = 2,
}) {
  const table = {};
  for (let i = 0; i < playerCount; i++) {
    table[`seat${i}`] = {
      main: [],
      side: [],
      packAtHand: { cards: [], picks: [] },
      queue: [],
      tags: [],
      token: `S${i}${Math.random().toString(36).slice(2, 4)}`,
    };
  }
  const rounds = {};
  if (commanderPacks) {
    rounds[0] = {};
    for (let i = 0; i < playerCount; i++) {
      rounds[0][`pack${i}`] = makePack(commanderPackSize, {
        types: 'Legendary Creature',
        draft_pool: 'commander',
      });
    }
  }
  for (let r = 1; r <= normalRounds; r++) {
    rounds[r] = {};
    for (let i = 0; i < playerCount; i++) {
      rounds[r][`pack${i}`] = makePack(packSize);
    }
  }
  return { state: 'Setup Complete', table, rounds };
}

export async function startFakeFlask(options = {}) {
  const requests = [];
  const draftData = [];
  const config = {
    packSize: 3,
    commanderPackSize: 2,
    // token -> response body, for tests that need a custom answer
    overrides: {},
    // Statuses to answer the next /draftdata POSTs with, one per request,
    // before storing anything (e.g. [503] for a database that is down).
    draftDataFailures: [],
    ...options,
  };

  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      requests.push({ method: req.method, url: req.url, body });
      const reply = (status, payload) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(payload));
      };

      if (req.method === 'POST' && req.url === '/draftdata') {
        if (config.draftDataFailures.length > 0) {
          return reply(config.draftDataFailures.shift(), 'database unavailable');
        }
        draftData.push(JSON.parse(body));
        return reply(200, { status: 'ok' });
      }

      // /<players>/<token>/<cmdr>/<rounds>/<multi>/<generic>/<colorless>/<land>
      const parts = req.url.split('/').filter(Boolean);
      if (req.method === 'GET' && parts.length === 8) {
        const [players, token, cmdr, rounds] = parts;
        if (config.overrides[token]) {
          return reply(200, config.overrides[token]);
        }
        return reply(200, buildSetup({
          playerCount: Number(players),
          normalRounds: Number(rounds),
          commanderPacks: cmdr === '1',
          packSize: config.packSize,
          commanderPackSize: config.commanderPackSize,
        }));
      }
      reply(404, { error: 'not found' });
    });
  });

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;

  return {
    url,
    requests,
    draftData,
    config,
    close: () => new Promise(resolve => server.close(resolve)),
  };
}
