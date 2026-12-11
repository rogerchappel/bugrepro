# bugrepro 🪲

Tiny, polite repro bundles for bugs that need more than "it broke on my machine".

`bugrepro` captures a failing local command, redacts common secrets, copies the fixtures you choose, and writes a shareable bundle with `REPRO.md` plus `repro.json`. It is local-first: no uploads, no accounts, no hidden network calls.

## Install

> **Not yet published:** `bugrepro` does not have a public npm release yet.
> Until the first release is published, install and run it from a source
> checkout:

```bash
npm ci
npm run build
node dist/cli.js --help
```

## Examples

Capture a failing command and one fixture directory:

```bash
bugrepro capture --out .repro --fixture tests/fixtures -- npm test
```

Use `--max-bytes <bytes>` to set the capture ceiling for each of stdout and
stderr (the default is 64,000 bytes per stream). When a stream exceeds the
ceiling, `bugrepro` keeps its tail and drops any leading partial UTF-8
character, so `REPRO.md` and `repro.json` always contain valid UTF-8 text. A
complete character larger than the ceiling is omitted.

Capturing to an existing `--out` path replaces the bundle as one unit, so files
from an earlier capture cannot leak into the new manifest or archive. Requested
fixtures are checked before replacement; if one is missing or invalid, the
existing bundle is left unchanged.

Redact a log with a custom rule:

```bash
bugrepro redact --redact 'hostname::internal\\.example\\.test::[host]' failing.log
```

Pack the bundle:

```bash
bugrepro pack .repro --out repro.tar.gz
```

Packing requires both `REPRO.md` and a valid `repro.json`; the manifest command
must be a non-empty array of strings. Before packing or replaying, bugrepro
validates the complete persisted schema: capture timestamps and command result,
platform/runtime facts, every fixture's source, bundled path and byte count,
string redaction names, and optional Git facts. Invalid data fails with an
`Invalid repro.json` diagnostic before an archive is created or a command is
started. Schema version `1` is the compatibility boundary; consumers should
reject other versions instead of guessing their shape. The archive output must
be outside the input bundle so that an archive can never include itself.
Without `--out`, the archive is written in the current directory as
`<bundle-name>.tar.gz`.
Packing writes to a temporary sibling and publishes it only after both `tar`
and the output stream finish successfully. If spawning, writing, or `tar` fails,
the temporary output is removed, any running `tar` helper is terminated, and any
pre-existing target is left unchanged, so a failed pack reports the error and the
command exits rather than hanging on the abandoned archive.

Replay after unpacking and reviewing the command:

```bash
bugrepro replay .repro
```

Code-executing commands ask for confirmation unless you pass `--yes`. Only
non-code-executing `cat` and `grep` commands can replay without a prompt; see
[Replay Safety](docs/replay-safety.md) for the complete policy.

## Runnable demo

From a checkout, generate a minimal repro bundle from the checked-in fixture:

```bash
npm run build
bash demo/run-minimal-bundle.sh
```

See [docs/tutorials/capture-a-minimal-repro.md](docs/tutorials/capture-a-minimal-repro.md)
for the walkthrough and [docs/promo/minimal-repro-brief.md](docs/promo/minimal-repro-brief.md)
for a short recording outline.

## What goes in a bundle

- command, exit code, runtime, duration
- bounded stdout/stderr with redactions applied
- Node/npm/git/platform facts
- git branch/commit/dirty status when available
- only fixture files you explicitly name; directory captures honor `.bugreproignore` files at the selected directory root and nested directories
- `REPRO.md` for humans and `repro.json` for tools

Every requested fixture must exist. Capture fails with the requested path before
writing a bundle when evidence is missing. Files outside the capture working
directory use their basename; if two requested sources would map to the same
bundled path, capture fails and reports both sources instead of overwriting one.
A `.bugreproignore` file in a selected fixture directory (including nested directories during directory expansion) can list glob patterns
(one per line; blank lines and `#` comments are ignored) to omit files and
subdirectories. For example, `*.tmp` and `generated/` exclude temporary files
and a generated directory. Nested rules apply to paths within their own directory. The ignore file itself is not copied; explicitly
selected individual files are included as named, subject to rules in their parent directory.

## Safety

- Review `REPRO.md` before sharing.
- Prefer narrow `--fixture` paths over whole repositories.
- Add custom `--redact name::pattern::replacement` rules for project-specific identifiers.
- `bugrepro` does not upload bundles or containerize arbitrary systems.

See the [Redaction Guide](docs/redaction.md) for default rules, custom patterns,
and sharing checks. The [Replay Safety policy](docs/replay-safety.md) explains
which commands require confirmation, when `--yes` is appropriate, and why
replay is not sandboxed.

## Contributing

Please keep changes small, tested, and local-first. Run:

```bash
npm test
npm run check
npm run build
npm run smoke
npm run package:smoke
npm run release:check
bash scripts/validate.sh
```

See [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md), [docs/redaction.md](docs/redaction.md), [docs/replay-safety.md](docs/replay-safety.md), and [docs/PRD.md](docs/PRD.md).

## Development

Use Node.js 20 or newer. Run the same checks locally before opening a PR:

```sh
npm run build
npm run check
npm test
npm run smoke
npm run package:smoke
npm run release:check
```

## Releases

There is no public npm release yet. After the first reviewed release is
published, this section and the installation instructions will be updated with
the registry command.

Pushing a `v*.*.*` tag runs the reviewed release workflow. The workflow checks
ReleaseBox readiness and the full release suite, then publishes the package to
npm with provenance and attaches the same tarball to a GitHub release.

## License

MIT
