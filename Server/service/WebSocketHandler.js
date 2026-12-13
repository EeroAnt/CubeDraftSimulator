import { broadcastUserlist, broadcastLobbies } from "./Broadcasts.js";
import {
  users,
  drafts,
  connections,
  intervalIDs,
  messageQueues,
  last_acked_message,
  retryCounts,
  retryTimers
} from "./State.js";
import {
  createLobby,
  joinLobby,
  startDraft,
  rejoinDraft
} from "./DraftSetup.js";
import { sendDraftData } from "./DataBaseCommunications.js";
import { parseDraftData } from "./DraftDataParser.js";
import { queueMessage, processMessageQueue } from "./Messaging.js";
import { handlePick,
  giveLastCard,
  sendCards,
  tagCards,
  removeTag,
  exportDraft
 } from "./DraftFunctions.js";
import { setCommander, removeCommander, moveCards } from "./DeckManagement.js";
import { decrypt } from "./encryption.js";
import { addNPC, removeNPC, replaceSeatWithNPC } from "./NPC.js";

export const handleClose = (uuid) => {
  clearInterval(intervalIDs[uuid]);
  const token = users[uuid]?.token;
  const draft = token ? drafts[token] : null;
  if (draft) {
    draft.players = draft.players.filter(player => player.uuid !== uuid);
    const seat = users[uuid].seat;
    if (seat) {
      if (draft.allow_npc_only && draft.state === 'drafting') {
        replaceSeatWithNPC(draft, seat);
      } else {
        seat.player = "";
      }
    } else {
      console.log("Not seated");
    }
    broadcastUserlist(draft);
  }
  console.log(`Connection closed: ${uuid}`);
  delete users[uuid];
  delete connections[uuid];
};

export async function handleMessage(message, uuid) {

  const decryptedMessage = decrypt(
    message.toString(),
    process.env.MY_ENCRYPTION
  );
  const data = JSON.parse(decryptedMessage);

  // Identifies the browser tab across reconnects; see evictStaleEntries.
  if (data.clientId && users[uuid]) {
    users[uuid].clientId = data.clientId;
  }

  // console.log("Message from: " + uuid);
  // console.log(data.type);
  switch (data.type) {
    case "Connect":
      console.log("New connection: " + uuid);
      break;

    case "Login":
      users[uuid].username = data.username;
      users[uuid].token = "";
      console.log("Login: " + data.username);
      break;

    case "Create Lobby":
      createLobby(data, uuid);
      break;

    case "Get Lobbies":
      users[uuid].draftSelection = true;
      broadcastLobbies();
      break;

    case "Join Lobby":
      joinLobby(data, uuid);
      break;

    case "Rejoin Lobby":
      if (data.token && drafts[data.token]) {

        users[uuid].username = data.username;
        console.log("Login: " + data.username);
        joinLobby(data, uuid);

      } else {
        const message = { status: 'No Draft' };
        queueMessage(uuid, message);
      }
      break;

    case "Start Draft":
      startDraft(data);
      break;

    case "Pick":
      handlePick(data, drafts[data.token], users[uuid].seat, uuid);
      break;
    
    case "Tag":
      await tagCards(data, users[uuid].seat);
      sendCards(uuid, users[uuid].seat);
      break;
    
    case "Remove Tag":
      await removeTag(data, users[uuid].seat);
      sendCards(uuid, users[uuid].seat);
      break;

    case "Give Last Card":
      giveLastCard(drafts[data.token], users[uuid].seat.packAtHand);
      break;

    case "Set Commander":
      setCommander(data, users[uuid].seat);
      if (drafts[data.token].state === "deckbuilding") {
        sendCards(uuid, users[uuid].seat);
      }
      break;

    case "Remove Commander":
      removeCommander(data, users[uuid].seat);
      if (drafts[data.token].state === "deckbuilding") {
        sendCards(uuid, users[uuid].seat);
      }
      break;

    case "Move Cards":
      moveCards(data, users[uuid].seat);
      if (drafts[data.token].state === "deckbuilding") {
        sendCards(uuid, users[uuid].seat);
      }
      break;

    case "Rejoin Draft":

      if (data.token && drafts[data.token]) {
        users[uuid].username = data.username;
        users[uuid].token = "";
        console.log("Login: " + data.username);

        rejoinDraft(data, uuid);
      } else {
        const message = { status: 'No Draft' };
        queueMessage(uuid, message);
      }
      break;

    case "Draft Data Decision":
      const draftData = parseDraftData(drafts[data.token], data.decision);
      sendDraftData(draftData);
      break;
    case "Get Seat Token":
      const message = {
        status: 'OK',
        type: 'Seat token',
        seat: users[uuid].seat.token
      };
      queueMessage(uuid, message);
      break;
    case "Add NPC":
      addNPC(drafts[data.token]);
      break;
    case "Remove NPC":
      removeNPC(drafts[data.token]);
      break;
    case "Export Draft":
      exportDraft(drafts[data.token], uuid);
      break;
    case "Ack":
      if (last_acked_message[uuid] === data.ackToken) {
        clearTimeout(retryTimers[uuid]);
        messageQueues[uuid].shift();
        last_acked_message[uuid] = null;
        retryCounts[uuid] = 0;
        processMessageQueue(uuid);
      }
      break;
    default:
      console.log("Unknown message type: " + JSON.stringify(data));
      break;
  }
}