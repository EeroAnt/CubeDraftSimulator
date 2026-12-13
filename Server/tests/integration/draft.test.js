import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startHarness, autoPick } from '../helpers/harness.js';
import { draftDataRetry } from '../../service/DataBaseCommunications.js';

let h;
beforeAll(async () => { h = await startHarness({ packSize: 3 }); });
afterAll(async () => { await h.stop(); });

const seatOf = (token, username) =>
  h.drafts[token].players.find(p => p.username === username).seat;

// The DraftState queue summary for one seat, as a client sees it.
const queueFor = (message, seatNumber) =>
  message.queues.find(q => q.seat === seatNumber);

describe('seating', () => {
  it('gives every player their own seat and a first pack', async () => {
    const players = await Promise.all(
      ['ann', 'ben', 'cid'].map(name => h.client(name))
    );
    const token = await h.startDraft(players);
    const draft = h.drafts[token];

    expect(draft.state).toBe('drafting');
    for (const p of players) await p.waitForType('Start Draft');

    const states = players.map(p => p.latestDraftState().state);
    const seatTokens = states.map(s => s.seat);
    expect(new Set(seatTokens).size).toBe(3);
    expect(states.every(s => s.round === 1)).toBe(true);
    expect(states.every(s => s.packAtHand.length === 3)).toBe(true);

    const seatNumbers = players.map(p => seatOf(token, p.username).number);
    expect(seatNumbers.sort()).toEqual([0, 1, 2]);
    for (const p of players) {
      const seat = seatOf(token, p.username);
      expect(seat.player).toBe(
        draft.players.find(x => x.username === p.username).uuid
      );
    }
  });

  it('tells a player their seat token when asked', async () => {
    const players = await Promise.all(['dan', 'eve'].map(n => h.client(n)));
    const token = await h.startDraft(players);
    const [dan] = players;

    dan.send({ type: 'Get Seat Token', token });
    const reply = await dan.waitForType('Seat token');
    expect(reply.seat).toBe(seatOf(token, 'dan').token);
  });

  it('does not let anyone join a draft that has started', async () => {
    const players = await Promise.all(['fay', 'gus'].map(n => h.client(n)));
    const token = await h.startDraft(players);
    // Free up a place in the player list so the lobby is no longer full.
    await players[1].close();
    await expect.poll(() => h.drafts[token].players.length).toBe(1);

    const late = await h.client('hal');
    late.send({ type: 'Join Lobby', token });
    await late.waitForStatus('Draft Already Started');
    expect(h.drafts[token].players.map(p => p.username))
      .not.toContain('hal');
  });
});

describe('pack passing', () => {
  it('moves a picked card to the zone and passes the pack along', async () => {
    const players = await Promise.all(
      ['ida', 'jon', 'kim'].map(name => h.client(name))
    );
    const token = await h.startDraft(players);
    const draft = h.drafts[token];
    const byseat = [...players].sort((a, b) =>
      seatOf(token, a.username).number - seatOf(token, b.username).number);
    const [first] = byseat;

    const pack = first.latestDraftState().state.packAtHand;
    const card = pack[1];
    first.send({ type: 'Pick', card: card.id, zone: 'side', token });

    const after = await first.next(
      m => m.type === 'DraftState' &&
        m.state.side.some(c => c.id === card.id),
      { label: 'DraftState with the picked card' }
    );
    expect(after.state.main).toEqual([]);
    expect(after.state.packAtHand).toEqual([]);

    // Round 1 passes to the next seat number (direction +1).
    expect(draft.direction).toBe(1);
    const next = draft.table.seat1;
    const passed = next.queue[0] || next.packAtHand;
    expect(queueFor(after, 1).queue).toBe(1);
    expect(passed.cards).toHaveLength(2);
    expect(passed.cards.map(c => c.id)).not.toContain(card.id);
    expect(passed.picks).toEqual([card.id]);
  });

  it('records the pick number and the tags sent with a pick', async () => {
    const players = await Promise.all(['lea', 'max'].map(n => h.client(n)));
    const token = await h.startDraft(players);
    const [lea] = players;
    const card = lea.latestDraftState().state.packAtHand[0];

    lea.send({ type: 'Pick', card: card.id, zone: 'main', tags: ['ramp'],
      token });
    const after = await lea.next(
      m => m.type === 'DraftState' && m.state.main.length === 1,
      { label: 'DraftState after pick' }
    );
    expect(after.state.main[0].tags).toEqual(['ramp']);
    expect(after.state.playerTags).toEqual(['ramp']);
    // Pick numbers are "15 - cards left in the pack": the server assumes
    // 15-card packs, so the first pick from a 3-card test pack is 13.
    expect(h.drafts[token].picks).toContainEqual({ id: card.id, pick: 13 });
  });
});

describe('rounds', () => {
  it('runs every round, flips direction, then moves to deckbuilding',
    async () => {
      const players = await Promise.all(['ned', 'oli'].map(n => h.client(n)));
      const token = await h.startDraft(players, { number_of_rounds: 2 });
      const draft = h.drafts[token];
      const allCards = [1, 2].flatMap(r =>
        Object.values(draft.rounds[r]).flatMap(p => p.cards.map(c => c.id)));

      const directions = new Set();
      const watcher = setInterval(() => directions.add(draft.direction), 20);
      const pickers = players.map(p => autoPick(p));
      await Promise.all(pickers.map(p => p.done));
      clearInterval(watcher);

      expect(draft.state).toBe('deckbuilding');
      expect(draft.round).toBe(3);
      expect(directions).toEqual(new Set([1, -1]));

      // Every card was drafted exactly once.
      const pools = Object.values(draft.table).map(s => s.main);
      expect(pools.every(pool => pool.length === 6)).toBe(true);
      const drafted = pools.flat().map(c => c.id).sort((a, b) => a - b);
      expect(drafted).toEqual([...allCards].sort((a, b) => a - b));

      // 2 players x 2 rounds = 4 empty packs, each with 3 picks recorded.
      expect(draft.picked_packs).toHaveLength(4);
      expect(draft.picked_packs.every(p => p.length === 3)).toBe(true);
    });

  it('drafts the commander pack before the normal rounds', async () => {
    const players = await Promise.all(['pam', 'quin'].map(n => h.client(n)));
    const token = await h.startDraft(players, {
      commander_pack_included: true,
      number_of_rounds: 1,
    });
    const draft = h.drafts[token];

    const first = players[0].latestDraftState().state;
    expect(first.round).toBe(0);
    expect(first.packAtHand.every(c => c.draft_pool === 'commander'))
      .toBe(true);

    const pickers = players.map(p => autoPick(p));
    await Promise.all(pickers.map(p => p.done));
    // 2 commander picks + 3 normal picks each.
    for (const seat of Object.values(draft.table)) {
      expect(seat.main).toHaveLength(5);
    }
    expect(draft.commanderpicks).toHaveLength(4);
    expect(draft.picks).toHaveLength(6);
  });
});

describe('deckbuilding', () => {
  async function draftToDeckbuilding(names) {
    const players = await Promise.all(names.map(n => h.client(n)));
    const token = await h.startDraft(players);
    await Promise.all(players.map(p => autoPick(p).done));
    return { players, token };
  }

  it('sets and removes commanders and moves cards between zones',
    async () => {
      const { players, token } = await draftToDeckbuilding(['rae', 'sam']);
      const [rae] = players;
      const seat = seatOf(token, 'rae');
      const [a, b, c] = seat.main;

      rae.send({ type: 'Set Commander', card: a.id, token });
      let cards = await rae.next(m => m.type === 'Picked Cards');
      expect(cards.commanders.map(x => x.id)).toEqual([a.id]);
      expect(cards.main.map(x => x.id)).toEqual([b.id, c.id]);

      rae.send({ type: 'Move Cards', cards: [b], from: 'main', to: 'side',
        token });
      cards = await rae.next(m => m.type === 'Picked Cards');
      expect(cards.main.map(x => x.id)).toEqual([c.id]);
      expect(cards.side.map(x => x.id)).toEqual([b.id]);

      rae.send({ type: 'Remove Commander', card: a.id, zone: 'side', token });
      cards = await rae.next(m => m.type === 'Picked Cards');
      expect(cards.commanders).toEqual([]);
      expect(cards.side.map(x => x.id).sort()).toEqual([a.id, b.id].sort());
    });

  it('tags cards and removes tags', async () => {
    const { players, token } = await draftToDeckbuilding(['tia', 'uma']);
    const [tia] = players;
    const [a, b] = seatOf(token, 'tia').main;

    tia.send({ type: 'Tag', cards: [a.id, b.id], tags: ['draw'], token });
    let cards = await tia.next(m => m.type === 'Picked Cards');
    expect(cards.playerTags).toContain('draw');
    expect(cards.main.filter(x => x.tags?.includes('draw'))).toHaveLength(2);

    tia.send({ type: 'Remove Tag', card: a.id, tag: 'draw', token });
    cards = await tia.next(m => m.type === 'Picked Cards');
    expect(cards.main.find(x => x.id === a.id).tags || [])
      .not.toContain('draw');
    expect(cards.main.find(x => x.id === b.id).tags).toContain('draw');
  });

  it('sends the draft data to Flask when the players agree', async () => {
    const { players, token } = await draftToDeckbuilding(['vic', 'wes']);
    const before = h.flask.draftData.length;
    players[0].send({ type: 'Draft Data Decision', decision: true, token });

    await expect.poll(() => h.flask.draftData.length).toBe(before + 1);
    const sent = h.flask.draftData.at(-1);
    expect(sent.draftDataDecision).toBe(true);
    expect(sent.packs).toHaveLength(2);
    expect(sent.pools).toHaveLength(2);
    for (const pool of sent.pools) {
      expect(pool.draftToken).toBe(token);
      expect(pool.cards).toHaveLength(3);
      expect(pool.seatToken).toBe(seatOf(token, pool.username).token);
    }
  });

  it('sends the draft data again when the database is briefly down',
    async () => {
      const saved = draftDataRetry.delaysMs;
      draftDataRetry.delaysMs = [50, 50, 50];
      try {
        const { players, token } = await draftToDeckbuilding(['xan', 'yul']);
        h.flask.config.draftDataFailures = [503, 503];
        const attempts = () => h.flask.requests
          .filter(r => r.url === '/draftdata').length;
        const before = attempts();
        players[0].send({ type: 'Draft Data Decision', decision: true, token });

        await expect.poll(() => h.flask.draftData.at(-1)?.pools[0].draftToken)
          .toBe(token);
        expect(attempts() - before).toBe(3);
      } finally {
        draftDataRetry.delaysMs = saved;
      }
    });

  it('keeps sending DraftState during deckbuilding', async () => {
    const { players } = await draftToDeckbuilding(['xia', 'yan']);
    await players[0].waitForType('Post Draft');
    // States repeat at least every 10 s to keep idle sockets open.
    await players[0].next(m => m.type === 'DraftState', { timeout: 12000 });
  }, 20000);
});
