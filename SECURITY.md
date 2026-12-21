# Security policy

## Supported versions

Only the latest release gets security fixes: Axiboard, Axiboard Mobile and Axiboard Remote are released together, with one version.

## Reporting a vulnerability

Please do not open a public issue. Report it privately with GitHub's
[private vulnerability reporting](https://github.com/Axiumine/axiboard/security/advisories/new)
(the Security tab of this repository, then "Report a vulnerability").

Say what you found, the version, and how to reproduce it. We will answer as soon as we can,
keep you posted on the fix, and credit you in the advisory if you want.

## What we do for the code

- Every change goes through a pull request with its checks: the tests, CodeQL and a dependency review.
- Secret scanning with push protection, Dependabot alerts and Dependabot updates are on.
- The actions of the workflows are pinned to a commit.
- Commits on the protected branches must carry a verified signature.
- Every file of a release carries a signed build provenance attestation: `gh attestation verify <file> --repo Axiumine/axiboard`.
- The Mac apps of a release (Axiboard and Axiboard Remote) are signed with an Apple Developer ID and notarized by Apple; the certificate and the key that notarizes are secrets of a GitHub environment that gives them to `main` and to release tags only, and the release checks the signature and the ticket before it makes the draft. Windows and Linux files are not signed.
