# Python Startup Hooks and Release-Shape Anomalies

Companion to `dependency-audit` Step 4. Covers three checks a lockfile-and-CVE audit misses for Python:

1. **startup hooks**: `.pth` import lines, `sitecustomize.py`, `usercustomize.py`
2. **release shape** of a version bump: what the new release ships compared with the ones before it
3. the **exposure window** of a floor-only range, and what to do when a known-bad version was installed

## 1. Startup hooks

`site` runs a `.pth` line that starts with `import ` or `import<TAB>` (no leading whitespace) at every interpreter start. Other lines are path entries. `sitecustomize` and `usercustomize` are imported at start if they're on `sys.path`. Check the project venv, CI images and the runner's Python without starting that interpreter, since starting it runs the hooks:

```bash
# Uses find, not python: starting the interpreter would run the hooks you are looking for.
for root in .venv venv "$VIRTUAL_ENV" /opt /usr/lib /usr/local/lib "$HOME/.local/lib"; do
  [ -n "$root" ] && [ -d "$root" ] || continue
  find "$root" -maxdepth 6 -name '*.pth' -path '*-packages/*' -exec grep -lE '^import[[:blank:]]' {} + 2>/dev/null
  find "$root" -maxdepth 6 \( -name sitecustomize.py -o -name usercustomize.py \) 2>/dev/null
done
```

Add other roots as needed (a macOS framework Python is under `/Library/Frameworks/Python.framework/Versions/`). For a container image, run it against the image's exported filesystem, not inside a running container. Note that `python -S -c 'import site; print(site.getsitepackages())'` does not run hooks, but inside a venv it prints the base interpreter's paths, not the venv's.

**How to read hits:**
- Some importers are normal: editable-install finders (`__editable__.*.pth`, `_<name>_editable.pth`), `distutils-precedence.pth` from setuptools, coverage's startup hook, and a distro `sitecustomize.py` (Debian and Ubuntu ship one).
- A candidate finding is a `.pth` that imports a module named after a package you didn't expect, or one that a package added in its latest version. Open the imported module and look for network calls, env reads, `/proc` reads, `exec` or `base64`.
- For a lockfile diff, list the new wheel's top-level entries and compare with the previous version: `unzip -Z1 pkg-X.Y.Z-*.whl | grep -v /`. A new top-level `.pth` or `.py` is a candidate finding. A single-module package such as `six.py` is normal when the prior release had it too.

## 2. Release shape on a version bump

When a Python dependency bump lands, mark it `needs_validation` when the new version:
- is wheel-only, while prior releases shipped a wheel and an sdist. Check `https://pypi.org/pypi/<pkg>/<version>/json` and compare `urls[].packagetype` with the previous version;
- has no matching git tag or GitHub release in the upstream repo the project page links;
- adds top-level files outside the package directory (`*.pth`, a new top-level `.py`);
- is out of step with its sibling packages, when they normally release together (a meta-package and its `-core` at the same version).

None of these proves compromise. Each is a reason to hold the bump and read the diff before it ships. A version yanked or removed from PyPI soon after release is a stronger signal: check whether any lockfile, cache or image resolved it.

## 3. Exposure window and remediation

- Note in the report every Python requirement that is a floor-only range (`>=`, no upper bound and no lockfile) for a package that runs code at install or start. Such a range installs whatever is newest, including a bad release live for an hour. The fix is a hash-pinned lockfile (`uv lock`, `pip-compile --generate-hashes`, `poetry lock`) installed with hash checking, plus a cooldown before taking new releases where the tool supports it.
- If a known-bad version was installed, do this with the user's yes: uninstall it, delete the dropped `.pth` and module from `site-packages`, rebuild the venv or image, and pin the last safe version. Then **rotate every credential that user, runner or container could read** (env vars, credential files, `.env`, cloud and OIDC-federated access, registry and git tokens), not only the ones the project uses. Upgrading or uninstalling stops the next run. It does not undo data already sent.
- Search CI logs, caches, built images and proxy or DNS logs for the bad version and the reported exfil host. Review cloud sign-in logs for the identities those hosts could reach. Incident handling beyond that goes to whoever owns it.
