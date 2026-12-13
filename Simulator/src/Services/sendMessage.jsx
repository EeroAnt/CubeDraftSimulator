import { encrypt } from "./Encryption";
import { getClientId } from "./ClientId";

export function sendMessage(connection, message) {
  // Every message carries the tab's clientId; see ClientId.js.
  const parsed = JSON.stringify({ ...message, clientId: getClientId() })
  const key = import.meta.env.VITE_MY_ENCRYPTION;
  const encryptedMessage = encrypt(parsed, key);
  connection.sendMessage(encryptedMessage);
}
