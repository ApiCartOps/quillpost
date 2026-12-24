// OAuth protected resource metadata (RFC 9728), so MCP clients can find the sign-in server.
import { protectedResourceHandler } from "mcp-handler";
import { settings } from "../lib/auth.js";

const config = settings();
const metadata = config && protectedResourceHandler({ authServerUrls: [config.issuer], resourceUrl: config.resource });

export default {
  fetch: async (request) => metadata ? metadata(request) : new Response("Sign-in is not configured.", { status: 503 }),
};
