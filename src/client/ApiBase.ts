import { ClientEnv } from "./ClientEnv";
import { isLocalPage } from "./LocalPage";

// The account/shop API origin (api.<audience>). Lives apart from Api.ts so
// modules that Api.ts itself depends on (ServerList) can reach it without an
// import cycle; Api.ts re-exports both for its existing importers.

export function getApiBase() {
  const domainname = getAudience();

  if (domainname === "localhost") {
    const apiDomain = process.env.API_DOMAIN;
    if (apiDomain) {
      return `https://${apiDomain}`;
    }
    const apiHost = localStorage.getItem("apiHost");
    if (apiHost) return apiHost;
    if (!isLocalPage()) {
      // A dev server shared under a public name has no API. The visitor's own
      // localhost must not be asked instead: the browser holds that request
      // back (a permission prompt) or it hangs, and creating or joining a
      // lobby waits for it. Browsers refuse port 1 at once, without a request.
      return `https://${globalThis.location.hostname}:1`;
    }
    return "http://localhost:8787";
  }

  return `https://api.${domainname}`;
}

export function getAudience() {
  // Sourced from BOOTSTRAP_CONFIG (server/desktop-injected) rather than
  // window.location, so the desktop app (app://openfront) targets real infra.
  return ClientEnv.jwtAudience();
}
