// An id for this browser tab. It survives a page reload (sessionStorage is
// per tab), so the server can tell that a reconnecting player is the same
// one it already has in a lobby or seat, and replace the old connection
// instead of listing the player twice.
const KEY = "cubedraft-client-id";
let fallbackId = null;

const newId = () =>
  (crypto.randomUUID ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);

export const getClientId = () => {
  try {
    let id = sessionStorage.getItem(KEY);
    if (!id) {
      id = newId();
      sessionStorage.setItem(KEY, id);
    }
    return id;
  } catch {
    // Storage can be blocked; an id per page load still works, just not
    // across reloads.
    fallbackId = fallbackId || newId();
    return fallbackId;
  }
};
