# IMPL: ai-harness-export implementation specification

Inputs: [PRD.md](PRD.md) (requirements), [Q.md](Q.md) (decision log), [original_script.sh](original_script.sh) (reference behaviour).
Audience: the engineer(s) building the MVP. Section references like "PRD 6.2" point at PRD.md.

Revision notes (v2): slices reorganised into parallel waves with file ownership and a DAG; tests moved to Vitest; picker moved to `@clack/prompts`; new section 6 on format drift and version-specific parsers. Section 6 goes beyond the current PRD (which only lists format drift as an open question), so PRD 6.1/6.2/7 should be amended to match.

## 1. Technical decisions

| Area | Decision | Why |
|---|---|---|
| Language | Plain JavaScript, ESM, JSDoc types. No build step. | `npx` runs source directly; fewest moving parts. |
| Node | `>=20` (already in package.json `engines`) | Matches `@clack/prompts` and Vitest requirements. |
| Runtime deps | **One:** [`@clack/prompts`](https://www.npmjs.com/package/@clack/prompts) for the picker. Pin the exact version installed in S0. | Gives arrow/space/enter multiselect, scrolling (`maxItems`) and cancel handling without hand-rolled raw-mode code. Everything else (semver compare, time formatting, jsonl streaming) is internal. |
| Dev deps | **Vitest** (pin exact). Run with `vitest run`; `npm test` maps to it. | Test runner, mocking (`vi.mock`), table tests (`it.each`), env-gated suites. |
| Streaming | `readline.createInterface` over `fs.createReadStream`, `JSON.parse` per line in try/catch. | PRD 7: sessions of 4+ MB observed. |
| UI streams | Picker is given `output: process.stderr`; exported absolute paths print on **stdout**. | `ai-harness-export --latest` stays pipeable. |
| Exit codes | `0` success or nothing selected; `1` runtime/user error; `2` usage error; cancel in the picker exits `0` with no files written and a "Cancelled." message on stderr. | Scriptable. |

## 2. Repository layout

```
cli.js                         # shebang entry (package.json bin): parse args, call run()
vitest.config.js
src/
  types.js                     # JSDoc typedefs: Message, SessionInfo, Adapter, Stage signatures (frozen in S0)
  args.js                      # argv -> options; help/version text
  run.js                       # orchestration only: list -> select -> name -> write -> report (frozen after S0)
  stages/
    select.js                  # chooses sessions: mode all | latest | interactive
    name.js                    # filename assignment (pure)
    write.js                   # mkdir .ai-chat, render, write, return absolute paths
  render.js                    # messages -> output text (pure)
  time.js                      # human time + filename timestamp (pure, injectable now/tz)
  errors.js                    # UserError with exit code
  ui/
    picker.js                  # @clack/prompts multiselect wrapper
    options.js                 # SessionInfo -> clack options (label/hint), truncation (pure)
  adapters/
    index.js                   # registry: [claudeCode]; pickAdapter(projectDir)
    claude-code/
      index.js                 # adapter: detect, listSessions, readMessages
      paths.js                 # PWD -> session dir
      read.js                  # streaming jsonl reader -> raw entries
      version.js               # per-entry version detection + tiny semver compare
      registry.js              # version -> parser resolution, fallback, drift reporting
      parsers/
        legacy.js              # entries with no usable version / pre-2.x shapes
        v2.js                  # first modern parser (range set from the S1 census)
        # one file per distinct shape; see section 6
      noise.js                 # shared noise predicates reused by parsers
test/
  fixtures/                    # per-version synthetic jsonl (see 3.4)
  *.test.js
scripts/
  census.js                   # version x entry-type census over real data (section 6.6)
```

Everything marked "pure" takes inputs and returns outputs with no IO.

## 3. Core contracts

### 3.1 Adapter contract (PRD 6.5)

```js
/** @typedef {{ role: 'user'|'assistant', text: string, timestamp: string /* ISO */, kind: 'text'|'thinking'|'tool' }} Message */
/** @typedef {{ id: string, startedAt: string /* ISO of first kept message */,
 *              firstUserLine: string, lastAssistantLine: string,
 *              file: string /* absolute path of source */,
 *              versions: string[] /* distinct tool versions seen in the file */ }} SessionInfo */
/** @typedef {{ includeTools: boolean, includeThinking: boolean }} ReadOptions */
/** @typedef {{ unknownEntries: Record<string, number>, untestedVersions: string[], skippedLines: number }} ParseReport */

/** @typedef {{
 *   name: string,
 *   detect(projectDir: string): Promise<boolean>,
 *   listSessions(projectDir: string): Promise<SessionInfo[]>,   // only sessions with >=1 kept message; sorted by startedAt, newest first
 *   readMessages(session: SessionInfo, opts: ReadOptions, report: ParseReport): AsyncIterable<Message>,
 * }} Adapter */
```

- `listSessions` always applies the **default** filter when deciding whether a session is "real" and when computing summary lines, so the list does not change with `--include-*` flags.
- `startedAt` is the first kept message's timestamp (PRD 6.3), not file mtime.
- `firstUserLine` / `lastAssistantLine`: first non-empty line of the first user / last assistant message, untruncated; the UI truncates.
- `report` is a mutable accumulator the adapter fills in; `run.js` prints it once at the end on stderr (section 6.4).
- Archived chats need no special handling: they are ordinary files (PRD 6.1).
- Core never sees raw jsonl. V2 harnesses add a folder under `adapters/` and one registry line.

### 3.2 Stage contracts (frozen in S0)

`run.js` never changes after S0. It calls four stages, each in its own module with a fixed signature, so slices swap one module's internals without touching shared files.

| Stage (module) | Signature | Owner after S0 |
|---|---|---|
| list (`adapters/claude-code/index.js`) | `(projectDir) -> SessionInfo[]` | S1 |
| select (`stages/select.js`) | `(sessions, options) -> Promise<SessionInfo[]>` | S3 |
| name (`stages/name.js`) | `(allSessions, tz) -> Map<id, filename>` | S2 |
| write (`stages/write.js`) | `(selected, names, adapter, options) -> Promise<string[]>` | S4 (render) / S0 |

### 3.3 Output rendering (PRD 6.3)

For each message, emit `"[" + role + "]\n" + text + "\n\n"`. This reproduces the script: `jq -r` emits one string per text block, each ending in `\n`, plus the string's own trailing `\n`. A message with several text blocks therefore repeats its `[role]` header per block, so `readMessages` yields **one `Message` per text block**. For `--include-tools` / `--include-thinking`, extra blocks are yielded with `kind` `tool` or `thinking` and rendered with headers such as `[assistant:thinking]`, `[assistant:tool_use <name>]`, `[user:tool_result]` (labels finalised in S4, documented in README).

### 3.4 Filename assignment (PRD 6.3)

`assignNames(allSessions, tz) -> Map<sessionId, filename>`:
1. Base = local `YYYYMMDD-HHMM` of `startedAt`.
2. Group **all listed sessions** (not just selected) by base.
3. In each group sort by `startedAt` then `id`. First keeps `<base>.txt`; others get `<base>-<first 8 chars of id>.txt`.

A chat's name never depends on what else was selected, so re-export overwrites the same file.

### 3.5 Fixtures

A helper `test/fixtures/make.js` writes jsonl into a temp `HOME` (env `AI_CHAT_EXPORT_HOME`), so tests never touch the real `~/.claude`. Fixtures are **per parser version** where shapes differ (section 6.5), plus these scenario types, each producible for every supported version:
- `plain`: user/assistant `text` only (parity baseline).
- `noisy`: one example of every noise rule (PRD 6.2).
- `multiblock`, `string-content` (including the script's `.content` fallback), `malformed`, `empty` (noise only; must not be listed), `same-minute`.
- `mixed-version`: one file whose entries carry two different `version` values.
- `unknown-version`: versions older and newer than any registered parser, and entries with no `version`.
- `unknown-entry`: an entry type no parser knows.

## 4. Vertical slices

Every slice is end-to-end (CLI to file on disk) and independently demoable. Parallelism is made safe by **file ownership**: each slice may edit only the files it owns; shared files are frozen by S0.

### 4.1 Slice overview

| Slice | Name | Wave | Depends on | Owns (only these files) | Est. |
|---|---|---|---|---|---|
| S0 | Walking skeleton and frozen seams | 0 | none | `cli.js`, `package.json` (all deps), `vitest.config.js`, `src/types.js`, `src/run.js`, `src/errors.js`, `src/render.js` (baseline), `src/stages/*` (baseline stubs), `test/fixtures/make.js`, baseline `adapters/**` | 1d |
| S1 | Versioned parsing, filtering, listing | 1 | S0 | `src/adapters/**`, `scripts/census.js`, `test/fixtures/<version dirs>`, `test/adapter-*.test.js` | 2.5d |
| S2 | Stable filenames and collisions | 1 | S0 | `src/stages/name.js`, `test/naming.test.js` | 0.5d |
| S3 | Interactive picker (clack) | 1 | S0 | `src/ui/**`, `src/time.js`, `src/stages/select.js`, `test/picker-*.test.js`, `test/time.test.js` | 1d |
| S4 | CLI flags, help, include-* rendering | 1 | S0 | `src/args.js`, `src/render.js`, `src/stages/write.js`, `test/args.test.js`, `test/render.test.js` | 1d |
| S5 | Hardening, drift guards, real-data checks | 2 | S1, S2, S3, S4 | `src/errors.js`, `test/robustness-*.test.js`, `test/real/**` | 1d |
| S6 | Packaging, docs, release | 2 | S1, S2, S3, S4 | `package.json` (non-dependency fields), `README.md`, `.gitignore`, `.github/**` | 0.5d |

Rules that make Wave 1 collision-free:
- Wave 1 slices touch **pairwise disjoint file sets** (see the "Owns" column); none edits `run.js`, `types.js` or `package.json` dependencies.
- S4 owns `render.js` and `write.js`; S1 only produces `Message` objects (including `kind`), never rendered text.
- S3 owns `select.js`, which in S0 already handles `all` and `latest`; S3 adds only the `interactive` branch.
- Integration of Wave 1 happens at merge time through the frozen stage signatures, and is verified by the cross-slice integration test below (owned by S5).
- Wave 2 slices (S5, S6) are also disjoint from each other. S5 touches `errors.js`, which S0 created and no Wave 1 slice edits.

### 4.2 Flow of slices (DAG, left to right)

```mermaid
flowchart LR
  S0["S0 Skeleton<br/>+ frozen seams"]
  S1["S1 Versioned parsing<br/>+ listing"]
  S2["S2 Stable filenames"]
  S3["S3 Picker (clack)"]
  S4["S4 Flags + rendering"]
  S5["S5 Hardening<br/>+ drift guards"]
  S6["S6 Packaging<br/>+ docs"]

  S0 --> S1
  S0 --> S2
  S0 --> S3
  S0 --> S4
  S1 --> S5
  S2 --> S5
  S3 --> S5
  S4 --> S5
  S1 --> S6
  S2 --> S6
  S3 --> S6
  S4 --> S6
```

Waves (all slices in a wave can run in parallel):

| Wave | Slices | Parallelism |
|---|---|---|
| 0 | S0 | one engineer |
| 1 | S1, S2, S3, S4 | up to four engineers |
| 2 | S5, S6 | two engineers |

Critical path: S0 (1d) -> S1 (2.5d) -> S5 (1d) = 4.5 days elapsed with four people; about 7.5 engineer-days total. With one engineer: S0, S1, S4, S3, S2, S5, S6.

### S0. Walking skeleton and frozen seams
User value: `ai-harness-export --latest` and `--all` write text files for real chats.
Scope:
- `package.json`: create `cli.js` with shebang and `chmod +x`; add `@clack/prompts` (runtime) and `vitest` (dev), both pinned exact; `scripts.test = "vitest run"`.
- `src/types.js` with the contracts in 3.1; `run.js` calling the four stages in 3.2; `errors.js` (`UserError`).
- Baseline adapter, enough to satisfy the contract: `paths.js` (session dir = `~/.claude/projects/` + `PWD` with every `/` replaced by `-`, like `${PWD//\//-}`), streaming reader, and a naive parser (user/assistant `text` blocks and string content, script parity). Populates the full `SessionInfo`.
- Baseline `name.js` (timestamp only), `write.js` (`<PWD>/.ai-chat/<name>.txt`), `select.js` (`all`/`latest`), minimal argv (`--latest`, `--all`).
- `vitest.config.js`; `make.js` fixture helper; a first integration test that spawns `cli.js` against a temp HOME and cwd.
Acceptance:
- On `plain`, output equals the script's output (parity test lands in S1) and the path prints on stdout.
- No session dir: exit 1, "No Claude Code chats found for <PWD>".
- A spike on a dotted-path project confirms or refutes the directory encoding; outcome recorded in PRD section 11.

### S1. Versioned parsing, filtering, listing (owner of `src/adapters/**`)
User value: exports contain only real conversation, across Claude Code versions, with a warning when the format is untested.
Scope:
- Everything in section 6: per-entry version detection, parser registry, per-version parsers, fallback and drift reporting.
- All PRD 6.2 noise rules, implemented as named predicates in `noise.js` (`isMeta`, `nonHumanOrigin`, `wrapperPrefix`, `sidechain`, `nonMessageType`, `toolOrThinking`, `emptyAfterFilter`) so each is separately testable and the drop reason is debuggable.
- `listSessions`: one streaming pass per `*.jsonl` directly in the session dir (ignore subdirectories); collect `startedAt`, summary lines, `versions`; drop sessions with no kept message; sort by `startedAt` descending (not mtime); bounded concurrency (about 8).
- `scripts/census.js` (6.6) and the version-onboarding playbook (6.7).
Acceptance:
- Every noise rule has its own test; `noisy` yields exactly the expected messages under every registered parser.
- **Parity test:** for `plain`, `multiblock`, `string-content`, run the jq expression from `original_script.sh` and our renderer and assert byte-identical output (skipped with a notice if `jq` is missing; jq is a dev-only test tool).
- All section 6 acceptance tests pass.

### S2. Stable filenames and collisions (owner of `stages/name.js`)
User value: reruns overwrite the same file; same-minute chats never clobber each other.
Scope: implement 3.4; timestamps in the local timezone, with an injectable `tz`. `run.js` already passes the **full** list to `name`.
Acceptance: `same-minute` fixture gives `<base>.txt` and `<base>-<id8>.txt`; exporting only the second chat, then both, then only the second again always yields the same names; tests pin `TZ` to two zones.
Parallel-safe because the stage is pure and testable with hand-built `SessionInfo` arrays.

### S3. Interactive picker (owner of `src/ui/**`, `time.js`, `select.js`)
User value: the main experience: arrows, space, enter, with a summary of the focused chat.
Scope:
- `time.js`: `humanTime(date, now, tz)` gives "Today 3:05pm GMT+8", "Yesterday 10:21pm GMT+8", a weekday within the last 6 days, else "12 Nov 10:21pm GMT+8". Built on `Intl.DateTimeFormat` with `timeZoneName: 'short'`; `GMT+8` or `SGT` are both acceptable (PRD 11). `now` and tz injectable.
- `options.js` (pure): map each `SessionInfo` to a clack option: `label` = human time plus truncated first user line; `hint` = truncated last assistant line (clack shows the hint on the focused row). Truncate to terminal width, strip control characters and ANSI, collapse to one line.
- `picker.js`: `multiselect({ message, options, required: false, maxItems: <rows that fit>, output: process.stderr })`; space toggles, enter submits; `isCancel` leads to `cancel()` and exit 0 with no files. Empty selection prints "Nothing selected." and exits 0.
- `select.js` delegates to `picker.js` when mode is `interactive`.
- **Spike first (0.25d):** confirm in the pinned clack version that (a) `hint` renders only for the active option and fits a long line, (b) `maxItems` scrolls long lists, (c) `output: process.stderr` is honoured. If (a) fails, show the last-assistant line through `log.message` above the list instead; the `options.js` contract is unchanged.
Acceptance:
- `options.js` unit tests: truncation, control-character stripping, one-line guarantee.
- `time.js` tests with pinned `now` and tz.
- Picker tests mock `@clack/prompts` with `vi.mock` for confirm, cancel and empty-selection paths.
- Manual checklist on macOS Terminal and iTerm2: arrows, space, enter, ctrl+c leaves the terminal usable, resize mid-picker, 100+ chats scrolls.
- One macOS-only pseudo-TTY smoke test (`script -q /dev/null`) sends keys and asserts the file appears; skipped elsewhere.

### S4. CLI flags, help, include-* rendering (owner of `args.js`, `render.js`, `write.js`)
User value: a scriptable and discoverable CLI.
Scope:
- `args.js`: `--all`, `--latest`, `--include-tools`, `--include-thinking`, `--help`/`-h`, `--version`/`-v`. Unknown flag exits 2 with usage; `--all` with `--latest` is a usage error. Non-TTY stdin without `--all`/`--latest`: usage hint, exit 2. `--version` reads package.json.
- `render.js`/`write.js`: header labels for `kind` `thinking`/`tool` (3.3); the default output stays byte-identical to the script.
Acceptance: flag matrix test (each flag alone and combined) on `noisy`: tool and thinking blocks appear only when requested; the session list is unchanged by them.

### S5. Hardening, drift guards, real-data checks (Wave 2)
User value: it does not fall over on real-world data, and silent breakage on new Claude Code releases is caught.
Scope:
- Malformed lines skipped; one stderr line per file ("skipped N unreadable lines in <file>").
- Clear `UserError` messages for unreadable session dir, unwritable `.ai-chat/`, source file removed mid-run; stack traces only with `DEBUG=1`.
- Safety tests: never writes outside `.ai-chat/`; source jsonl mtime and hash unchanged.
- Memory stays flat on a synthetic 200 MB jsonl.
- **Cross-slice integration test** over `plain`, `noisy`, `mixed-version`, `unknown-version` fixtures: list, name, select (non-interactive), write, assert files and stderr report.
- **Real-data smoke test** (`describe.skipIf(!process.env.REAL_DATA)`), generated per contributor from their own projects and kept in the git-ignored `test/real/` (see docs/dev.md for the prompts): run listing and `--all` against a real project; assert no output contains `<system-reminder>`, `<command-name>`, `<local-command-`, `<task-notification`; list is newest first; fail loudly if the drift report shows unknown entry types that are not in the known-ignored list.
Acceptance: all above green on macOS.

### S6. Packaging, docs, release (Wave 2)
User value: `npx ai-harness-export` works cold.
Scope: `package.json` `files` whitelist (`cli.js`, `src`, README, LICENCE), `repository` URL check, `prepublishOnly: npm test`; verify `npm pack` then install the tarball into an empty dir and run it; README (usage, flags, output location and naming, gitignore recommendation, what is filtered, supported Claude Code versions and the drift warning, adapter-contract stub); add `.ai-chat/` to this repo's `.gitignore`; optional macOS CI workflow running `npm test`.
Acceptance: PRD section 8 criteria demonstrably met (checklist in the PR).

## 5. Test strategy (Vitest)

| Layer | What | Runs |
|---|---|---|
| Unit (pure) | noise predicates, version compare, registry resolution, parsers, naming, time, options, render | every `npm test` |
| Parser contract | every registered parser against the shared scenario fixtures, normalised to the same expected `Message[]` | every `npm test` |
| Parity | our output vs the original jq expression | when `jq` present, else skipped with a notice |
| Integration | spawn `cli.js` with temp HOME and cwd over fixtures | every `npm test` |
| Picker | `vi.mock('@clack/prompts')`; macOS pty smoke | mock always; pty on macOS only |
| Real data | contributor's own projects (git-ignored `test/real/`), plus census | manual, `REAL_DATA=1` |

Per Q.md, tests run on macOS only; Linux is optional and not a gate. `vitest.config.js` sets `env.TZ` for deterministic time tests; tests that need other zones pass `TZ` explicitly to spawned processes.

## 6. Format drift and version-specific parsing

### 6.1 The risk
Claude Code's session jsonl is an **undocumented, internal format that changes between releases**, so the same kind of data can be shaped differently from one version to the next. This is "schema drift". Evidence from the spike on this machine:
- Message entries carry a `version` field (the Claude Code release that wrote them). The 8 sessions checked span versions 2.1.289, 2.1.311, 2.1.319 and 2.1.325 within a few weeks.
- Entry types appear and disappear across sessions (`api-request`, `api-request-blob`, `atis-latch`, `relocated`, `session-owner`, `custom-title`, `ai-title`, `queue-operation`, `attachment`); noise markers such as `isMeta` and `origin.kind` are recent additions.
- One file can mix versions (a chat resumed after an upgrade), so version is a property of the **entry**, not the file.

Failure modes if unhandled: noise leaks into exports; real messages silently vanish; whole sessions disappear from the list. The last two are silent, so detection matters as much as parsing.

### 6.2 Design: detect version per entry, dispatch to a version-specific parser
- `version.js`: `entryVersion(entry, lastSeen)` returns the entry's `version` (strict `x.y.z`, tolerate a pre-release suffix, ignore anything else). Entries without `version` (many metadata entries) inherit the last version seen in the same file; before any is seen they are `unversioned`. A ~20-line `compare(a, b)` replaces a semver dependency.
- `registry.js` holds an ordered list of parsers, each declaring a half-open range:
  ```js
  /** @typedef {{ id: string, range: [min: string|null, max: string|null],   // [min, max)
   *              parse(entry, opts): Message[] | typeof DROP | typeof UNKNOWN }} Parser */
  ```
  `DROP` means "recognised and intentionally not exported" (with a reason code); `UNKNOWN` means "this parser does not recognise this entry".
- `resolve(version)`: exact range match; test-enforced that ranges **do not overlap** and have **no gaps** between the oldest and newest registered range.
- Each parser file is self-contained and may share only `noise.js` predicates that are genuinely version-independent. A parser never imports another parser, so changing one version's logic cannot break another's.
- Dispatch happens inside `readMessages` and `listSessions`: for each raw entry, `resolve(entryVersion(...)).parse(entry, opts)`.

### 6.3 Fallbacks (never crash, never silently lose data)
| Situation | Behaviour |
|---|---|
| Version newer than the newest registered range | Use the newest parser; record the version in `report.untestedVersions` |
| Version older than the oldest range | Use the oldest (`legacy`) parser; record as untested |
| `unversioned` entry before any version is seen | Use `legacy`'s shape sniffing (script-equivalent: `type` is `user`/`assistant`, text blocks or string content) |
| Unparseable `version` string | Treated as `unversioned` |
| Entry type no parser recognises | Dropped from output (safe default: never export what we do not understand), counted in `report.unknownEntries[<type>]` |

### 6.4 Drift reporting (the user must be told)
At the end of a run, `run.js` prints to stderr, only when non-empty:
- `Note: chat(s) written by Claude Code <versions>, newer than tested (<NEWEST_TESTED>); output may be incomplete. Please report at <issues URL>.`
- `Note: ignored N entries of unrecognised types: <type> x<count>, ...` (with the list of types kept in a `KNOWN_IGNORED` allowlist so routine metadata types do not cause noise).
- Exit code stays `0`; this is a warning, not a failure. A `--strict` flag (post-MVP) could turn it into exit 1 for scripts.

### 6.5 Fixtures and tests
- **Per-version fixtures:** `test/fixtures/<parser-id>/` holds the same logical scenarios (`plain`, `noisy`, `multiblock`, `string-content`) written in that version's real shape. Sample shapes are captured from real sessions, then sanitised.
- **Parser contract test:** for each registered parser and each scenario, parsing yields the same normalised `Message[]`; adding a parser without fixtures fails the suite.
- **Registry tests:** no overlaps, no gaps, `resolve()` correct on boundaries (`min` inclusive, `max` exclusive), `unversioned` and garbage versions.
- **Mixed-version test:** a file with two versions dispatches each entry to its own parser.
- **Fallback tests:** newer, older, unversioned and unknown-entry fixtures produce the notes in 6.4 and still export the recognised messages.
- **Guard test:** `NEWEST_TESTED` (a constant next to the registry) must be `>=` the max of every fixture version, so adding a fixture forces updating it consciously.

### 6.6 Early detection: version census
`scripts/census.js` (`npm run census`) scans `~/.claude/projects/**/*.jsonl` and prints a table of Claude Code version x entry type x content-block type counts, flagging any combination no registered parser claims. Run it as part of S1 to decide parser boundaries (initial candidates: `legacy` for no/old version and `v2` for the modern shape; split `v2` further only if the census shows distinct shapes), and run it before each release and whenever Claude Code upgrades. The real-data smoke test in S5 fails if the census finds unclaimed combinations in a real project.

### 6.7 Onboarding a new Claude Code version (playbook, goes in README or CONTRIBUTING)
1. Run `npm run census`; note the new version or entry types.
2. Capture a sanitised sample session into `test/fixtures/`.
3. If the shape is unchanged: extend the newest parser's range and bump `NEWEST_TESTED`. If it changed: add `parsers/<id>.js` with a new non-overlapping range, add the fixtures, register it.
4. Run `npm test` (the contract test forces fixtures for every parser) and the real-data smoke test.

### 6.8 Acceptance for this section (all in S1 unless noted)
- Mixed-version file parsed correctly entry by entry.
- Newer-than-tested and older-than-tested versions still export recognised messages and print the note.
- Unknown entry types never appear in output and are reported by type and count.
- Registry range invariants are test-enforced.
- Census runs on a real project's data and its output is attached to the PR description (S5 gates on it).

## 7. Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Format drift (section 6) | Noise leaks, or messages vanish silently | Per-entry version dispatch, version-specific parsers, drop-unknown default, drift report, census, contract tests, onboarding playbook |
| `version` field missing or renamed in a future release | Everything falls to `unversioned` | Unversioned path uses shape sniffing; census flags it; a new parser can key on shape instead of version if ever needed |
| Directory encoding differs for paths with `.`/`_` or symlinks | "No chats found" in some projects | Follow the script exactly (PRD 6.1); S0 spike; if wrong, add an adapter-internal fallback scanning `~/.claude/projects/*` for a matching `cwd` field |
| `@clack/prompts` behaviour or API changes; `hint` not suited to long text | Picker regression | Pin exact version; S3 spike with fallback (`log.message`); `options.js` isolates clack-specific shape; mocked picker tests |
| Terminal left in a bad state on crash | Bad UX | Clack handles raw-mode restore on submit/cancel; add a `process.on('exit')` guard that shows the cursor; macOS manual checklist |
| Listing cost grows with many large sessions | Slow startup | One pass per file, bounded concurrency; later optimisation: cache by (path, mtime, size). Not in MVP |
| Sensitive text lands in `.ai-chat/` in the repo | Accidental commit | After export, detect whether `.ai-chat/` is git-ignored; interactive mode offers to add it (Yes/No); non-interactive mode prints a one-line tip |

## 8. Definition of done (MVP)

- All slices S0 to S6 merged; `npm test` green on macOS.
- PRD section 8 criteria verified and ticked in the final PR.
- Source jsonl files provably untouched.
- Exactly one runtime dependency (`@clack/prompts`), pinned.
- Section 6 acceptance met, census output attached.
- README covers usage, flags, filtering rules, output layout, supported versions and the drift warning.

## 9. Open items carried from the PRD (not blockers)

- Dotted/underscored path encoding spike (S0).
- Final labels for `--include-tools` / `--include-thinking` output (S4).
- Clack `hint` behaviour for long lines (S3 spike).
- Where to file drift reports (issues URL in the warning text; confirm repo URL in S6).
- A session-count mismatch between the desktop app and the local session folder was noticed in the spike and is set aside.
