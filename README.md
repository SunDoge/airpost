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

## Push tokens

Apply migration `0005_push_token_scope.sql` before updating the Worker.
Create a token in **设置 → 推送 Token** and keep a backup. The PWA saves a plaintext
copy of newly created tokens in this browser's IndexedDB for viewing and copying.
Signing out, switching accounts or clearing site data removes local copies.
Revoked tokens are removed on list refresh. The server stores only hashes and
cannot recover older tokens or tokens created elsewhere. Choose a
single topic (default: `default`) or explicitly select all topics. Existing
tokens keep all-topic delivery. Deleting a topic revokes its single-topic tokens.

```sh
curl -H "Authorization: Bearer $AIRPOST_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"body":"Build finished"}' https://push.example.com/api/push/default
```

For integrations without custom headers, the push POST also accepts a top-level
JSON `token` field containing a `wpt_` token. Headers take precedence. Keep tokens
out of URLs and request logs. The PWA clears its old saved curl token on startup.

Both old and new push tokens can only send messages and fetch recipient IDs and
public keys at `GET /api/push/:topic/keys`. Upgrade the SDK alongside the Worker
for `sendEncrypted()`. Older clients using `/api/devices` require a login session.
Topic, priority and tags remain visible to the server with E2EE. Device keys stay
on the originating browser.

## HPKE encrypted pushes

Upgrade the Worker, SDK and installed PWAs together. Activate the new service
worker on every device. The v2 release rejects v1 encrypted pushes and cannot
decrypt v1 history. Save any important old messages before upgrading. Existing
P-256 keys, passkeys and recovery codes still work. No D1 schema change is
needed for HPKE. Plaintext pushes are unchanged.

The SDK's `sendEncrypted()` uses [RFC 9180](https://www.rfc-editor.org/rfc/rfc9180)
Base mode with DHKEM(P-256, HKDF-SHA256), HKDF-SHA256 and AES-256-GCM
(IDs 0x0010, 0x0001, 0x0002). For other clients:

1. Fetch recipients from `GET /api/push/:topic/keys`. Each entry contains an
   ID and a P-256 public JWK serialized as a JSON string.
2. Encode the JSON object containing `title`, `body` and `url` as UTF-8 and
   compress it with zlib-wrapped DEFLATE.
3. Seal once per recipient with a fresh HPKE context. Use UTF-8
   `airpost/push/v2` as info. AAD is the UTF-8 output of
   `JSON.stringify([topic, priority, tags, recipient.id])` with the decoded
   topic, an integer priority from 1 to 5 (default 3) and string tags (default
   empty). The metadata is public. Base mode does not authenticate the sender.
4. POST `encrypted: true`, `v: 2`, `priority`, `tags` and `recipients` to
   `/api/push/:topic`. Each recipient contains `device_id` equal to the returned
   ID, plus `enc` (65-byte uncompressed point) and `ct` (ciphertext with tag),
   both encoded as unpadded base64url. HPKE derives the nonce internally.

## Optional encrypted history sync

Apply migration `0006_account_keys.sql` before deploying and update the PWA on
each device. In **设置 → 加密消息同步**, generate the recovery code, save it in
a password manager and confirm with the account password. Each account has its
own key. The SDK automatically encrypts new encrypted messages once for that
key. Ordinary pushes still contain plaintext. Earlier v2 messages keep
their original device recipients. The upgrade clears unscoped cached history
and matches old browser keys to registered device public keys.

On another device, sign in and enter the recovery code in Settings. You can
also bind individual PRF-capable passkeys using the code. Signing in with a
bound passkey can then unlock history automatically. Password login alone
cannot unlock a new browser. The browser encrypts the account private key
with a random master key and wraps that key separately for recovery and each
bound passkey. D1 stores the public key and encrypted copies. The recovery
code and PRF results stay in the browser.

The service worker uses the unlocked, non-exportable key in IndexedDB for
background notifications. Decrypted history is cached locally. Signing out
clears the local synced key and cache. Removing a passkey or device cannot
erase keys already held elsewhere. There is no key rotation, reset or
disable flow yet. Losing all unlock methods prevents recovery on new devices.
You still need to trust the instance serving the PWA and recipient public keys.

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
