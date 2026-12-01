# Self-Hosted GitHub Live Folder for Zen

A community JavaScript mod for native Zen pull request Live Folders on self-hosted GitHub Enterprise Server (GHES). Uses the existing browser sign-in, just like Zen's built-in GitHub Live Folder. No PAT, OAuth application, client ID, external backend or telemetry.

## Installation

1. Publish or fork this repository on public GitHub. Keep `theme.json` and `enterprise-pr.uc.js` at its root. Review the repository and its history for private information before publishing.
2. Install Sine/Cosine for Zen, then install this mod from the repository URL in Settings → Cosine Mods. Enable JavaScript for unofficial sources (`sine.allow-unsafe-js`) only if you trust and have reviewed the mod. Enable the mod and fully restart Zen.
3. Choose **Tools → New Self-Hosted GitHub PR Folder…**, and enter your HTTPS server origin (e.g. `https://github.example.com`, not a repository URL).
4. A native Live Folder is created and the server's `/pulls` page opens in a browser tab with the folder's workspace container. If necessary, sign in through GitHub and your organization's usual SSO. There is no separate authorization grant.
5. The mod retries after sign-in while the opened tab is on `/pulls`, every five seconds for up to five minutes. If needed, navigate back to `/pulls` or refresh the Live Folder manually from its context menu. Regular refreshes then follow Zen's own interval settings.

## Features

- Native synchronization and automatic/manual refresh.
- Authored, assigned and review-requested pull requests; native repository exclusion and draft filters.
- Browser session per workspace container. The username is pinned after the first successful complete fetch; subsequent mismatched accounts trigger a sign-in error, rather than silently replacing another account's PRs.
- Legacy GHES HTML dashboard parsing and limited embedded JSON dashboard support. Known pagination links are followed up to 50 pages per filter. Unsupported layouts and incomplete results fail closed where detectable.
- Server URLs, account names and PR identities are scoped to the configured server. Ordinary GitHub.com folders are not patched.

## Upgrade from 0.1.x or 0.2.x

The manifest ID, script filename, folder state keys and item IDs are preserved. Replace the old repository contents, push and update the mod in Cosine; restart Zen. Do not run both the fx-autoconfig and Cosine copies. Back up your profile before upgrading.

Existing folders switch to session authentication automatically. Choose **Tools → Reconnect Self-Hosted GitHub…**, enter the same origin and sign in with the same account used previously. No duplicate folder is created. If your login tab returns to another page after SSO, manually refresh the folder after sign-in.

The mod no longer reads or saves PAT/OAuth tokens. It deliberately does not delete any previously saved passwords or revoke tokens; remove the old login entry from Zen's Password Manager and revoke the old token on GHES if you no longer need it.

## Security and limitations

- Uses the native Zen provider's `fetch` method, which applies the folder's workspace container cookies; the mod never extracts cookies or reads your password. Fetches request the configured server's `/pulls` page with search filters. GitHub's normal login and redirect behavior remains under browser/server control. The mod does not bypass TLS or SSO.
- PR links and pagination links must remain on the configured HTTPS origin. Unrecognized or unauthorized pages return an error instead of an empty list. A changed GitHub layout, language, filter syntax or unrecognized pagination can prevent correct synchronization; the parser is not an official GHES API.
- The HTML parser uses legacy dashboard row IDs and explicit English empty-state text. Embedded JSON results are only accepted when a matching explicit total count establishes completeness. Newer dashboard variants and pagination are not guaranteed to be supported. Not validated on a real GHES instance or a real Cosine runtime.
- This mod does not change enterprise access policies. Use only if your organization's policy permits browser automation. PR titles, URLs and non-secret account/server identifiers can be stored or synced by Zen as native folder/tab state. Check corporate policy before enabling browser synchronization.
- Privileged browser JavaScript depends on internal Zen APIs. Review code and updates before installation. The existing PAT version was tested by a user under fx-autoconfig, not this new session version.

## Development

Node.js 20+: `node --test test.cjs`. Tests use simulated native provider calls and DOM selector doubles; they do not prove actual Firefox DOM, GHES markup, cookie behavior, or Cosine installation compatibility.

Zen implementation references: [GitHub provider](https://github.com/zen-browser/desktop/blob/dev/src/zen/live-folders/providers/GithubLiveFolder.sys.mjs), [native fetch](https://github.com/zen-browser/desktop/blob/dev/src/zen/live-folders/ZenLiveFolder.sys.mjs).

Increment `version` and update `updatedAt` in `theme.json` on releases, then push and restart Zen after updating or disabling the mod.
