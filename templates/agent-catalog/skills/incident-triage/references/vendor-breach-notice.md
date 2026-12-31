# A vendor you use was breached

Companion to `incident-triage` Step 1, for when a SaaS or platform you use says an attacker reached **its** systems. Your own code and machines may be fine. The work is every secret you handed that vendor: find it, rotate it at the issuer, and check the issuer's logs.

Read-only inventory first. Revoking a token, rotating a key, or disconnecting an integration changes production: name it and get the incident lead's go-ahead, the same rule as Step 2. Never use a found credential to probe the vendor or anyone else.

Read the vendor's own notice and status page for what happened and what it asks customers to do, and note the date you read it: such notices change, and a later one can reverse an earlier one. Keep what the vendor claims (for example about how the attacker worked) apart from what is confirmed.

## Playbook

1. **Inventory what you gave the vendor.** Build a list of the secrets the vendor holds: env vars and secrets stored there, Git Sync and VCS tokens, integration and OAuth tokens, API keys, cloud IAM roles or service accounts the vendor can use, MCP servers or agents connected to it, and anything pasted into its chat or agent features. Names and owners only. Do not print secret values into the session.

2. **Rotate the highest-value keys first.** AI provider keys, cloud credentials, payment keys, private keys, database credentials. Revoke at the **issuing provider**, not only in the vendor's UI. Rotate new-then-revoke-old, that is: create the new key, deploy it, then revoke the old one. Revoke-first breaks production.

3. **Check the issuing providers' logs, not the vendor's.** Look for unexpected usage or spend on AI and cloud keys from the breach window onward. Abuse of a stolen AI key shows up at the AI provider, not in the breached vendor's UI.

4. **Don't wait for the vendor to say "action required."** A first notice can say none is needed and the next one say rotate. Rotate on the first notice of unauthorized access to credentials, and note the time.

5. **Treat "revoked for you" as partial.** A vendor may revoke its own tokens or sessions while the third-party secrets in your integrations stay valid. Record what the vendor revoked and what is still yours.

6. **Phishing watch.** A breach notice is a pretext. Verify any "rotate now" email against the vendor's status page that you already know. Open that page yourself. Do not use a link from the email.

7. **Log the clock.** Record when the vendor's breach began (as the vendor stated it), when you were told, when you declared, and when each secret was rotated. This feeds Step 6 notification clocks. Unknown stays unknown.

| Event | Time (UTC) | Source |
|---|---|---|
| Vendor says the breach began | | vendor status page |
| We were told | | the notice you actually received |
| Declared (Step 1) | | incident lead |
| Each secret rotated | | issuer audit log |

## Things that are easy to miss

- **Inventory more than dashboard env vars.** Include CI and build histories, cached snapshots, GitHub App / OAuth / bring-your-own-key tokens, and agent keys.
- **The provider may act before the vendor tells you.** A key may already be revoked or flagged by its issuer. Record what the issuer did, then rotate whatever is still yours.
- **Renaming variables is not a control.** Caps, scope and short-lived credentials are.
- **Keep upper bounds honest.** "At most N% of customers" is a ceiling, not a count. Unknown stays unknown.
- **AI subprocessors and secondary copies.** List features that re-send stored chats or agent transcripts for insights, classification, dashboards, training or evaluation, and which third party receives them.
- **Ask what a zero-data-retention claim covers.** It may cover the requests that generate answers and not features that store chats. It is not a single yes or no.
- **Unlabeled transcripts are not harmless.** Missing user or workspace labels is not the same as non-identifying content.
- **Agent sessions and traces are a secrets location.** A trace can hold anything the agent read or printed: a `.env` file, shell output, a pasted token. Rotate keys that were ever in a session the vendor or its subprocessors kept.
- **Support tickets are a secrets location.** List the keys anyone ever shared in a support thread or email, and rotate them. Never send a long-lived key to support.
- **Ask about your vendor's vendors.** When a subprocessor discloses a breach, ask each tool you use whether it uses that subprocessor and what it shared there.
- **Read "not notified" for exactly what it covers**, and check each part (support data, integrations, extension updates) separately.
- **A clean upstream registry does not clear a cache or mirror.**

## A script vendor you load was breached

The vendor did not hold your secrets; it served code to your visitors from your pages (tag manager, A/B testing, analytics). Steps 1, 6 and 7 still apply. Add these.

1. **Assume your visitors received the attacker's code for the whole window.** Take the window from the vendor's notice and researchers' timelines, not from a clean fetch today.
2. **Read your own copy of the vendor code.** Every project script field and experiment custom code (or custom HTML tag in a tag manager). Look for unfamiliar domains, `atob(` calls and unfamiliar scripts. Snippets served from your own domain count too.
3. **Audit who and what can write to the vendor account, and rotate those credentials.** Users, API tokens, integrations.
4. **Rotate secrets in non-`HttpOnly` cookies.** Page scripts could read them.
5. **Treat card data typed into your own forms in the window as exposed.** Fields in a hosted payment iframe are out of a page script's reach. If card data may be exposed, PCI breach response applies.
6. **Decide on customer notice.** Counsel decides whether a clock started.

Afterwards, a restricted `connect-src`, no `'unsafe-eval'` where possible, and CSP reporting harden the pages. That is not containment.

## What not to do with these notices

- Do not state a vendor's early attribution as fact.
- Do not treat a third-party write-up as the vendor's instruction.
- Do not copy a status page into a customer notice. Draft your own after counsel decides whether a clock has started.
