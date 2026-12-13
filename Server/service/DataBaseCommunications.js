import axios from 'axios';
import { drafts, users } from './State.js';

export async function getDraft(
  token,
  player_count,
  uuid,
  commander_packs_included,
  normal_rounds,
  multi_ratio,
  generic_ratio,
  colorless_ratio,
  land_ratio,
  partner_rules
) {

  console.log("Getting Draft");
  try {
    const response = await axios.get(
      process.env.FLASK_URL +
      `/${player_count}` +
      `/${token}` +
      `/${commander_packs_included}` +
      `/${normal_rounds}` +
      `/${multi_ratio}/` +
      `${generic_ratio}/` +
      `${colorless_ratio}/` +
      `${land_ratio}`
    );
    const data = response.data;
    if (data.state === "Setup Complete") {
      drafts[token] = {
        token: token,
        player_count: player_count,
        players: [users[uuid]],
        round: -1 * commander_packs_included,
        direction: -1,
        picks: {},
        commanderpicks: {},
        picked_packs: [],
        partner_rules: partner_rules
      };

      drafts[token].table = data.table;
      drafts[token].rounds = data.rounds;
      drafts[token].state = data.state;

      const message = { status: "Setup OK" };
      return message;

    } else if (data.state === "Setup Failed") {
      console.log(data);
      const message = { status: "Setup Failed", errors: data.errors };
      users[uuid].token = "";
      return message;

    } else {
      const message = { status: "Setup Failed", error: "Unknown Error" };
      return message;

    }
  } catch (error) {
    console.error('Error getting draft:', error);
  }
}

// Waits between attempts to send draft data, about 2 minutes in total: long
// enough for the database to come back after a restart (e.g. one forced by
// running out of memory). Tests swap in short delays.
export const draftDataRetry = {
  delaysMs: [5_000, 10_000, 20_000, 30_000, 60_000]
};

// A network error (Flask down or restarting) or one of these statuses means
// nothing was stored, so the same data can be sent again. Flask answers 503
// when it cannot reach the database. Anything else (e.g. a 500 from bad data)
// is not retried, since a retry could store the same rows twice.
const RETRYABLE_STATUSES = new Set([502, 503, 504]);

function isRetryable(error) {
  if (!error.response) return true;
  return RETRYABLE_STATUSES.has(error.response.status);
}

// Resolves to true once Flask has the data, false when it gave up.
export async function sendDraftData(data) {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await axios.post(process.env.FLASK_URL + '/draftdata', data, {
        headers: {
          'Content-Type': 'application/json'
        }
      });
      console.log(res.data);
      return true;
    } catch (error) {
      const delay = draftDataRetry.delaysMs[attempt];
      if (!isRetryable(error) || delay === undefined) {
        console.error('Error sending data, giving up:', error.message);
        // Logged in full so the draft can still be stored by hand.
        console.error('Unsent draft data:', JSON.stringify(data));
        return false;
      }
      console.error(`Error sending data (${error.message}), retrying in ${delay} ms`);
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }
}