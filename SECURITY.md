# Security

tyba installs the extensions of this repo by default and trusts them because they carry this repo's signature. An extension runs in tyba's sandbox but reaches the network, and the server extensions hold the address of the user's own server and a token for it. A flaw here can leak that token, send the user's requests where they did not ask, or let someone ship code under this repo's key. Please report one privately.

## Reporting a vulnerability

Use GitHub's [private vulnerability reporting](https://github.com/marcosfariasdevops/tyba-official-extensions/security/advisories/new) (the repository's Security tab, "Report a vulnerability"). Do not open a public issue or pull request for it.

Say what an attacker can do, with which extension and version, and how to reproduce it. The fix and the advisory are published together, and you are credited unless you ask not to be. Expect an answer within a week; this is a one-person project, so a fix takes as long as its size asks for, and the advisory says when one is out.

These are in scope:
- an extension sending a token, a password or the user's server address to any host other than the user's own server, or storing the password (only the token is meant to be kept);
- an extension reaching a host its `manifest.json` does not declare, or accepting an id or a link that points it at another server than the one in its settings;
- a token, a user name or another secret committed to the repo, in source or in a recording under `tests/`;
- the release: a signed `index.json` or an extension zip that does not match what the release workflow built from the tagged source, a weakness in how they are signed (`scripts/sign.mjs`, `.github/workflows/release.yml`), or a way to get the `EXT_REPO_KEY` secret;
- an extension in this repo that breaks the ["What belongs here"](README.md#what-belongs-here) rule by working around a paywall, DRM or a sign-in.

A flaw in tyba itself (the sandbox, how it checks the signature or the key fingerprint, what it grants an extension) goes to [tyba](https://github.com/marcosfariasdevops/tyba/security). A flaw in a server (Jellyfin, Plex and so on) goes to that project.

## Supported versions

Only the latest release of each extension gets security fixes. tyba updates extensions from this repo, so a fixed version reaches users with the next release.

## Verifying a release

The signed `index.json` is checked by tyba against the key fingerprint it ships with: `af9c d552 a3f9 f6f7 da72 41db 3c09 b5fe` (also in [README.md](README.md)). If tyba shows another fingerprint for this repo, do not trust it; report it as above.
