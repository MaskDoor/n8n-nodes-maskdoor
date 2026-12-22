# @maskdoor/n8n-nodes-maskdoor

Ship AI. Never leak client data.

MaskDoor is the EU-hosted, RAM-only privacy layer between your AI agents and real customer data. This node tokenizes outbound text and restores it when your systems write back.

[n8n](https://n8n.io/) is a workflow automation platform.

## Installation

In n8n, open Community nodes and install `@maskdoor/n8n-nodes-maskdoor`.

n8n Cloud shows the node after verification. Self-hosted n8n hides an unverified package unless `N8N_UNVERIFIED_PACKAGES_ENABLED=true`. Until the package is on npm, the HTTP calls in the [n8n guide](https://docs.maskdoor.com/automations/n8n-and-make) still work.

## Operations

- **Text — Anonymize.** Replaces personal data with tokens.
- **Text — Restore.** Writes the original values back.
- **JSON — Anonymize.** Same for a JSON object or array.
- **JSON — Restore.** Writes the original values back.
- **Chat — Complete.** Sends the original message through the MaskDoor chat proxy. The proxy tokenizes the messages and restores the reply. Do not run Anonymize on that text first.

Tool agents stay on n8n’s MCP Client node. Point it at `https://mcp.maskdoor.com/v1/mcp/gateway/{id}` with a bearer key `mp_live_...`. This node does not speak MCP.

## Credentials

Create one MaskDoor API credential:

- **API Key.** The workspace key from the MaskDoor panel. It is sent as `X-Api-Key`.
- **Organization ID.**
- **Workspace ID.**

A key sees one organization and one workspace.

## Usage

Two patterns cover the workflows MaskDoor already runs in n8n.

**Anonymize, then your own model, then Restore.** The model sees tokens. Restore runs after the model, with the same session. Do not send the anonymized text into Complete Chat. That operation tokenizes again.

**Complete Chat.** Put the original customer text in Message. MaskDoor calls `https://api.maskdoor.com/v1/proxy/chat/completions`, tokenizes the messages, and restores the reply.

Leave **Session** empty. The node then uses the n8n execution id, so every MaskDoor node in that execution shares one map. The map lasts one hour and stays on the MaskDoor server. A later execution starts a new map.

Anonymize returns tokens only. Restore and Complete Chat put original values in the n8n item. The n8n execution log stores that item.

## Compatibility

n8n community nodes on a current n8n 1.x or 2.x instance. The package has no runtime dependencies. Node type version is 1.

## Resources

- [n8n and Make guide](https://docs.maskdoor.com/automations/n8n-and-make)
- [MaskDoor](https://maskdoor.com)
- [n8n community nodes](https://docs.n8n.io/integrations/community-nodes/installation/)

## Version history

Version 1 is the first behavior. A later breaking change adds a type version. Saved workflows stay on the version they were built with. Do not change the version 1 fields.

## Publishing

Publish from GitHub Actions so the npm package has a provenance statement. The repository workflow `.github/workflows/publish.yml` runs only for tags named `n8n-vX.Y.Z`.

1. Confirm the npm trusted publisher for this repository and workflow `publish.yml`, or set the `NPM_TOKEN` secret.
2. From `main`, run `npm run release`. That command bumps the version, updates the changelog, commits, and pushes the tag. It does not publish from the laptop.
3. Submit the published package at [creators.n8n.io/nodes](https://creators.n8n.io/nodes).

Verification needs a public GitHub repository whose URL matches `package.json`.
