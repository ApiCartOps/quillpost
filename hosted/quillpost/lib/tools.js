// MCP tools for writing posts. None of them publishes.
import { z } from "zod";
import { STYLES } from "../shared/styles.js";
import { build } from "../shared/build.js";
import { posts, METRICS } from "./posts.js";

const json = (value) => ({ content: [{ type: "text", text: JSON.stringify(value, null, 2) }] });
const fail = (message) => ({ isError: true, content: [{ type: "text", text: message }] });

const spec = z.object({
  text: z.string().max(10000).optional().describe("Full post text. Omit when using a style."),
  style: z.enum(Object.keys(STYLES)).optional().describe("Post style; see quillpost_styles."),
  hook: z.string().max(3000).optional(),
  intro: z.string().max(3000).optional(),
  items: z.array(z.string().max(3000)).max(20).optional(),
  takeaway: z.string().max(3000).optional(),
  cta: z.string().max(3000).optional(),
  tags: z.array(z.string().max(100)).max(20).optional().describe("Hashtags without the #"),
  plain: z.boolean().optional().describe("Convert markdown to LinkedIn plain text"),
  visibility: z.enum(["PUBLIC", "CONNECTIONS", "LOGGED_IN"]).default("PUBLIC"),
  link: z.object({ url: z.string().max(2000), title: z.string().max(400).optional(), description: z.string().max(1000).optional() }).optional(),
});
const byId = z.object({ id: z.string().max(40) });

const preview = (s) => {
  const b = build(s);
  return { published: false, text: b.text, visibility: b.visibility, stats: b.stats, seeMore: b.seeMore,
    warnings: b.warnings, errors: [...b.errors, ...b.soft], attachments: b.attachments };
};

export function registerPostTools(server, env, fetcher) {
  const tool = (name, description, inputSchema, readOnly, run) =>
    server.registerTool(name, { description, inputSchema, annotations: { readOnlyHint: readOnly, destructiveHint: false } }, run);
  const stored = (name, description, inputSchema, readOnly, run) =>
    tool(name, description, inputSchema, readOnly, async (args) => {
      const p = posts(env, fetcher);
      return p ? run(p, args) : fail("Storage is not configured on the server yet.");
    });

  tool("quillpost_preview", "Build and check a text, style or link post WITHOUT publishing: final text, stats, the 'see more' cut, warnings and errors.",
    spec, true, async (s) => json(preview(s)));
  stored("quillpost_submit",
    "Send a post to the user for approval. This does NOT publish: it returns a link where the user checks the text and presses Publish. " +
    "Images cannot be sent through this tool: for a post without a link, the user can attach one on that page.",
    spec, false, async (p, s) => json(await p.submit(s)));
  stored("quillpost_submission_status", "Whether a submitted post is pending, published, discarded or failed.", byId, true, async (p, { id }) => {
    const post = await p.get(id);
    return json(post ? { id, status: post.status, url: post.url, error: post.error } : { id, status: "gone" });
  });
  stored("quillpost_draft_save", "Save a post as a draft (nothing is published).", spec, false, async (p, s) => json({ id: (await p.saveDraft(s)).id }));
  stored("quillpost_draft_list", "List drafts.", z.object({}), true, async (p) =>
    json((await p.drafts()).map((d) => ({ id: d.id, createdAt: d.createdAt, style: d.spec.style ?? null, preview: (d.spec.text ?? d.spec.hook ?? "").slice(0, 80) }))));
  stored("quillpost_draft_get", "Show a draft and its built preview.", byId, true, async (p, { id }) => {
    const draft = (await p.drafts()).find((d) => d.id === id);
    return draft ? json({ ...draft, built: preview(draft.spec) }) : fail(`No draft "${id}".`);
  });
  stored("quillpost_draft_delete", "Delete a draft.", byId, false, async (p, { id }) =>
    (await p.deleteDraft(id)) ? json({ deleted: id }) : fail(`No draft "${id}".`));
  stored("quillpost_history", "Posts published through this server.", z.object({}), true, async (p) => json(await p.history()));
  stored("quillpost_stats", "Published posts with the impressions, reactions, comments and reposts recorded for each, totals, and the link to the dashboard. " +
    "LinkedIn does not let this server read statistics: the numbers are the ones the user entered.", z.object({}), true,
    async (p) => json({ dashboardUrl: p.dashboardUrl, ...(await p.tracked()) }));
  stored("quillpost_stats_record", "Record the numbers the user read on LinkedIn for one published post. Only use numbers the user gave you.",
    byId.extend(Object.fromEntries(METRICS.map((m) => [m, z.number().int().min(0).max(1e9).optional()]))), false, async (p, { id, ...numbers }) => {
      const error = await p.record(id, numbers);
      return error ? fail(error) : json({ recorded: id });
    });
}
