import { checkIfRoundIsDone } from "./Utils.js";
import {
  broadcastDraftStatus,
  broadcastUserlist,
} from "./Broadcasts.js";
import { drafts, intervalIDs } from "./State.js";

// How often an open lobby resends its player list (see checkDraftStatus).
export const LOBBY_REFRESH_MS = 20_000;

export function checkDraftStatus(draft) {
  const nonNPCPlayers = draft.players.filter(player => !player.isNPC);
  const canRun = nonNPCPlayers.length > 0 || draft.allow_npc_only;   // add

  if (draft.state === 'drafting' && canRun) {                        // changed
    if (checkIfRoundIsDone(draft.table)) {
      draft.round++;
      if (draft.round <= draft.last_round) {
        goToNextRound(draft);
      } else {
        console.log(`Draft ${draft.token} ended successfully`);
        draft.state = 'deckbuilding';
        broadcastDraftStatus(draft, "Post Draft");
        // Keep the draft interval running: its DraftState broadcasts keep the
        // WebSocket from going idle while players build their decks.
      }
    } else {
      dealPacks(draft);
    }
  } else if (nonNPCPlayers.length === 0 && draft.state === 'drafting' && !draft.allow_npc_only) {  // changed
    clearNPCIntervals(draft);
    draft.state = 'disconnected';
    console.log(`Draft ${draft.token} disconnected`);
    clearInterval(intervalIDs[draft.token]);
  } else if (draft.state === 'done') {
    clearNPCIntervals(draft);
    console.log(`Draft ${draft.token} ended`);
    clearInterval(intervalIDs[draft.token]);
    broadcastDraftStatus(draft, "End Draft");
  } else if (nonNPCPlayers == 0 && draft.state === 'Setup Complete') {
    console.log(`Lobby ${draft.token} empty`);
    clearNPCIntervals(draft);
    console.log(`Deleting lobby ${draft.token}`);
    delete drafts[draft.token];
    clearInterval(intervalIDs[draft.token]);
  } else if (draft.state === 'Setup Complete' &&
    Date.now() - (draft.lastUserlistAt || 0) >= LOBBY_REFRESH_MS) {
    // Players can wait in a lobby for a long time with nothing happening.
    // Resending the list keeps their connections busy and puts right a
    // list that missed an update.
    broadcastUserlist(draft);
  } else if (nonNPCPlayers.length == 0) {
    clearNPCIntervals(draft);
    clearInterval(intervalIDs[draft.token]);
    console.log(`Draft ${draft.token} abandoned`);
  }
}

function goToNextRound(draft) {
  console.log('round:', draft.round);
  draft.direction *= -1;
  // Deal by seat, not by player: a player who is disconnected is missing
  // from draft.players, but their seat still gets its pack.
  for (let i = 0; i < draft.player_count; i++) {
    const pack = [draft.rounds[draft.round][`pack${i}`]];

    draft.table[`seat${i}`].queue = pack;
  }
}

function dealPacks(draft) {
  for (const seat in draft.table) {
    if (draft.table[seat].packAtHand.cards.length === 0 &&
      draft.table[seat].queue.length > 0) {
      draft.table[seat].packAtHand = draft.table[seat].queue.shift();
    }
  }
}

function clearNPCIntervals(draft) {
  draft.players.forEach(player => {
    if (player.isNPC && intervalIDs[player.uuid]) {
      clearInterval(intervalIDs[player.uuid]);
      delete intervalIDs[player.uuid];
    }
  });
}