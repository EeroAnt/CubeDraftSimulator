import { handleClose, handleMessage } from './WebSocketHandler.js';
import {
  connections,
  users,
  intervalIDs,
  messageQueues
} from './State.js';
import http from 'http';
import { WebSocketServer } from 'ws';
import { v4 as uuidv4 } from 'uuid';
import { broadcastLobbies } from './Broadcasts.js';
import { processMessageQueue } from './Messaging.js';

// How often the server pings every client. A client that has not answered
// the previous ping by the next one is treated as gone and its connection is
// terminated, which runs handleClose. The pings also keep otherwise quiet
// connections (e.g. a host waiting in a lobby) from being dropped as idle.
export const HEARTBEAT_INTERVAL_MS = 30_000;

// Starts the HTTP + WebSocket server. Resolves once it is listening, with
// the port it got (pass port 0 to get a free one) and a close function.
export function startServer({
  port = 3001,
  host = '0.0.0.0',
  heartbeatMs = HEARTBEAT_INTERVAL_MS
} = {}) {
  const server = http.createServer();
  const wsServer = new WebSocketServer({ server: server });

  wsServer.on('connection', (connection) => {

    const uuid = uuidv4();
    connections[uuid] = connection;
    messageQueues[uuid] = [];
    intervalIDs[uuid] = setInterval(() => processMessageQueue(uuid), 200);
    users[uuid] = {
      uuid: uuid,
      username: "",
      token: ""
    };

    connection.isAlive = true;
    connection.on("pong", () => { connection.isAlive = true; });
    connection.on("message", message => handleMessage(message, uuid));
    connection.on("close", () => handleClose(uuid));
  });

  wsServer.on('error', (error) => {
    console.error('WebSocket server error:', error);
  });

  server.on('error', (error) => {
    console.error('HTTP server error:', error);
  });

  intervalIDs['Lobby Broadcasts'] = setInterval(() =>
    broadcastLobbies(), 2000);

  // Without this a connection that died silently (the network dropped it
  // without a close frame) stays in its lobby or seat as a ghost player.
  intervalIDs['Heartbeat'] = setInterval(() => {
    wsServer.clients.forEach(client => {
      if (client.isAlive === false) {
        client.terminate();
        return;
      }
      client.isAlive = false;
      client.ping();
    });
  }, heartbeatMs);

  const close = () => new Promise((resolve) => {
    clearInterval(intervalIDs['Lobby Broadcasts']);
    clearInterval(intervalIDs['Heartbeat']);
    wsServer.clients.forEach(client => client.terminate());
    wsServer.close(() => server.close(() => resolve()));
  });

  return new Promise((resolve) => {
    server.listen(port, host, () => {
      const actualPort = server.address().port;
      console.log(`Server listening on port ${actualPort}`);
      resolve({ port: actualPort, close });
    });
  });
}
