<p align="center">
  <img src="apps/pwa/public/favicon.svg" alt="Airpost logo" width="112" height="112" />
</p>

# Airpost

A lightweight, self-hosted Web Push service with a PWA console.

## Screenshots

Device management, push messages, notification history, and account settings in the Svelte 5 and shadcn-svelte console. Screenshots use simulated API responses.

| Devices & topics | Send a push message |
| --- | --- |
| <img src="docs/screenshots/devices.png" alt="Device registration and topic management" width="360" /> | <img src="docs/screenshots/send.png" alt="Push message editor and curl integration" width="360" /> |

| Notification history | Settings |
| --- | --- |
| <img src="docs/screenshots/history.png" alt="Notification history with topic and priority filters" width="360" /> | <img src="docs/screenshots/settings.png" alt="Account settings and API token management" width="360" /> |

## Passkeys

Apply the D1 migrations before deploying this version. Use `pnpm run db:apply:local`
for local development or `pnpm run db:apply:remote` for your deployed instance.
Serve the PWA and API on the same HTTPS origin. For local development, use
`http://localhost:5173` with the Vite API proxy.

Sign in with a password, then open **设置 → 通行密钥** to add a passkey.
Confirm your current password and follow the device prompt. On your next visit,
choose **使用通行密钥登录** without entering a username. Keep your password for
recovery and for adding or removing passkeys. Passkeys are scoped to the host
where you enrolled them. Removing one from Airpost revokes future logins with
that credential but does not delete it from your password manager.

## Development

To install dependencies:

```bash
pnpm install
```

To start the API and PWA development servers:

```bash
pnpm dev
```

Requirements: Node.js 26 and pnpm 12.

The development tools are managed with [mise](https://mise.jdx.dev/). Install
them and enable the Conventional Commits hook once after cloning:

```bash
mise install
mise run setup
```

Create commits with Cocogitto:

```bash
cog commit feat "add notification history" history
cog commit fix "remove expired messages lazily" history
```

The equivalent native Git format is `type(scope): description`. Run
`mise run commit:check` to validate the latest commit message.
