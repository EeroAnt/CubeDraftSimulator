// sendDraftData retries when Flask or its database is briefly unavailable
// (e.g. Postgres restarting), and gives up on errors a retry would not fix.
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import http from 'http';
import { startFakeFlask } from '../helpers/fakeFlask.js';
import {
  sendDraftData,
  draftDataRetry,
} from '../../service/DataBaseCommunications.js';

const data = {
  packs: [[1, 2, 3]],
  pools: [{ username: 'ann', seatToken: 'S0', draftToken: 'D1', cards: [1] }],
  draftDataDecision: true,
};

let flask;
let savedDelays;
beforeAll(async () => {
  flask = await startFakeFlask();
  savedDelays = draftDataRetry.delaysMs;
  draftDataRetry.delaysMs = [20, 20, 20];
});
afterAll(async () => {
  draftDataRetry.delaysMs = savedDelays;
  await flask.close();
});
beforeEach(() => {
  process.env.FLASK_URL = flask.url;
  flask.requests.length = 0;
  flask.draftData.length = 0;
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

const posts = () => flask.requests.filter(r => r.url === '/draftdata').length;

describe('sendDraftData', () => {
  it('sends once when Flask stores the data', async () => {
    expect(await sendDraftData(data)).toBe(true);
    expect(posts()).toBe(1);
    expect(flask.draftData).toEqual([data]);
  });

  it('retries on 502, 503 and 504 until the data is stored', async () => {
    flask.config.draftDataFailures = [503, 502, 504];
    expect(await sendDraftData(data)).toBe(true);
    expect(posts()).toBe(4);
    expect(flask.draftData).toEqual([data]);
  });

  it('gives up after the last delay and logs the data', async () => {
    flask.config.draftDataFailures = [503, 503, 503, 503, 503];
    expect(await sendDraftData(data)).toBe(false);
    expect(posts()).toBe(4);
    expect(flask.draftData).toEqual([]);
    expect(console.error).toHaveBeenCalledWith(
      'Unsent draft data:', JSON.stringify(data)
    );
    flask.config.draftDataFailures = [];
  });

  it('does not retry a 500, which could store the rows twice', async () => {
    flask.config.draftDataFailures = [500];
    expect(await sendDraftData(data)).toBe(false);
    expect(posts()).toBe(1);
  });

  it('retries when Flask cannot be reached at all', async () => {
    // A port that was free a moment ago, so nothing is listening on it.
    const probe = http.createServer();
    await new Promise(r => probe.listen(0, '127.0.0.1', r));
    const { port } = probe.address();
    await new Promise(r => probe.close(r));
    process.env.FLASK_URL = `http://127.0.0.1:${port}`;

    expect(await sendDraftData(data)).toBe(false);
    const retries = console.error.mock.calls
      .filter(([message]) => String(message).includes('retrying'));
    expect(retries).toHaveLength(3);
  });
});
