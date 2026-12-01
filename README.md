# Self-Hosted GitHub Live Folder for Zen

A community JavaScript mod that brings native pull request Live Folders to GitHub Enterprise Server. It adds support for arbitrary HTTPS GHES origins without changing Zen's built-in GitHub.com folders. No external backend is required.

## Features

- Native Live Folder synchronization, including automatic and manual refresh.
- Authored, assigned and review-requested PRs; repository exclusion and draft filters.
- OAuth Device Flow or personal access token (PAT) authentication.
- Multiple server/account combinations; credentials stored in memory or optionally in Zen Password Manager.
- No corporate URLs, secrets, telemetry or external authentication service in the mod.

## Installation

1. Publish or fork this repository on public GitHub. Keep `theme.json` and `enterprise-pr.uc.js` at its root. Set the manifest `author`, `homepage` and `readme` URL to your actual public repository details before publishing if desired.
2. Install [Sine](https://github.com/CosmoCreeper/Sine) / Cosine for Zen, open Settings → Sine/Cosine Mods, and install the mod from the repository URL.
3. Enable JavaScript for unofficial sources (`sine.allow-unsafe-js`) only if you trust and have reviewed the mod. Enable the mod, quit Zen fully and restart.
4. Open **Tools → New Self-Hosted GitHub PR Folder…**, enter the server HTTPS origin (without a path), and choose `oauth` or `pat`.

### OAuth Device Flow

A client ID is specific to the target GitHub Enterprise Server. If your organization permits it, register an OAuth App on that server (Settings → Developer settings → OAuth Apps → New OAuth App), then enable Device Flow in its settings. GitHub requires an application homepage and callback URL at registration; the device flow does not use a callback. Use URLs under your control. Copy the client ID; do not generate or enter a client secret for this flow.

In the mod, select `oauth`, enter the client ID, and choose whether to request private repository access (`repo`) or public repository access (`public_repo`). Enter the displayed code on the opened GitHub device authorization page and approve the request. The mod polls until authorization succeeds or expires, then validates the token using `/api/v3/user`.

See the [GitHub Enterprise Server OAuth documentation](https://docs.github.com/en/enterprise-server@latest/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps). Device Flow may be unavailable or restricted by server version, policies or SAML requirements. Some SAML organizations require the OAuth web application flow; this mod does not implement that flow. Expired/revoked access tokens require reconnecting; automatic refresh-token rotation is not implemented.

### PAT

Choose `pat` and enter an authorized token from your GHES instance. Classic PATs work; choose the smallest available access scope. Private repository access usually requires `repo`, which also grants write permissions. Both OAuth repository scopes and PATs may grant broader access than the mod needs; the PR integration itself only uses GET requests. Use only if your organization's policy permits it.

## Upgrading from 0.1.x

The mod ID, script filename, original folder state keys and password-manager realm are unchanged for compatibility. Replace the old repository contents with this release. If a previous manual registration prevents installation, back up your profile and remove only the old mod registration, not the Live Folder. Do not run both the fx-autoconfig and Sine versions simultaneously. Restart after upgrading.

Existing folders retain their settings; saved credentials can still be used. To reconnect, use **Tools → Reconnect Self-Hosted GitHub…** and select the same server and GitHub account. Do not create a duplicate folder unless you want one.

## Security and limitations

- Auth requests and API calls are directed only to the configured HTTPS server. Redirects are rejected. The device verification URL must match that server and `/login/device`.
- Tokens are not logged, and are not included in Live Folder state. Optional password-manager storage may sync if password sync is enabled. Choose session-only if you do not want that.
- PR titles, URLs and non-secret account/server identifiers can be stored or synced by Zen as native folder/tab state. Check corporate policy before enabling browser synchronization.
- This mod runs privileged browser JavaScript and relies on internal Zen APIs. Review updates before installing, and keep the public repository free of corporate information and credentials.
- The original PAT implementation was tested by a user under fx-autoconfig. This release's OAuth flow is tested with simulated API responses only; real GHES OAuth and Cosine loading are not verified. A Zen update can break internal API compatibility.

## Development

Node.js 20+: `node --test test.cjs`. Tests cover the original provider, pagination, filtering, deduplication, fetch failures, PAT authentication, OAuth polling/backoff, rejection, and cross-origin verification URL rejection.

To release an update, increment `version` and update `updatedAt` in `theme.json` and push. Restart Zen after updating or disabling the mod.
