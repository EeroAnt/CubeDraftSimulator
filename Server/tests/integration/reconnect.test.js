import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startHarness, autoPick } from '../helpers/harness.js';
import { hasPack } from '../helpers/testClient.js';

let h;
beforeAll(async () => { h = await startHarness({ packSize: 4 }); });
afterAll(async () => { await h.stop(); });

const seatOf = (token, username) =>
  h.drafts[token].players.find(p => p.username === username)?.seat;

describe('reconnecting', () => {
  it('frees the seat on disconnect and gives it back on Rejoin Draft',
    async () => {
      const players = await Promise.all(['ana', 'bo'].map(n => h.client(n)));
      const token = await h.startDraft(players);
      const [ana, bo] = players;
      const seat = seatOf(token, 'bo');
      const seatToken = seat.token;

      // Bo makes one pick, then drops.
      const card = bo.latestDraftState().state.packAtHand[0];
      bo.send({ type: 'Pick', card: card.id, zone: 'main', token });
      await bo.next(m => m.type === 'DraftState' && m.state.main.length === 1);
      await bo.close();

      await expect.poll(() => seat.player).toBe('');
      expect(h.drafts[token].players.map(p => p.username)).toEqual(['ana']);
      await ana.next(
        m => m.type === 'Playerlist' && Object.keys(m.players).length === 1,
        { label: 'Playerlist without bo' }
      );

      const back = await h.client();
      back.send({ type: 'Rejoin Draft', username: 'bo', token,
        seat: seatToken });
      const state = await back.waitFor(
        m => m.type === 'DraftState' && m.state?.seat === seatToken,
        { label: 'DraftState for the old seat' }
      );
      expect(state.state.main.map(c => c.id)).toEqual([card.id]);
      expect(seat.player).not.toBe('');
      expect(h.drafts[token].players.map(p => p.username).sort())
        .toEqual(['ana', 'bo']);

      // The draft carries on to the end with the rejoined player.
      back.token = token;
      const pickers = [autoPick(ana), autoPick(back)];
      await Promise.all(pickers.map(p => p.done));
      expect(h.drafts[token].state).toBe('deckbuilding');
      expect(seat.main).toHaveLength(4);
    });

  // Known bug: "Rejoin Draft" with a seat token that is taken (or wrong)
  // still adds the user to draft.players, without a seat. The draft loop
  // then throws in extractQueues (player.seat is undefined) every 500 ms and
  // nobody in that draft gets DraftState updates again. Turn this into a
  // real test once rejoinDraft refuses a seat it cannot give.
  it.todo('refuses Rejoin Draft for a seat that someone else holds');

  it('rejoins deckbuilding with the drafted cards', async () => {
    const players = await Promise.all(['fy', 'gil'].map(n => h.client(n)));
    const token = await h.startDraft(players);
    await Promise.all(players.map(p => autoPick(p).done));
    const seat = seatOf(token, 'gil');
    const pool = seat.main.map(c => c.id);
    await players[1].close();

    const back = await h.client();
    back.send({ type: 'Rejoin Draft', username: 'gil', token,
      seat: seat.token });
    await back.waitForType('Deckbuilding');
    const cards = await back.waitForType('Picked Cards');
    expect(cards.main.map(c => c.id)).toEqual(pool);
  });

  it('restarts the deckbuilding loop when every player left and one returns',
    async () => {
      const players = await Promise.all(['hu', 'io'].map(n => h.client(n)));
      const token = await h.startDraft(players);
      await Promise.all(players.map(p => autoPick(p).done));
      const seat = seatOf(token, 'hu');
      await Promise.all(players.map(p => p.close()));
      await expect.poll(() => h.drafts[token].players.length).toBe(0);
      // Give the draft loop a tick to notice that nobody is left.
      await new Promise(r => setTimeout(r, 700));

      const back = await h.client();
      back.send({ type: 'Rejoin Draft', username: 'hu', token,
        seat: seat.token });
      await back.waitForType('Deckbuilding');
      // DraftState only comes from the draft loop, so this proves it runs.
      const state = await back.waitForType('DraftState');
      expect(state.state.seat).toBe(seat.token);
    });

  it('answers No Draft when the draft does not exist', async () => {
    const client = await h.client();
    client.send({ type: 'Rejoin Draft', username: 'x', token: 'nope',
      seat: 'abcd' });
    await client.waitForStatus('No Draft');
  });
});

describe('message delivery', () => {
  it('resends a message until the client acknowledges it', async () => {
    const client = await h.client('ack');
    client.autoAck = false;
    client.send({ type: 'Rejoin Lobby', username: 'ack', token: 'nope' });

    const first = await client.waitForStatus('No Draft');
    // No Ack sent, so the server retries the same message after ~2 s.
    const again = await client.next(m => m.ackToken === first.ackToken,
      { timeout: 4000, label: 'retry of the same message' });
    expect(again.status).toBe('No Draft');

    client.send({ type: 'Ack', ackToken: first.ackToken });
    client.autoAck = true;
  });
});
