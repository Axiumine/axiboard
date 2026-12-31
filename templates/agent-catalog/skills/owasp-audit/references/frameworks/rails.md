# Rails playbook

Load this during an `owasp-audit` run when recon detects Rails ([detection signals](detection.md)). Rails gives you
strong parameters, CSRF protection, escaped ERB, and parameterized Active Record queries by default. Findings come
from the places code opts out: `permit!`, `Model.find(params[:id])` without a scope, interpolated SQL strings,
`html_safe`, and controllers that skip the authorization callback.

The main checklist already covers Rails admin-engine mounts (A02), ERB sinks and JSON-LD (A05), and Devise
`:validatable` (A07). This playbook adds the controller and model checks, and upload processing (check 6).

Findings use the normal OWASP Top 10:2025 categories, verdicts, and `findings.json` format. Fingerprints name the
controller action or model: `owasp-audit/CWE-639/app/controllers/invoices_controller.rb/show`.

## Add these surfaces to the ledger

| Surface | How to enumerate |
|---|---|
| Each route → controller action, including non-resource routes and `member` / `collection` actions | `bin/rails routes` (if it runs) or `config/routes.rb` |
| Each `*_params` method and every other use of `params` in a write | `app/controllers/**` |
| Authorization layer: Pundit, CanCanCan, Action Policy, or hand-rolled `before_action` | `app/policies/**`, `app/models/ability.rb`, `ApplicationController` |
| API-only controllers (`ActionController::API`), GraphQL mutations, Action Cable channels, jobs that take ids | `app/controllers/api/**`, `app/graphql/**`, `app/channels/**`, `app/jobs/**` |
| Active Storage upload processing: variant processor, analyzers, previewers, host ImageMagick policy | `config/application.rb`, `config/environments/*.rb`, `config/initializers`, host `policy.xml` |

```bash
rg -n "^\s*(get|post|put|patch|delete|resources?|member|collection|mount|namespace)\b" config/routes.rb
rg -n "before_action|skip_before_action|after_action :verify_(authorized|policy_scoped)|load_and_authorize_resource|authorize\b|policy_scope" app/controllers
rg -n "def \w+_params" -A4 app/controllers
```

## Checks

### 1. Unscoped finds: IDOR (A01)

**Look for:** a record loaded by a user-supplied id without going through the current user's or tenant's scope:
- `Model.find(params[:id])`, `Model.find_by(id: params[:id])`, `Model.where(id: params[:...])` in a controller whose
  resource belongs to a user or account. The scoped form is `current_user.invoices.find(params[:id])` or
  `Current.account.invoices.find(...)`, or a policy scope
- Pundit apps where an action never calls `authorize` and `ApplicationController` has no
  `after_action :verify_authorized` (or skips it with `skip_after_action`) for that controller
- CanCanCan `load_and_authorize_resource` with `only:` / `except:` that leaves out a custom action
- A `set_<resource>` `before_action` that scopes correctly, plus a custom action that does its own unscoped `find`
- Foreign keys from params (`project_id`, `account_id`) stored on a record with no check that the caller owns the
  referenced record
- Jobs (`perform_later(id)`) and Action Cable channels (`stream_from "room_#{params[:room]}"`) that accept an id and
  never check it

**Find candidates:**

```bash
rg -n "\b[A-Z]\w+\.(find|find_by|find_by!|where)\(\s*(id:\s*)?params\[" app/controllers app/graphql app/channels
rg -n "stream_from .*params|stream_for .*params" app/channels
# portable
grep -rnE "[A-Z][A-Za-z]+\.(find|find_by|where)\( *(id: *)?params\[" app/controllers
```

**Verify:** confirmed when a user from another account can reach the action and the record isn't scoped or authorized
before it's read or changed. Default scopes and `acts_as_tenant`-style gems are real controls only if they're active
on that model in that request (check that the tenant is set before the action runs). Rejected when the find goes
through an association of the current user/account, or `authorize @record` runs on every path before use; name the
line.

### 2. Strong parameters opted out or too broad (A08, A01)

**Look for:**
- `params.permit!`, `params.require(:x).permit!`, `params.to_unsafe_h`, `to_unsafe_hash`. These mark everything as
  permitted, so any column (`role`, `admin`, `account_id`, `confirmed_at`) is writable
- `permit` lists that include privilege or ownership attributes: `:role`, `:admin`, `:account_id`, `:user_id`,
  `:verified`, `:plan`, `:credits`, or nested `*_attributes` for associations the user shouldn't edit
- A permit list shared between a user-facing and an admin controller
- `update(params[:user])` style calls that would raise `ForbiddenAttributesError` and were "fixed" with `permit!`
- Rails 8's `params.expect(user: [...])` is the same allowlist in a stricter wrapper; review its list the same way

**Find candidates:**

```bash
rg -n "permit!|to_unsafe_h|to_unsafe_hash" app/
rg -n "\.permit\(|params\.expect\(" -A3 app/controllers | rg -n ":(role|admin|is_admin|account_id|user_id|owner_id|organization_id|verified|confirmed_at|plan|credits|balance)\b"
```

**Verify:** confirmed when a lower-trust user can submit the attribute and it reaches `create` / `update` on a model where
it changes privileges, ownership, or another tenant's data. Category A08 (CWE-915), or A01 when the attribute is an
ownership or tenant key. Rejected when the attribute is dropped by the permit list, overwritten from `current_user`
before save, or protected by a model-level guard that runs on every save; name the line.

### 3. Raw SQL and interpolated queries (A05)

**Look for:** string interpolation or concatenation into SQL:
- `where("email = '#{params[:email]}'")`, `where("name LIKE '%#{q}%'")`, `having(...)`, `joins("... #{x}")`,
  `group(...)` with a string built from input
- `order(params[:sort])` / `reorder(...)` with a raw param. Recent Rails rejects many non-attribute strings unless
  wrapped in `Arel.sql`, so look for `Arel.sql(params[...])` too. Map sort keys through an allowlist
- `find_by_sql`, `select_all`, `connection.execute`, `exec_query` with interpolated strings
- `sanitize_sql_like` missing on `LIKE` input (wildcard injection, usually low impact)

The safe forms are hash conditions (`where(email: params[:email])`) and placeholders (`where("email = ?", value)`).

```bash
rg -n "(where|having|joins|group|order|reorder|pluck|select|from|find_by_sql|execute|exec_query|select_all)\(\s*\"[^\"]*#\{" app/ lib/
rg -n "Arel\.sql\(.*params|order\(\s*params|reorder\(\s*params" app/ lib/
# portable
grep -rnE "(where|order|find_by_sql|execute)\( *\"[^\"]*#\{" app lib
```

**Verify:** confirmed with a trace from `params` to the interpolated fragment. Rejected when the interpolated value is a
constant, an integer cast (`Integer(params[:id])`), or comes from a fixed allowlist hash; name the line. Brakeman flags
most of these and is a good second source.

### 4. Output escaping and other dangerous sinks (A05, A01, A08)

**Look for:**
- `html_safe`, `raw(...)`, `<%==`, `render html: ... .html_safe`, and permissive `sanitize(..., tags:, attributes:)`
  on user content. Details and the JSON-LD idiom are in the main checklist (A05)
- `render inline:` or `ERB.new(...)` with user-controlled template text (template injection, A05)
- `link_to` / `href` with a user-supplied URL: Rails escapes the attribute but not the scheme, so `javascript:` URLs
  survive. Allow only `http(s):`
- `redirect_to params[:return_to]` (open redirect, A01). Rails 7.0+ raises on off-host redirects when
  `raise_on_open_redirects` is on (the default for apps that load 7.0 defaults); check that it's on and not bypassed
  with `allow_other_host: true`
- `send_file` / `send_data` with a path built from params (path traversal, A01)
- `constantize`, `safe_constantize`, `public_send(params[...])`, `send(params[...])` (A05)
- `YAML.load` (instead of `YAML.safe_load`), `Marshal.load`, or `Oj.load` on request data or cookies (A08)
- `skip_forgery_protection`, `protect_from_forgery with: :null_session`, or `skip_before_action :verify_authenticity_token`
  on controllers that authenticate by cookie (A01)

```bash
rg -n "html_safe|raw\(|<%==|render (inline|html):|ERB\.new" app/
rg -n "redirect_to\s+params|allow_other_host:\s*true|raise_on_open_redirects|send_file\s*\(?\s*params" app/ config/
rg -n "constantize|public_send\(params|\.send\(params|YAML\.load\(|Marshal\.load|Oj\.load" app/ lib/
rg -n "skip_forgery_protection|null_session|skip_before_action :verify_authenticity_token" app/controllers
```

**Verify:** each sink needs the usual trace from a lower-trust principal's input. A CSRF skip is confirmed only on a
state-changing action that authenticates with a session cookie.

### 5. Secrets and environment config (A04, A02)

**Look for:** the Rails master key or a per-environment credentials key tracked in the repo (the `.key` files under
`config/`), `secret_key_base` hard-coded in a YAML file or an initializer, and production config with
`config.consider_all_requests_local = true` or `config.force_ssl` off. Once `secret_key_base` is exposed, signed and
encrypted cookies can't be trusted; they need rotating.

```bash
git ls-files config | rg "master\.key|credentials/.*\.key$"
rg -n "secret_key_base\s*[:=]\s*['\"]" config/
rg -n "consider_all_requests_local\s*=\s*true|force_ssl\s*=\s*false" config/environments/production.rb
```

### 6. Upload processing: ImageMagick and FFmpeg policy (A02, A05)

Active Storage on ImageMagick can be talked into writing files, and with the Disk service into reading any file the
app can read (including `secret_key_base`), by attaching a crafted upload. No variant, preview, or `analyze` call is
required.

**ImageMagick (GHSA-f3w6-w445-fwh9 / CVE-2026-122006).** Affected only when all three are true:

1. Active Storage uses ImageMagick: `config.active_storage.variant_processor = :mini_magick` (the default for
   `load_defaults 6.1` or earlier; `:vips` from 7.0 on). The same setting decides which library analyzes an upload.
2. The host ImageMagick policy does not already deny the coders involved.
3. The app accepts uploads from untrusted users.

Vulnerable `activestorage`: `< 8.0.5.2`, and `>= 8.1, < 8.1.4.1`. The fixed gem ships a policy that denies the `MSL`
coder, the Ghostscript coders and the `gs` delegate; it needs `mini_magick` 5.1 or newer. Check the advisory for the
current floors and for release series with no fix.

```bash
rg -n "variant_processor|load_defaults" config/
bundle exec gem list activestorage
convert -list policy 2>/dev/null || magick -list policy
rg -n "MiniMagick\.(cli_env|cli_prefix|shell)|MAGICK_CONFIGURE_PATH" app config lib
# portable
grep -rnE "variant_processor|load_defaults" config
```

**Verify:** confirmed when all three conditions hold and `activestorage` is below the floor. Category A02 for the unsafe
default processor and policy, A05 where the upload reaches ImageMagick's coder. Rejected when the processor is `:vips`
and nothing else invokes MiniMagick, or the host policy already denies `MSL`, the Ghostscript coders, and `gs`; name the
line or the policy file. The host policy is `needs_validation` until someone runs the policy check on the host that
serves uploads. An app that replaces `MiniMagick.cli_env`, or uses GraphicsMagick (which does not read ImageMagick
policies), does not get the shipped policy.

For an app that cannot upgrade, deny the coders in the system policy (for example `/etc/ImageMagick-7/policy.xml`):

```xml
<policy domain="coder" rights="none" pattern="MSL"/>
<policy domain="delegate" rights="none" pattern="gs"/>
<policy domain="coder" rights="none" pattern="{PS,PS2,PS3,EPS,EPS2,EPS3,EPI,EPSF,EPSI,EPT,EPT2,EPT3,PDF,AI,EPDF,PDFA,POCKETMOD,XPS,PCL}"/>
```

**FFmpeg (GHSA-v924-7rp8-4mxh / CVE-2026-126186), fixed in the same releases.** Video and audio analyzers run
`ffprobe` / `ffmpeg` on attach, on a tempfile named with the uploaded extension. The AviSynth file-read chain needs an
FFmpeg built with `--enable-avisynth` plus AviSynthPlus on the host. Without upgrading, remove
`ActiveStorage::Previewer::VideoPreviewer` from `config.active_storage.previewers` and the video and audio analyzers
from `config.active_storage.analyzers`.

**Secrets, when a read was possible.** Upgrading does not undo a read that already happened: if the conditions held on
a reachable app, rotate `secret_key_base`, the master key, the encrypted credentials, storage and database credentials
and third-party tokens. Changing `secret_key_base` expires sessions and invalidates signed and encrypted cookies and
Active Storage URLs: say so before rotating.
