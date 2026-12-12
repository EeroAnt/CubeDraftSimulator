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

  it('refuses Rejoin Draft for a seat that someone else holds', async () => {
    const players = await Promise.all(['cy', 'di'].map(n => h.client(n)));
    const token = await h.startDraft(players);
    const taken = seatOf(token, 'cy');
    const holder = taken.player;

    const intruder = await h.client();
    intruder.send({ type: 'Rejoin Draft', username: 'eve', token,
      seat: taken.token });
    await intruder.waitForStatus('No Draft');
    expect(taken.player).toBe(holder);
    expect(h.drafts[token].players.map(p => p.username))
      .not.toContain('eve');

    // The draft keeps working for the real players.
    const pickers = players.map(p => autoPick(p));
    await Promise.all(pickers.map(p => p.done));
    expect(h.drafts[token].state).toBe('deckbuilding');
  });

  it('refuses Rejoin Draft for a seat token that does not exist',
    async () => {
      const players = await Promise.all(['ed', 'flo'].map(n => h.client(n)));
      const token = await h.startDraft(players);
      const stranger = await h.client();
      stranger.send({ type: 'Rejoin Draft', username: 'zed', token,
        seat: 'zzzz' });
      await stranger.waitForStatus('No Draft');
      expect(h.drafts[token].players).toHaveLength(2);
    });

  it('deals the next round to a seat whose player is disconnected',
    async () => {
      const players = await Promise.all(['gail', 'hob'].map(n => h.client(n)));
      const token = await h.startDraft(players, { number_of_rounds: 2 });
      const [gail, hob] = players;
      const draft = h.drafts[token];
      const hobSeat = seatOf(token, 'hob');

      // Two players, 4-card packs: each makes 4 picks per round. Hob makes
      // all of his, Gail holds back her last one, Hob leaves, and then
      // Gail's last pick ends the round while Hob is gone.
      const picked = new Set();
      const pickOnce = async (client) => {
        const m = await client.waitFor(
          x => x.type === 'DraftState' && x.state.packAtHand.length > 0 &&
            !x.state.packAtHand.some(c => picked.has(c.id)),
          { since: 0, label: 'fresh pack' }
        );
        const card = m.state.packAtHand[0];
        picked.add(card.id);
        client.send({ type: 'Pick', card: card.id, zone: 'main', token });
        return card;
      };
      const firstOf = client => client.waitFor(
        x => x.type === 'DraftState' && x.state.main.length === 0);
      await Promise.all([firstOf(gail), firstOf(hob)]);

      for (let i = 0; i < 3; i++) {
        await Promise.all([pickOnce(gail), pickOnce(hob)]);
      }
      await pickOnce(hob);
      await expect.poll(() => hobSeat.main.length).toBe(4);
      await hob.close();
      await expect.poll(() => hobSeat.player).toBe('');

      await pickOnce(gail);
      await expect.poll(() => draft.round).toBe(2);
      expect(hobSeat.queue.length + hobSeat.packAtHand.cards.length)
        .toBeGreaterThan(0);

      const back = await h.client();
      back.token = token;
      back.send({ type: 'Rejoin Draft', username: 'hob', token,
        seat: hobSeat.token });
      const pickers = [autoPick(gail), autoPick(back)];
      await Promise.all(pickers.map(p => p.done));
      expect(hobSeat.main).toHaveLength(8);
    });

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
