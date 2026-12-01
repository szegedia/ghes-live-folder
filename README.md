# GitHub Enterprise Live Folders for Zen

Native pull request Live Folders for self-hosted GitHub Enterprise Server. Uses the existing Zen GitHub Live Folder provider, with the original Enterprise REST API integration.

## Install with Sine / Cosine

1. Publish the contents of this repository to a public GitHub repository (no marketplace submission required). Keep `theme.json` and `enterprise-pr.uc.js` at the repository root.
2. In Zen settings, open Cosine Mods (or Sine Mods). Enable JavaScript from unofficial sources only if you trust the source (`sine.allow-unsafe-js`).
3. Paste your repository URL into the custom GitHub mod installation field and click Install. Ensure the mod is enabled, then quit Zen completely and reopen it.
4. Check Tools → New GitHub Enterprise PR Folder… / Reconnect GitHub Enterprise… . If migrating, keep your existing folder; use Reconnect if the token was not saved. Do not create a duplicate folder.

If you previously tried a local installer, an existing entry with the same mod ID may conflict. Remove only the previous mod registration through the manager if it is visible; do not delete the Live Folder or reset the browser profile. If it is not visible and installation reports a duplicate, inspect the previous `mods.json` entry after backing it up, with Zen closed.

## Authentication

Enter the HTTPS origin of your Enterprise instance and a personal access token. A classic token with `repo` scope can access private PRs but also grants write privileges; the script uses GET requests only. Use the least privileges supported by your server. Never commit your token, profile files, or corporate URLs or data. The mod can save a token in the browser password manager or keep it in memory for the session. Use only if your organization's policy permits privileged browser mods and PATs.

## Development

Run `node --test test.cjs` with Node.js 20 or later. To release an update, increment `version` and update `updatedAt` in `theme.json`, then push to the repository. Review updates before enabling automatic installation of privileged code.

The original PR integration worked under fx-autoconfig in a real Zen installation. This repository packaging follows existing Sine/Cosine manifest examples but has not been tested end-to-end in Cosine. Restart is required after disabling or updating because the script patches Zen internals.
