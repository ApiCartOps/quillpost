// Accept only Clerk access tokens that were issued for this server, to its one owner.
import { createRemoteJWKSet, jwtVerify } from "jose";

export const METADATA_PATH = "/.well-known/oauth-protected-resource/quillpost";

/** None of these are secrets. Returns null unless all three are set. */
export function settings(env = process.env) {
  const { CLERK_ISSUER: issuer, OWNER_USER_ID: owner, PUBLIC_URL: resource } = env;
  return issuer && owner && resource ? { issuer: issuer.replace(/\/$/, ""), owner, resource } : null;
}

export function createVerifier({ issuer, owner, resource }, keys = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`))) {
  return async (_request, token) => {
    if (!token) return undefined;
    try {
      // The audience check is what refuses Clerk session tokens and tokens issued for another server.
      const { payload } = await jwtVerify(token, keys, {
        issuer, audience: resource, subject: owner, algorithms: ["RS256"], requiredClaims: ["exp"],
      });
      return {
        token,
        clientId: String(payload.client_id ?? payload.azp ?? "unknown"),
        scopes: String(payload.scope ?? "").split(" ").filter(Boolean),
        expiresAt: payload.exp,
      };
    } catch {
      return undefined; // Never log the error: it can carry the token's claims.
    }
  };
}

/** A browser session of the owner, for this server's own web pages. Not an OAuth access token. */
export function createSessionVerifier({ issuer, owner, resource }, keys = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`))) {
  return async (token) => {
    if (!token) return false;
    try {
      const { payload } = await jwtVerify(token, keys, { issuer, subject: owner, algorithms: ["RS256"], requiredClaims: ["exp", "sid", "azp"] });
      return payload.azp === new URL(resource).origin && !payload.aud && !payload.client_id;
    } catch {
      return false;
    }
  };
}
