const LOCAL_HOSTS = new Set(["", "localhost", "127.0.0.1", "[::1]"]);

/** The page is open on the machine that serves it, not under a public name. */
export function isLocalPage(): boolean {
  return LOCAL_HOSTS.has(globalThis.location?.hostname ?? "");
}
