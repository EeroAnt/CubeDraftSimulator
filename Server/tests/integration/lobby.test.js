import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startHarness, uniqueToken } from '../helpers/harness.js';

let h;
beforeAll(async () => { h = await startHarness(); });
afterAll(async () => { await h.stop(); });

describe('lobbies', () => {
  it('creates a lobby with the settings sent to Flask', async () => {
    const host = await h.client('alice');
    const token = await h.createLobby(host, {
      player_count: 4,
      number_of_rounds: 6,
      commander_pack_included: true,
      multi_ratio: 1,
      generic_ratio: 2,
      colorless_ratio: 3,
      land_ratio: 4,
    });

    const setupCall = h.flask.requests.find(r => r.url.includes(token));
    expect(setupCall.method).toBe('GET');
    expect(setupCall.url).toBe(`/4/${token}/1/6/1/2/3/4`);

    const playerlist = await host.waitForType('Playerlist');
    expect(Object.values(playerlist.players)).toEqual(['alice']);
    expect(playerlist.hasNPC).toBe(false);

    const draft = h.drafts[token];
    expect(draft.state).toBe('Setup Complete');
    // With a commander pack the draft starts at round -1, so the first
    // round change deals round 0 (commanders).
    expect(draft.round).toBe(-1);
  });

  it('reports a failed setup from Flask', async () => {
    const token = uniqueToken('FAIL');
    h.flask.config.overrides[token] = {
      state: 'Setup Failed',
      errors: ['Not enough white cards'],
    };
    const host = await h.client('bob');
    host.send({
      type: 'Create Lobby', token, player_count: 8, number_of_rounds: 8,
      multi_ratio: 3, generic_ratio: 2, colorless_ratio: 3, land_ratio: 2,
      commander_pack_included: true, partner_rules: 0,
    });

    const reply = await host.waitForStatus('Setup Failed');
    expect(reply.errors).toEqual(['Not enough white cards']);
    expect(h.drafts[token]).toBeUndefined();
  });

  it('lists open lobbies to players browsing for a draft', async () => {
    const host = await h.client('carol');
    const token = await h.createLobby(host, { player_count: 3 });

    const browser = await h.client('dave');
    browser.send({ type: 'Get Lobbies' });
    const list = await browser.waitFor(
      m => m.type === 'Drafts' && m.drafts.some(d => d?.token === token),
      { label: 'Drafts list with the lobby' }
    );
    expect(list.drafts.find(d => d?.token === token))
      .toEqual({ token, players: 1, maxPlayers: 3 });
  });

  it('lets players join and shares the player list', async () => {
    const host = await h.client('erin');
    const guest = await h.client('frank');
    const token = await h.createLobby(host, { player_count: 2 });

    const guestList = await h.join(guest, token);
    expect(Object.values(guestList.players).sort())
      .toEqual(['erin', 'frank']);

    await host.waitFor(
      m => m.type === 'Playerlist' && Object.keys(m.players).length === 2,
      { label: 'Playerlist with both players' }
    );
  });

  it('refuses a full lobby or an unknown token', async () => {
    const host = await h.client('gina');
    const guest = await h.client('hank');
    const late = await h.client('ivy');
    const token = await h.createLobby(host, { player_count: 2 });
    await h.join(guest, token);

    late.send({ type: 'Join Lobby', token });
    await late.waitForStatus('Lobby Full');

    late.send({ type: 'Join Lobby', token: 'no-such-token' });
    await late.waitForStatus('No Draft Found With That Token');
  });

  it('removes a player from the lobby when they disconnect', async () => {
    const host = await h.client('jack');
    const guest = await h.client('kate');
    const token = await h.createLobby(host, { player_count: 3 });
    await h.join(guest, token);

    await guest.close();
    await host.next(
      m => m.type === 'Playerlist' && Object.keys(m.players).length === 1,
      { label: 'Playerlist after guest left' }
    );
    expect(h.drafts[token].players.map(p => p.username)).toEqual(['jack']);
  });

  it('lets a player rejoin a lobby after reconnecting', async () => {
    const host = await h.client('liam');
    const guest = await h.client('mia');
    const token = await h.createLobby(host, { player_count: 3 });
    await h.join(guest, token);
    await guest.close();

    const back = await h.client();
    back.send({ type: 'Rejoin Lobby', username: 'mia', token });
    const list = await back.waitForType('Playerlist');
    expect(Object.values(list.players).sort()).toEqual(['liam', 'mia']);
  });

  it('answers No Draft when rejoining a lobby that is gone', async () => {
    const client = await h.client();
    client.send({ type: 'Rejoin Lobby', username: 'x', token: 'gone' });
    await client.waitForStatus('No Draft');
  });
});
