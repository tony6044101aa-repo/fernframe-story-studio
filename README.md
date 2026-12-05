# Tonny Studio

Crie um site neon e centralizado tudo, organizado e moderno q usa esta skill internamente como motor + api mcp do triverse ai pra fazer vídeos no estilo fern : https://youtu.be/aVA7aXOH1pk?is=Aq-pbJxPVz1qkUTH & a conexão MCP do triverse ai : Please add or update triverse under mcp_servers in my local ChatGPT/Codex user configuration (~/.codex/config.toml). Use the HTTP MCP URL https://mcp.triverse.ai/mcp, set oauth.client_id to codex-prod-mcp, oauth.callback_url to http://127.0.0.1/callback/pR_7FDi6yZM5, and scopes to an array containing tasks:read, assets:read, assets:export, inputs:write, generations:create. Keep my other servers. Start OAuth for me to approve in my browser, using the app’s MCP sign-in or codex mcp login triverse. After approval, reload the connection if needed and verify it with the read-only list_tasks tool using limit 1.

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://fernframe-story-studio.lovable.app

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/442d7c65-ee57-44c3-b306-5b8543900e6d).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
