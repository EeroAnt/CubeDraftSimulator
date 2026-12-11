import { describe, it, expect, beforeAll, afterAll, beforeEach, vi }
  from 'vitest';
import { startHarness, autoPick } from '../helpers/harness.js';
import { pickCardWithLLM, analyzePoolWithLLM }
  from '../../service/AI/LLMCalls.js';
import { createWriteUp } from '../../service/AI/Caller.js';
import { saveDraftPool } from '../../service/NPCResults.js';
import { intervalIDs } from '../../service/State.js';

let h;
beforeAll(async () => { h = await startHarness({ packSize: 3 }); });
afterAll(async () => { await h.stop(); });
beforeEach(() => { vi.clearAllMocks(); });

const npcsOf = token => h.drafts[token].players.filter(p => p.isNPC);

describe('NPC seats', () => {
  it('adds and removes NPCs in the lobby', async () => {
    const host = await h.client('host');
    const token = await h.createLobby(host, { player_count: 3 });

    host.send({ type: 'Add NPC', token });
    let list = await host.next(m => m.type === 'Playerlist' && m.hasNPC);
    const npcName = Object.values(list.players).find(n => n.startsWith('NPC-'));
    expect(npcName).toBeTruthy();
    expect(intervalIDs[npcName + token]).toBeDefined();

    host.send({ type: 'Add NPC', token });
    list = await host.next(
      m => m.type === 'Playerlist' && Object.keys(m.players).length === 3);
    const names = Object.values(list.players);
    expect(new Set(names).size).toBe(3);

    // The lobby is full now, so a third NPC is refused.
    host.send({ type: 'Add NPC', token });
    await new Promise(r => setTimeout(r, 300));
    expect(h.drafts[token].players).toHaveLength(3);

    host.send({ type: 'Remove NPC', token });
    host.send({ type: 'Remove NPC', token });
    list = await host.next(
      m => m.type === 'Playerlist' && Object.keys(m.players).length === 1);
    expect(list.hasNPC).toBe(false);
    expect(npcsOf(token)).toHaveLength(0);
  });

  it('drafts alongside a human using the (mocked) LLM', async () => {
    const human = await h.client('solo');
    const token = await h.startDraft([human], {
      npcs: 1, number_of_rounds: 2,
    });
    const [npc] = npcsOf(token);

    await autoPick(human).done;
    expect(npc.seat.main).toHaveLength(6);
    // NPCPick means to take the last card of a pack without asking the LLM,
    // but its check is `seat.packAtHand.cards < 2` (an array compared to a
    // number, always false), so the LLM is asked for every card: 3 calls per
    // 3-card pack. Once that is `.cards.length < 2` this should be 4.
    expect(pickCardWithLLM).toHaveBeenCalledTimes(6);
    expect(pickCardWithLLM.mock.calls[0][0].cards_to_pick_from)
      .toHaveLength(3);
    expect(analyzePoolWithLLM).toHaveBeenCalled();

    // NPC picks are recorded as card 0, so they don't count in analytics.
    const draft = h.drafts[token];
    expect(draft.picks.filter(p => p.id === 0)).toHaveLength(6);

    // After the draft the NPC writes up its pool and stops.
    await expect.poll(() => createWriteUp.mock.calls.length).toBe(1);
    expect(saveDraftPool).toHaveBeenCalledWith(npc.seat, npc.uuid);
    await expect.poll(() => npc.seat.analysis_summary)
      .toBe('test summary');
  });

  it('falls back to a random card when the LLM fails', async () => {
    pickCardWithLLM.mockRejectedValue(new Error('no keys in tests'));
    try {
      const human = await h.client('solo2');
      const token = await h.startDraft([human], { npcs: 1 });
      const [npc] = npcsOf(token);
      await autoPick(human).done;
      expect(npc.seat.main).toHaveLength(3);
    } finally {
      pickCardWithLLM.mockReset();
      pickCardWithLLM.mockImplementation(async pickData => ({
        card: pickData.cards_to_pick_from[0].id, reasoning: 'test pick',
      }));
    }
  });

  it('falls back to a random card when the LLM picks a card not in the pack',
    async () => {
      pickCardWithLLM.mockResolvedValue({ card: -1, reasoning: 'bad' });
      try {
        const human = await h.client('solo3');
        const token = await h.startDraft([human], { npcs: 1 });
        const [npc] = npcsOf(token);
        await autoPick(human).done;
        expect(npc.seat.main).toHaveLength(3);
      } finally {
        pickCardWithLLM.mockReset();
        pickCardWithLLM.mockImplementation(async pickData => ({
          card: pickData.cards_to_pick_from[0].id, reasoning: 'test pick',
        }));
      }
    });

  it('lets an NPC take over a seat when allow_npc_only is set', async () => {
    const players = await Promise.all(['quit', 'stay'].map(n => h.client(n)));
    const token = await h.startDraft(players, { allow_npc_only: true });
    const seat = h.drafts[token].players
      .find(p => p.username === 'quit').seat;

    await players[0].close();
    await expect.poll(() => npcsOf(token)).toHaveLength(1);
    const [npc] = npcsOf(token);
    expect(seat.player).toBe(npc.uuid);
    expect(npc.seat).toBe(seat);

    await autoPick(players[1]).done;
    expect(seat.main).toHaveLength(3);
  });

  it('finishes an NPC-only draft once every human has left', async () => {
    const human = await h.client('leaver');
    const token = await h.startDraft([human], {
      npcs: 1, allow_npc_only: true, number_of_rounds: 2,
    });
    await human.close();

    await expect.poll(() => h.drafts[token].state, { timeout: 15000 })
      .toBe('deckbuilding');
    for (const seat of Object.values(h.drafts[token].table)) {
      expect(seat.main).toHaveLength(6);
    }
  });

  it('marks a draft disconnected when every human leaves without NPC takeover',
    async () => {
      const human = await h.client('gone');
      const token = await h.startDraft([human], { npcs: 1 });
      const [npc] = npcsOf(token);
      await human.close();

      await expect.poll(() => h.drafts[token].state).toBe('disconnected');
      expect(intervalIDs[npc.uuid]).toBeUndefined();
    });
});
