import { users, drafts, intervalIDs, connections } from "./State.js";
import { getDraft } from "./DataBaseCommunications.js";
import { queueMessage } from "./Messaging.js";
import {
  broadcastUserlist,
  broadcastDraftStatus,
  broadcastDraftState
} from "./Broadcasts.js";
import { shuffleArray } from "./Utils.js";
import { checkDraftStatus } from "./DraftStatus.js";
import { sendCards } from "./DraftFunctions.js";

export async function createLobby(data, uuid) {

  if (users[uuid].token === "") {

    users[uuid].token = data.token;
    const commander_pack_included = data.commander_pack_included ? 1 : 0;

    try {
      const message = await getDraft(
        data.token,
        data.player_count,
        uuid,
        commander_pack_included,
        data.number_of_rounds,
        data.multi_ratio,
        data.generic_ratio,
        data.colorless_ratio,
        data.land_ratio,
        data.partner_rules
      );

      queueMessage(uuid, message);

      if (message.status === "Setup OK") {
        drafts[data.token].allow_npc_only = !!data.allow_npc_only;   // add
        broadcastUserlist(drafts[data.token]);
        intervalIDs[data.token] = setInterval(() =>
          checkDraftStatus(drafts[data.token]), 5000);
      }

    } catch (error) {

      console.log(error);

    }

  } else {
    console.log("Wait for setting up the draft");
  }
};

// A browser tab sends the same clientId on every connection, so a player
// who reloads (or whose connection dropped) comes back with a new uuid but
// the same clientId. Their old entry may still be in the draft if the server
// has not noticed that the old connection is dead; drop it so the player
// isn't listed twice and doesn't take up a second place in the lobby.
function evictStaleEntries(draft, uuid) {
  const clientId = users[uuid]?.clientId;
  if (!clientId) return;

  const stale = draft.players.filter(player =>
    !player.isNPC && player.uuid !== uuid && player.clientId === clientId);

  stale.forEach(player => {
    console.log(`Replacing stale connection ${player.uuid} in ${draft.token}`);
    draft.players = draft.players.filter(p => p.uuid !== player.uuid);
    if (player.seat && player.seat.player === player.uuid) {
      player.seat.player = "";
    }
    // Detach it from the draft first, so that handleClose for the old
    // connection doesn't touch the lobby or the seat again.
    player.token = "";
    player.seat = undefined;
    // 4000 tells the browser not to reconnect: a newer connection from the
    // same tab (or a duplicate of it) has taken over.
    connections[player.uuid]?.close(4000, "Replaced by a newer connection");
  });
}

export function joinLobby(data, uuid) {

  const draft = drafts[data.token];

  if (!draft) {

    const message = { status: 'No Draft Found With That Token' };
    queueMessage(uuid, message);

  } else if (draft.state !== 'Setup Complete') {

    const message = { status: 'Draft Already Started' };
    queueMessage(uuid, message);

  } else if (draft.players.some(player => player.uuid === uuid)) {

    // Already in this lobby (e.g. a repeated Join): just resend the list.
    broadcastUserlist(draft);

  } else {

    evictStaleEntries(draft, uuid);

    if (draft.players.length >= draft.player_count) {
      const message = { status: 'Lobby Full' };
      queueMessage(uuid, message);
      return;
    }

    users[uuid].draftSelection = false;
    users[uuid].token = data.token;
    draft.players = draft.players.concat(users[uuid]);
    broadcastUserlist(draft);

  }
};

export function startDraft(data) {

  if (drafts[data.token].state === "Setup Complete") {

    drafts[data.token].state = 'drafting';
    broadcastDraftStatus(drafts[data.token], "Start Draft");
    shuffleArray(drafts[data.token].players);
    drafts[data.token].picks = [];
    drafts[data.token].commanderpicks = [];
    drafts[data.token].picked_packs = [];
    drafts[data.token].last_round =
      Math.max(...Object.keys(drafts[data.token].rounds).map(Number));

    for (let i = 0; i < drafts[data.token].player_count; i++) {
      drafts[data.token].table[`seat${i}`].player =
        drafts[data.token].players[i].uuid;

      const player = drafts[data.token].players[i];

      player.seat = drafts[data.token].table[`seat${i}`];
      player.seat.number = i;
      player.seat.commanders = [];
      player.seat.playerTags = [];

    }
  }

  checkDraftStatus(drafts[data.token]);
  startDraftInterval(data.token);
};

// (Re)starts the draft's 500ms loop. It also runs during deckbuilding, where
// its DraftState broadcasts keep idle WebSocket connections alive.
function startDraftInterval(token) {
  if (intervalIDs[token]) {
    clearInterval(intervalIDs[token]);
  }

  intervalIDs[token] = setInterval(() => {
    // console.log('checking draft status', drafts[token].token);
    checkDraftStatus(drafts[token]);
    broadcastDraftState(drafts[token]);
  }, 500);
}

export function rejoinDraft(data, uuid) {

  const draft = drafts[data.token];
  if (!draft) return;

  // Frees the seat if this same tab still holds it on a dead connection.
  evictStaleEntries(draft, uuid);

  // Only hand back a seat that matches the token and is free. Anyone else
  // would join the draft without a seat, which breaks the draft loop.
  const seat = Object.values(draft.table).find(
    seat => seat.token === data.seat && seat.player === ""
  );
  if (!seat) {
    console.log(`No free seat ${data.seat} in draft ${data.token}`);
    queueMessage(uuid, { status: 'No Draft' });
    return;
  }

  users[uuid].token = data.token;
  seat.player = uuid;
  users[uuid].seat = seat;
  draft.players = draft.players.concat(users[uuid]);
  if (draft.state === 'drafting') {
    broadcastUserlist(draft);
  }

  if (draft.state === 'deckbuilding') {
    console.log('joining deckbuilding');
    const message = { status: 'OK', type: 'Deckbuilding' };
    queueMessage(uuid, message);
    sendCards(uuid, users[uuid].seat);
    // The loop stops when every human has left (e.g. the last player
    // reloaded the page), so restart it for the returning player.
    startDraftInterval(data.token);
  }
};
