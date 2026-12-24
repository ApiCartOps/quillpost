// Small HTML pages with a strict content security policy.
import crypto from "node:crypto";

/** Clerk's publishable key is public: it is the frontend host, base64. */
export const publishableKey = (issuer) =>
  `pk_${issuer.endsWith(".clerk.accounts.dev") ? "test" : "live"}_${Buffer.from(`${new URL(issuer).host}$`).toString("base64")}`;

export const escape = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function page(title, body, { status = 200, script, issuer, publishableKey, headers = {}, width = "32rem" } = {}) {
  const nonce = crypto.randomBytes(16).toString("base64");
  const scripts = script
    ? `<script nonce="${nonce}" crossorigin="anonymous" data-clerk-publishable-key="${escape(publishableKey)}" src="${escape(issuer)}/npm/@clerk/clerk-js@5/dist/clerk.browser.js"></script><script nonce="${nonce}">${script}</script>`
    : "";
  const csp = ["default-src 'none'", "base-uri 'none'", "frame-ancestors 'none'", "form-action 'self'", "style-src 'unsafe-inline'",
    ...(script ? [`script-src 'nonce-${nonce}' 'strict-dynamic'`, `connect-src 'self' ${issuer}`, `frame-src ${issuer} https://challenges.cloudflare.com`, "img-src https://img.clerk.com blob:", "worker-src 'self' blob:"] : [])];
  return new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escape(title)}</title>
<body style="font:16px system-ui;max-width:${width};margin:3rem auto;padding:0 1rem"><h1>${escape(title)}</h1>${body}${scripts}`, {
    status,
    headers: { "content-type": "text/html; charset=utf-8", "content-security-policy": csp.join("; "), "cache-control": "no-store", "referrer-policy": "no-referrer", ...headers },
  });
}
