// Connections that die without a close frame (e.g. dropped by the network
// while idle) and players who reload the page while their old connection is
// still in the lobby or seat.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startHarness } from '../helpers/harness.js';

const HEARTBEAT_MS = 300;

let h;
beforeAll(async () => {
  h = await startHarness({ packSize: 4 }, { heartbeatMs: HEARTBEAT_MS });
});
afterAll(async () => { await h.stop(); });

const playerNames = token =>
  h.drafts[token].players.map(p => p.username).sort();

describe('heartbeat', () => {
  it('removes a lobby player whose connection stopped answering',
    async () => {
      const host = await h.client('ann');
      const ghost = await h.client('ben', { autoPong: false });
      const token = await h.createLobby(host, { player_count: 3 });
      await h.join(ghost, token);
      expect(playerNames(token)).toEqual(['ann', 'ben']);

      const listWithoutGhost = host.next(
        m => m.type === 'Playerlist' &&
          Object.values(m.players).join() === 'ann',
        { label: 'Playerlist without the ghost' }
      );
      await ghost.closed;
      await listWithoutGhost;
      expect(playerNames(token)).toEqual(['ann']);
    });

  it('keeps connections that answer pings', async () => {
    const host = await h.client('cid');
    const guest = await h.client('dot');
    const token = await h.createLobby(host, { player_count: 3 });
    await h.join(guest, token);

    await new Promise(r => setTimeout(r, HEARTBEAT_MS * 4));
    expect(playerNames(token)).toEqual(['cid', 'dot']);
  });
});

describe('reloading with the same clientId', () => {
  it('replaces the old entry instead of listing the player twice',
    async () => {
      const host = await h.client('eli', { clientId: 'tab-eli' });
      const guest = await h.client('fay', { clientId: 'tab-fay' });
      const token = await h.createLobby(host, { player_count: 3 });
      await h.join(guest, token);

      // The host's old connection is still open as far as the server
      // knows; the reloaded tab rejoins on a new one.
      const reloaded = await h.client(null, { clientId: 'tab-eli' });
      reloaded.send({ type: 'Rejoin Lobby', username: 'eli', token });
      const list = await reloaded.waitForType('Playerlist');
      expect(Object.values(list.players).sort()).toEqual(['eli', 'fay']);
      expect(playerNames(token)).toEqual(['eli', 'fay']);

      // The server closes the stale connection with the code that stops
      // the browser from reconnecting, and that close doesn't remove the
      // rejoined player.
      expect(await host.closed).toBe(4000);
      await new Promise(r => setTimeout(r, 100));
      expect(playerNames(token)).toEqual(['eli', 'fay']);
    });

  it('lets a player back into a lobby that only looks full', async () => {
    const host = await h.client('gus', { clientId: 'tab-gus' });
    const guest = await h.client('hal', { clientId: 'tab-hal' });
    const token = await h.createLobby(host, { player_count: 2 });
    await h.join(guest, token);

    const reloaded = await h.client(null, { clientId: 'tab-hal' });
    reloaded.send({ type: 'Rejoin Lobby', username: 'hal', token });
    const list = await reloaded.waitForType('Playerlist');
    expect(Object.values(list.players).sort()).toEqual(['gus', 'hal']);
    expect(reloaded.inbox.some(m => m.status === 'Lobby Full')).toBe(false);
  });

  it('still lists two different tabs separately', async () => {
    const host = await h.client('ida', { clientId: 'tab-ida' });
    const twin = await h.client('ida', { clientId: 'tab-ida-2' });
    const token = await h.createLobby(host, { player_count: 3 });
    await h.join(twin, token);
    expect(playerNames(token)).toEqual(['ida', 'ida']);
  });

  it('gives back a seat that the old connection still holds', async () => {
    const ann = await h.client('jo', { clientId: 'tab-jo' });
    const bob = await h.client('kai', { clientId: 'tab-kai' });
    const token = await h.startDraft([ann, bob]);
    const seat = h.drafts[token].players.find(p => p.username === 'kai').seat;

    const reloaded = await h.client(null, { clientId: 'tab-kai' });
    reloaded.send({ type: 'Rejoin Draft', username: 'kai', token,
      seat: seat.token });
    await reloaded.waitFor(
      m => m.type === 'DraftState' && m.state?.seat === seat.token,
      { label: 'DraftState for the old seat' }
    );
    await bob.closed;
    await new Promise(r => setTimeout(r, 100));
    expect(seat.player).not.toBe('');
    expect(playerNames(token)).toEqual(['jo', 'kai']);
  });
});

describe('lobby refresh', () => {
  it('resends the player list to a quiet lobby', async () => {
    const host = await h.client('lou');
    const token = await h.createLobby(host, { player_count: 3 });
    await host.waitForType('Playerlist');

    // Pretend the last list went out long ago; the lobby loop (every 5 s)
    // should send a fresh one.
    h.drafts[token].lastUserlistAt = 0;
    const list = await host.next(m => m.type === 'Playerlist',
      { timeout: 7000, label: 'refreshed Playerlist' });
    expect(Object.values(list.players)).toEqual(['lou']);
  });
});
