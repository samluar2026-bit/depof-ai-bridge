<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `get_connector_setup_url` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules
- Preserve the original depof dark tokens and Spanish name-only UI; local display names never authenticate ownership.
- The MCP is anonymous over depof's public data and can read, edit (via save_file_version so history is kept), create (never overwrite) and delete files (only with confirm_path equal to path, never folders); use only the fresh supabaseAnon factory with its publishable key, never forward caller Authorization or use privileged clients.
- Keep MCP definitions in src/lib/mcp/tools, one tool per file, with the SDK plugin owning generated routes; bounded pages prevent whole-table reads.
- Use server functions and Query for the page data; expose no fake tokens or selection-based access promises.
- The connector copy URL must use the verified published hostname, not a guessed stable project alias; test it after a hostname change.

## Mandatory instructions before starting work
- Before starting any task in this repository, read the root `AGENTS.md` and every applicable `AGENTS.md` in the directories you will work in.
- If you are unsure what the task means, what the existing code does, which files are involved, or what a safe change requires, STOP. Read the relevant `AGENTS.md` files and inspect the existing implementation before taking any action.
- Never guess, skip these instructions, or make changes while the task or repository rules remain unclear. Ask for clarification when the instructions and code do not resolve the uncertainty.
