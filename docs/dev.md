# Developing ai-harness-export

Instructions for building and working on this package itself. For using the tool, see [usage](usage.md).

## Setup

Requires Node.js 20.12 or newer (macOS or Linux).

```sh
git clone https://github.com/bguiz/ai-harness-export.git
cd ai-harness-export
npm ci
```

There is no build step: the package is plain ESM JavaScript, and `cli.js` runs straight from source.
The only runtime dependency is `@clack/prompts` (the picker). `vitest` is the only dev dependency.
Both are pinned to exact versions in `package.json`.

## How to test this locally

### 1. Automated unit tests

```sh
npm test                              # whole suite (vitest run)
npx vitest run test/naming.test.js    # one file
npx vitest run -t "same minute"       # tests whose name matches
npx vitest                            # watch mode while you edit
```

- Tests are unit tests. They build fake Claude Code sessions in temporary directories and point the tool at
  them with the `AI_CHAT_EXPORT_HOME` environment variable, so they never read or write your real `~/.claude`.
- The suite runs with `TZ=UTC` (set in `vitest.config.js`) so time-dependent tests are deterministic. Tests
  that need another time zone pass one explicitly.
- Fixtures: `test/fixtures/make.js` (temporary homes and sessions) and `test/fixtures/scenarios.js`
  (the same logical chat written in the shape of each supported Claude Code version).
- A couple of tests use file permissions (`chmod`) to simulate unreadable folders. One is skipped when run as root.

### 2. Real-data tests (generate your own)

Real-data tests run the adapter over chats from your own Claude Code history. They are **not part of the
repository**: `test/real/` is git-ignored, and each contributor generates their own files there, because chats
are private and specific to each machine. Nothing under `test/real/` should be committed. Tests in that folder
are skipped unless you set `REAL_DATA=1`:

```sh
REAL_DATA=1 npx vitest run test/real
```

The tests must read `~/.claude` read-only and write only to a temporary directory. Never copy chat text, paths
or session ids from your history into a committed file.

You can ask an AI coding harness (such as Claude Code) to write these for you. Copy one of the prompts below.

**(a) Write a real-data test for one of your repos:**

```text
Write a real-data test for the ai-harness-export repo. Read-only on my Claude Code history.

1. Pick a project directory I have used with Claude Code. Ask me which one if unsure. Call it <your-repo>,
   with absolute path <abs-path>.
2. Its session dir is ~/.claude/projects/ followed by the absolute path with every "/" replaced by "-".
   Only read from it. Never modify, move or delete anything under ~/.claude.
3. Inspect the shape with `node scripts/census.js` or by reading a few lines. Do not print, copy or quote chat
   text, ids or paths into files or into the conversation.
4. Create test/real/<your-repo>.test.js:
   - Wrap it in `describe.skipIf(!process.env.REAL_DATA)`.
   - Call claudeCode.listSessions(<abs-path>) from src/adapters/claude-code/index.js.
   - Assert the sessions are sorted newest first by startedAt.
   - Export every session with write() from src/stages/write.js, passing a mkdtemp directory as projectDir
     and names from assignNames(). Do not use run(), because it writes into the project directory.
   - Read the exported files and assert none contains <system-reminder>, <command-name>, <local-command-
     or <task-notification.
   - Assert the ParseReport from the export has an empty unknownEntries object.
   - Remove the temp directory in afterAll.
5. Keep every assertion generic. Never embed my text, paths or ids in the test.
6. Run `REAL_DATA=1 npx vitest run test/real` and report pass and fail counts only.
```

**(b) Build sanitised synthetic fixtures from the shape of real sessions:**

```text
Build sanitised synthetic Claude Code session fixtures for this repo's tests, based on the shape of my real
sessions. Do not copy any real text.

1. Inspect the shape only, read-only, under ~/.claude/projects. Record entry types, which entries carry a
   `version` field, where isMeta, origin.kind and isSidechain occur, and the content block types (text,
   thinking, tool_use, tool_result). Summarise the counts in a table. Do not print message text, ids, paths
   or cwd values.
2. Create minimal invented sessions in test/fixtures/scenarios.js, using placeholder text such as "example
   prompt". Cover plain, noisy, multiblock, string-content and mixed-version. Match the field names and nesting
   of the real shape, and use the versions you observed.
3. If the shape differs from what scenarios.js already generates, add a new scenario there. Keep NEWEST_TESTED
   in src/adapters/claude-code/registry.js at or above the highest fixture version.
4. Check the new fixtures for leaked text: none of the strings you read from real sessions may appear in them.
5. Run `npm test`. It must pass.
```

**(c) Support a new Claude Code version:**

```text
Claude Code <version> is out and I want ai-harness-export to support it.

1. Run `npm run census` (read-only). Report any new versions or entry types, and any row flagged untested or
   unclaimed.
2. Follow "Adding support for a new Claude Code version" in docs/supported-versions.md. If the shape is
   unchanged, extend the newest parser's range and bump NEWEST_TESTED. If the shape changed, add a parser
   under src/adapters/claude-code/parsers/ with its own non-overlapping range, and register it in PARSERS.
3. Add fixtures for that version, following prompt (b).
4. Run `npm test` and `REAL_DATA=1 npx vitest run test/real`. Both must pass before you finish.
5. Do not commit.
```

### 3. Run the CLI from source

From inside any project directory that you have used with Claude Code:

```sh
node /path/to/ai-harness-export/cli.js --latest       # export the most recent chat
node /path/to/ai-harness-export/cli.js --all          # export every chat
node /path/to/ai-harness-export/cli.js                # interactive picker (needs a real terminal)
```

To get a plain `ai-harness-export` command on your PATH that always runs your working copy:

```sh
npm link          # in this repo; undo with: npm unlink -g ai-harness-export
```

Exports are written to `.ai-chat/` in the directory you ran it from. That includes your project, so
remember to gitignore it.

### 4. Run against a scratch copy (safe, recommended)

To try the tool without touching your real chat folder or project, copy some sessions into a throwaway home.
Claude Code stores a project's chats in `~/.claude/projects/<project path with every "/" replaced by "-">/`:

```sh
SCRATCH=$(mktemp -d)
mkdir -p "$SCRATCH/proj" && cd "$SCRATCH/proj"
ENC=$(pwd -P | sed 's|/|-|g')
mkdir -p "$SCRATCH/home/.claude/projects/$ENC"
cp ~/.claude/projects/<some-project-dir>/*.jsonl "$SCRATCH/home/.claude/projects/$ENC/"

AI_CHAT_EXPORT_HOME="$SCRATCH/home" node /path/to/ai-harness-export/cli.js --all
ls .ai-chat
```

You can also hand-edit the copied `.jsonl` files to try odd cases, for example an entry with `"version":"9.9.9"`
to see the "newer than tested" note, an unknown entry `type`, or a malformed line.

### 5. Check the interactive picker

The picker needs a TTY, so it is not covered by the unit tests. Run it in a real terminal (see section 4
for a safe setup) and check: arrows move, space toggles, enter exports, Ctrl+C cancels without writing files,
and long rows do not wrap. Try a narrow window too.

### 6. Compare against the original script

`original_script.sh` is the reference behaviour. For a chat with no noise, the exported text should match the
script's `jq` output byte for byte:

```sh
jq -r 'select(.type=="user" or .type=="assistant") |
  "[" + .type + "]\n" +
  (.message.content // .content | if type=="string" then . else .[]? | select(.type=="text") | .text end) +
  "\n"' path/to/session.jsonl > /tmp/script-output.txt
diff /tmp/script-output.txt .ai-chat/<exported-file>.txt
```

Real chats differ by design, because this tool also drops noise (system reminders, command wrappers, subagent
turns, and so on).

### 7. Check the packaged tool

```sh
npm pack --dry-run        # lists exactly which files would be published
npm pack                  # creates ai-harness-export-<version>.tgz
mkdir /tmp/try && cd /tmp/try && npm init -y && npm install /path/to/ai-harness-export-<version>.tgz
npx ai-harness-export --help
```

Delete the `.tgz` afterwards. `prepublishOnly` runs `npm test`, so `npm publish` fails if the suite is red.

## Publishing to npm

Do these in order. Nothing here is automated: publishing is a deliberate, manual step.

### 0. Check the package name

The package is published as `ai-harness-export` (unscoped). It was not found on the npm registry when checked
on 2026-12-08, but names can be claimed at any time, so re-check right before publishing:

```sh
npm view ai-harness-export     # an E404 "Not Found" error means the name is still free
```

The installed command is also `ai-harness-export`, so users run `npx ai-harness-export`. If the name has been
taken by then, either pick another name or use a scoped one such as `@<your-npm-username>/ai-harness-export`
(scoped packages are private by default, so publish with `--access public`), and update `name` and `bin` in
`package.json` plus every `npx` command in `README.md` and `docs/`.

The GitHub repository is `bguiz/ai-harness-export`; the `repository`, `homepage` and `bugs` fields in `package.json` point at it.

### 1. One-off setup

- Have an npm account with two-factor authentication enabled. For a scoped name, the scope must match your
  npm username or an organisation you belong to.
- Log in: `npm login`, then confirm with `npm whoami`.
- Add a licence file. `package.json` says `GPL-3.0` but the repo has no `LICENSE` file, so the published package
  would carry no licence text. Add the GPL-3.0 text as `LICENSE` and include it in the `files` whitelist.
- Confirm `package.json` metadata: `description`, `keywords`, `repository`, `homepage`, `bugs`, `license`,
  `engines` (`>=20.12.0`), `bin`, and `files` (the whitelist decides what ships; `docs/` and tests do not).

### 2. Pre-flight checks

```sh
git status                      # clean working tree, on the branch you intend to release from
npm ci && npm test              # green
REAL_DATA=1 npx vitest run test/real   # optional, against your own chats
npm run census                  # optional: any entry types no parser claims?
npm pack --dry-run              # shipped files are exactly the intended ones
```

If the census or notes show a newer Claude Code version, follow the onboarding steps in
[supported versions](supported-versions.md) before releasing, and make sure `NEWEST_TESTED` is current.
Also do the packaged-tool check in "How to test this locally", section 7.

### 3. Version, tag and publish

The version is currently `0.0.0`. Use semantic versioning (`0.x` while the output format may still change).

```sh
npm version 0.1.0               # bumps package.json, commits, and creates the git tag v0.1.0
npm publish --dry-run           # shows what would happen without publishing
npm publish                     # unscoped name
npm publish --access public     # scoped name (@bguiz/...)
git push && git push --tags
```

`prepublishOnly` runs `npm test` automatically, so a failing suite blocks the publish. npm prompts for a
one-time password if two-factor authentication is on.

### 4. Verify the release

```sh
npm view <package-name> version          # shows the new version
cd "$(mktemp -d)" && npx <package-name>@latest --version
```

Then run `npx <package-name>` from a real project directory and check the picker works end to end.
If you have a GitHub repo, create a release for the tag with short notes.

### 5. If something goes wrong

- Within 72 hours you can `npm unpublish <package-name>@<version>`, but avoid it: it disrupts anyone who
  installed it. Prefer publishing a fixed patch version.
- To warn users off a bad release without removing it: `npm deprecate <package-name>@<version> "reason"`.
- Never publish from a dirty tree or with failing tests.

### Optional: automate with GitHub Actions

A tag-triggered workflow that runs `npm ci`, `npm test` and `npm publish --provenance --access public` can replace
the manual steps. It needs an npm automation token stored as the `NPM_TOKEN` repository secret and the
`id-token: write` permission for provenance. Not set up yet.

## Version census

`npm run census` scans your own `~/.claude/projects` (read-only) and prints Claude Code version by entry type
counts, flagging anything no parser claims. Run it after a Claude Code upgrade. See
[supported versions](supported-versions.md) for what to do with the result.

## Project layout

```
cli.js                      entry point (package.json "bin")
src/args.js                 argument parsing and help text
src/run.js                  orchestration: list, select, name, write, report
src/stages/                 select.js, name.js, write.js
src/ui/                     picker (clack) and row formatting
src/adapters/claude-code/   discovery, per-version parsers, noise rules
scripts/census.js           version census
test/                       unit tests and fixtures
```

See [contributing: adapters](contributing-adapters.md) for the adapter contract.
