import { base } from "./base";
import { queryClient } from "./queryClient";

const RECONNECT_MS = 1000;
const BUSY_RETRY_MS = 100;

let source: EventSource | null = null;
let reconnectTimer: number | undefined;
let refreshTimer: number | undefined;

/**
 * Refetches what is on screen. It waits its turn, because restarting a refetch
 * that a mutation is awaiting would run its onSuccess before the data is in.
 */
function refresh(): void {
  window.clearTimeout(refreshTimer);
  if (queryClient.isMutating() > 0 || queryClient.isFetching() > 0) {
    refreshTimer = window.setTimeout(refresh, BUSY_RETRY_MS);
    return;
  }
  void queryClient.invalidateQueries();
}

function disconnect(): void {
  window.clearTimeout(reconnectTimer);
  source?.close();
  source = null;
}

function connect(): void {
  disconnect();
  source = new EventSource(base + "/api/events");
  // Also catches up on anything missed while disconnected.
  source.onopen = refresh;
  source.addEventListener("change", refresh);
  source.onerror = () => {
    // Browsers retry a dropped connection, but give up on an error response,
    // which is what Vite's proxy sends while the server restarts.
    if (source?.readyState !== EventSource.CLOSED) return;
    reconnectTimer = window.setTimeout(connect, RECONNECT_MS);
  };
}

/**
 * Keeps the page current when an agent or another tab changes the data. Hidden
 * tabs disconnect, as browsers allow only about six connections per server.
 */
export function startLiveUpdates(): void {
  const sync = () => (document.hidden ? disconnect() : connect());
  document.addEventListener("visibilitychange", sync);
  sync();
}
