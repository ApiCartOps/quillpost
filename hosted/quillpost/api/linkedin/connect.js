// GET: the page where the owner signs in and starts the LinkedIn connection.
import { settings } from "../../lib/auth.js";
import { linkedin } from "../../lib/linkedin.js";
import { page } from "../../lib/page.js";

const SCRIPT = `
addEventListener("load", async () => {
  const status = document.getElementById("status"), button = document.getElementById("go");
  await Clerk.load();
  if (!Clerk.user) { status.textContent = "Sign in first."; button.textContent = "Sign in"; button.hidden = false;
    button.onclick = () => Clerk.redirectToSignIn({ signInForceRedirectUrl: location.href }); return; }
  status.textContent = "Signed in."; button.textContent = "Connect LinkedIn"; button.hidden = false;
  button.onclick = async () => {
    const r = await fetch(location.pathname.replace(/connect$/, "start"), { method: "POST", headers: { authorization: "Bearer " + await Clerk.session.getToken() } });
    if (!r.ok) { status.textContent = r.status === 401 ? "This account is not the owner." : "Could not start. Try again."; return; }
    location.assign((await r.json()).url);
  };
});`;

/** Clerk's publishable key is public: it is the frontend host, base64. */
export const publishableKey = (issuer) =>
  `pk_${issuer.endsWith(".clerk.accounts.dev") ? "test" : "live"}_${Buffer.from(`${new URL(issuer).host}$`).toString("base64")}`;

export default {
  fetch: async () => {
    const config = settings();
    if (!config || !linkedin()) return page("Not ready", "<p>LinkedIn is not configured on the server yet.</p>", { status: 503 });
    return page("Connect LinkedIn", '<p id="status">Loading…</p><button id="go" hidden></button>',
      { script: SCRIPT, issuer: config.issuer, publishableKey: publishableKey(config.issuer) });
  },
};
