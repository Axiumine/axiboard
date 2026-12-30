# Security policy

## Supported versions

Only the latest release gets security fixes: Axiboard, Axiboard Mobile and Axiboard Remote are released together, with one version.

## Reporting a vulnerability

Please do not open a public issue. Report it privately with GitHub's
[private vulnerability reporting](https://github.com/Axiumine/axiboard/security/advisories/new)
(the Security tab of this repository, then "Report a vulnerability").

Say what you found, the version, and how to reproduce it. We will answer as soon as we can,
keep you posted on the fix, and credit you in the advisory if you want.

## Axiboard Server

- **Saved secrets.** A server has no keychain. The tokens of the tunnels (Cloudflare, ngrok) and the OpenRouter key are sealed with AES-256-GCM, with a key in `~/.axiboard/server/secret.key` that only your user can read (mode 0600). The keys of the access from the phone are **not** sealed, and neither is the rest of the database: keep any copy of the database, such as a backup, private. Sealing protects nothing from whoever can read your files as your user or as root: keep the key out of places others can read, and out of the backups that hold the database.
- **Access from the phone.** It is off until you turn it on. While it is on, it listens on every network address of the server (port 47200 by default); connections are encrypted and only a paired device gets in. On a server with a public address, keep the port behind a firewall and reach it through a VPN or a tunnel. Revoke a device you no longer use.
- **Docker.** The phone access of the image needs `--network host` or a tunnel. With `--network host` the container shares the host's network: every port the program or a session listens on is on the host's addresses, not only 47200, and they reach the services that listen on the host's loopback. Without it, and with no port published, nothing outside reaches the container.
- **The packages** carry their own Node, herdr-core, gh, glab and git-mq: a new version of Axiboard Server is how they are updated.

## What we do for the code

- Every change goes through a pull request with its checks: the tests, CodeQL and a dependency review.
- Secret scanning with push protection, Dependabot alerts and Dependabot updates are on.
- The actions of the workflows are pinned to a commit.
- Commits on the protected branches must carry a verified signature.
- Every file of a release carries a signed build provenance attestation: `gh attestation verify <file> --repo Axiumine/axiboard`.
- The Mac apps of a release (Axiboard and Axiboard Remote) are signed with an Apple Developer ID and notarized by Apple; the certificate and the key that notarizes are secrets of a GitHub environment that gives them to `main` and to release tags only, and the release checks the signature and the ticket before it makes the draft. The Windows installers and programs of both are signed with Azure Artifact Signing, with no client secret kept: the release job proves who it is with GitHub's OIDC token, from a GitHub environment that gives its variables to `main` and to release tags only, and the release checks every signature and its timestamp before it makes the draft. An installed Axiboard (the desktop app) then takes only an update signed by the same publisher; Axiboard Remote does not update itself. GitHub gives the permission to ask for a signature to the whole build job, so the packages of the build run with it (`docs/guide.md`, Code signing). Linux files are not signed.
