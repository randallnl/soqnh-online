# Cloudflare Workers

STOP. Your knowledge of Cloudflare Workers APIs and limits may be outdated. Always retrieve current documentation before any Workers, KV, R2, D1, Durable Objects, Queues, Vectorize, AI, or Agents SDK task.

## Docs

- https://developers.cloudflare.com/workers/
- MCP: `https://docs.mcp.cloudflare.com/mcp`

For all limits and quotas, retrieve from the product's `/platform/limits/` page. eg. `/workers/platform/limits`

## Commands

| Command | Purpose |
|---------|---------|
| `npx wrangler dev` | Local development |
| `npx wrangler deploy` | Deploy to Cloudflare |
| `npx wrangler types` | Generate TypeScript types |

Run `wrangler types` after changing bindings in wrangler.jsonc.

## Node.js Compatibility

https://developers.cloudflare.com/workers/runtime-apis/nodejs/

## Errors

- **Error 1102** (CPU/Memory exceeded): Retrieve limits from `/workers/platform/limits/`
- **All errors**: https://developers.cloudflare.com/workers/observability/errors/

## Product Docs

Retrieve API references and limits from:
`/kv/` · `/r2/` · `/d1/` · `/durable-objects/` · `/queues/` · `/vectorize/` · `/workers-ai/` · `/agents/`

## Best Practices (conditional)

If the application uses Durable Objects or Workflows, refer to the relevant best practices:

- Durable Objects: https://developers.cloudflare.com/durable-objects/best-practices/rules-of-durable-objects/
- Workflows: https://developers.cloudflare.com/workflows/build/rules-of-workflows/

# NH Connect

Read [the project brief](docs/NH_CONNECT_PROJECT_BRIEF.md) for platform direction and
[the gathering brief](docs/NH_QUEER_CONNECTION.md) for NH Queer Connection work.
Check the repository for current behavior. Plans and pilot targets are not shipped features or results.

- Keep public discovery separate from private workspaces. Respect publication, consent, and visibility settings.
- Never expose private coalition information, participant details, raw submissions, or unpublished profiles.
- Use confirmed event details and links only. Explain missing information plainly.
- Keep NH Queer Connection unpublished until the user reviews the draft and explicitly requests deployment. Do not merge it into production before approval.

## Writing and editorial guidelines

Our writing should sound like a real community member explaining something they are excited about.

Preserve the conversational, practical, enthusiastic, and occasionally cheeky voice of Queerlective's founder, Randall Nielsen.

Follow these guidelines across landing pages, emails, surveys, and other public-facing content:

- Avoid em dashes unless genuinely necessary.
- Avoid "It's not just X, it's Y" constructions.
- Don't force ideas into groups of three.
- Use concrete examples instead of abstract descriptions of impact.
- Preserve humor, uncertainty, and conversational asides.
- Vary sentence and paragraph lengths naturally.
- Avoid generic inspirational closing statements.
- Use exclamation points when there's genuine excitement.
- Don't overexplain the significance of everything.
- Avoid nonprofit jargon when everyday language works.
- Preserve the author's original phrasing whenever possible.
- Don't manufacture emotional depth where it already exists.

Avoid common AI copywriting patterns such as unnecessary slogans, excessive symmetry, forced emotional language, and repetitive rhetorical questions.

Treat the user's original writing as the foundation rather than replacing it with generic marketing copy.
