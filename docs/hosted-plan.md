# Plan: hosted MCP servers, starting with Quillpost

Status: proposal. Nothing here is built.

Several MCP servers on Vercel under one domain, each at its own path, for example `mcp.junkwebhosting.net/quillpost`. Quillpost is the first. Several client apps can connect to each. The local stdio server stays as it is.

**What changes for security:** the LinkedIn client secret and token move from your computer to your Vercel project and database.

## Layout

| URL | Serves |
|---|---|
| `mcp.junkwebhosting.net/quillpost` | Quillpost MCP endpoint |
| `mcp.junkwebhosting.net/quillpost/approve/<id>` | Approval page |
| `mcp.junkwebhosting.net/quillpost/linkedin/callback` | LinkedIn callback |
| `mcp.junkwebhosting.net/.well-known/oauth-protected-resource/quillpost` | OAuth discovery for that endpoint |
| `mcp.junkwebhosting.net/<name>` | The next server, same pattern |

- **One Vercel project per server,** plus a small router project that owns the domain and rewrites each path to its project. Each server keeps its own secrets, storage and deploys.
- **Adding a server:** create its project, add its rewrites in the router, including its discovery path, and register it for sign-in.
- **Tokens:** each endpoint is its own OAuth resource. A token issued for one must be refused by the others. Confirm in step 2 that Clerk can do this.
- **Shared origin:** paths on one domain share a browser origin, so a flaw in one server's web pages can reach another's, including its approval page. Host only your own code here. Use subdomains such as `quillpost.junkwebhosting.net` if you ever host someone else's.

## Scope

**In:** one owner; text, style and link posts; preview; drafts; history; publishing after approval on a web page.

**Images:** one per post, PNG, JPEG or GIF up to 4 MB, attached by the owner on the approval page. It is sent to LinkedIn on Publish and never stored.

**Dashboard:** `/quillpost/dashboard` lists published posts with impressions, reactions, comments and reposts, signed in as the owner. LinkedIn gives post statistics only to approved partner apps, so the owner enters the numbers, on the page or through `quillpost_stats_record`.

**Out for now:** documents, video, scheduling, delete, comments, reactions, more than one LinkedIn account.

## Hosts

All hosts use `https://mcp.junkwebhosting.net/quillpost`, over Streamable HTTP, and sign in with OAuth.

| Host | Sign-in notes | Status |
|---|---|---|
| Claude web | Custom connector with the URL | Connected; preview and whoami worked |
| Claude Desktop, mobile, Cowork, Duet | Same connector as Claude web | Not tested |
| Claude Code | `claude mcp add --transport http` | Fails on the owner's PC while reading Clerk's metadata; cause not found |
| VS Code | Add an HTTP server with the URL. VS Code publishes a client metadata document (redirects `http://127.0.0.1:33418/` and `https://vscode.dev/redirect`), which Clerk accepts in principle | Connected |
| Cursor | No metadata document support, per Cursor's forum. Needs a client ID made in Clerk and set under `auth.CLIENT_ID`, or dynamic registration, which is off | Not set up |
| ChatGPT | Supports metadata documents. OpenAI's help lists custom servers for Business and Enterprise/Edu, on the web | Not tested |

The first release must pass with Claude web and Claude Code. The others are added one at a time.

## Design

```
MCP host ──OAuth──> Clerk
   │
   └─ /quillpost (Vercel) ──> database: drafts, pending posts, history, LinkedIn token
                                 │
You ── /quillpost/approve/<id> (signed in) ┴──> LinkedIn API
```

- **Sign-in:** Clerk issues tokens; `mcp-handler` checks them. Only your Clerk user ID is allowed, because open client registration lets any client ask. Support Client ID Metadata Documents, with Dynamic Client Registration as the fallback.
- **Approval:** the agent cannot publish. `quillpost_submit` saves a pending post and returns a link. You open it, check the exact text and visibility, and press Publish. Hosts differ in how they handle approvals, and some agents act on their own, so an `approved: true` flag is not enough here.
- **No double posts:** Publish claims the pending post atomically before calling LinkedIn. A failed publish is shown, never retried automatically. A pending post expires after 24 hours and cannot be edited; a change means a new one.
- **Storage:** Redis from the Vercel Marketplace. The LinkedIn token is encrypted with a key held in an environment variable.
- **LinkedIn connect:** a signed-in `/quillpost/linkedin/connect` page and callback, with a `state` check. Add the callback URL to your LinkedIn app. Tokens last 60 days; plan to reconnect then unless your app has refresh tokens.
- **Logging:** never log tokens, secrets or post text.

## Tools

`quillpost_whoami`, `quillpost_styles`, `quillpost_preview`, `quillpost_submit`, `quillpost_submission_status`, `quillpost_draft_save`, `_list`, `_get`, `_delete`, `quillpost_history`.

## Code

Put the router in `hosted/router/` and the Quillpost app in `hosted/quillpost/`, each with its own dependencies, so the local package does not change.

| Existing file | Use |
|---|---|
| `src/styles.js` | Reuse as is |
| `src/publish.js` | Reuse the checks in `build`; it imports local storage, so split the pure part out |
| `src/api.js` | Pass the token and settings in instead of reading local files; drop the shared profile cache |
| `src/store.js` | Replace with an async database version |
| `src/mcp.js` | Register tools again in `hosted/quillpost/` |

## Steps

Each step ends in a check.

1. **Skeleton:** router project plus `mcp-handler` at `/quillpost` on Vercel previews with `quillpost_styles` and `quillpost_preview`. Confirm which MCP SDK and Zod versions work with the shared code. Done when an MCP inspector, going through the router, lists and calls both.
2. **Sign-in:** Clerk OAuth and the owner allowlist. Done when Claude web and Claude Code connect, and another account is refused.
3. **LinkedIn connect:** callback and encrypted token. Done when `quillpost_whoami` returns your profile.
4. **Submit and approve:** pending posts, approval page, history. Done when tests against a fake LinkedIn show nothing publishes without the button, and two clicks make one post.
5. **Production:** point `mcp.junkwebhosting.net` at the router, deploy, then one real `CONNECTIONS` post that you approve.
6. **More hosts:** Cursor, VS Code, ChatGPT, Duet. Record results in the table above.

## Before building

- Clerk for sign-in (assumed), or WorkOS.
- Which hosts matter after Claude.
- Access to the DNS for `junkwebhosting.net`.
- Whether your Vercel plan covers this use.

## References

- [MCP on Vercel](https://vercel.com/docs/mcp/build/vercel-functions)
- [Clerk: build an MCP server](https://clerk.com/docs/nextjs/guides/ai/mcp/build-mcp-server)
- [Claude connector authentication](https://claude.com/docs/connectors/building/authentication)
- [LinkedIn refresh tokens](https://learn.microsoft.com/en-us/linkedin/shared/authentication/programmatic-refresh-tokens)
