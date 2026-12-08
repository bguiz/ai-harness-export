# PRD: ai-harness-export

Status: Draft v2 | Owner: Brendan Graetz | Decision log: [Q.md](Q.md)

## 1. Summary
`ai-harness-export` is a CLI that exports prior AI coding chats for the current project into clean, message-only text files. A dev can start a fresh chat and paste in the export as a handoff, with no LLM inference, no handoff skill and no compaction. It automates the manual flow in `original_script.sh`.

## 2. Problem and intent
- Stale threads have expired prompt caches. Resuming one means paying to "revive" a large context.
- Handoff skills and compaction cost tokens and time, and are lossy in unpredictable ways.
- Devs switching between harnesses (V2) have no portable record of a chat.
- The current manual flow needs `jq`, hand-copying a session path and a hand-edited filename.

Intent: a completely offline, deterministic handoff artefact.

## 3. Target user
A developer using Claude Code (V2: Codex, Antigravity) on macOS/Linux (any environment with bash), comfortable with a terminal, who wants to continue prior work in a new chat.

## 4. Goals and non-goals
Goals (MVP)
- Interactively pick one or more prior Claude Code chats for the current dir and export each to a text file.
- Zero-config: runs with `npx ai-harness-export`. No `jq`, no network, no LLM.
- Output parity with `original_script.sh` apart from noise filtering and filename.
- A plugin (adapter) architecture internally so V2 harnesses slot in.

Non-goals (MVP)
- Other harnesses, external plugin loading, native Windows support (works wherever bash works, i.e. macOS/Linux; not validated elsewhere).
- Summarisation or any LLM call.
- Configurable output dir or format (`--out`/`--format`).
- Performance targets and automated handoff-quality validation (stretch only).

## 5. User flow (MVP)
1. Dev `cd`s into a project dir used with Claude Code and runs `ai-harness-export`.
2. Tool looks up Claude Code sessions for `$PWD` (see 6.1). If none have real messages: print an error and exit non-zero.
3. Tool shows a scrolling list of chats, newest first. All chats are listed identically (archived ones included, no special label), most recent at the top.
4. Up/down moves the cursor. The focused chat shows a summary:
   - Start time in local human form, e.g. "Yesterday 10:21pm SGT".
   - Truncated first line of the first user prompt.
   - Truncated first line of the last assistant response.
5. Space toggles a chat on/off. Enter proceeds. (Quit with Esc or Ctrl+C.)
6. If at least one chat is selected, each is exported. With none selected, print a message and exit 0 without writing.
7. Tool prints the absolute path of every written file.

## 6. Functional requirements

### 6.1 Session discovery (Claude Code adapter)
- Project dir = `$PWD` exactly.
- Session dir = `~/.claude/projects/<PWD with every "/" replaced by "-">/`, exactly as `original_script.sh` does (`${PWD//\//-}`). Verified on a real project with many chats. Paths containing `.` or `_` are unverified; the build includes a spike on a dotted path.
- Sessions = `*.jsonl` files in that dir, excluding subagent files in subdirectories.
- Archived chats: their jsonl files remain under `~/.claude/projects/`, so they are discovered like any other chat. The tool does not read the Claude desktop app's archive flag and shows no archived label.
- A session is listed only if it has at least one real user/assistant message after filtering. Order by first-message timestamp, newest first.

### 6.2 Message filtering
Default output keeps user and assistant `text` content only (as the script does), and also drops synthetic noise. Rules derived from the real-data spike (see section 11):
- Entries with `isMeta: true` (system reminders, local-command caveats, image placeholders, peer-session injections).
- User entries whose `origin.kind` is anything other than `human` (observed: `peer`, `task-notification`). Entries without `origin` are kept unless another rule drops them.
- String content beginning with `<command-name>`, `<local-command-stdout>`, `<local-command-caveat>`, `<system-reminder>` or `<task-notification`.
- Entries with `isSidechain: true`. Subagent transcripts live in `<session>/subagents/` and are not read.
- Non-message entry types (`system`, `attachment`, `queue-operation`, `api-request*`, etc.).
- Tool calls and tool results (`tool_use`, `tool_result`); thinking blocks.
- Messages left with no text after filtering.

Flags: `--include-tools` adds tool calls and results. `--include-thinking` adds thinking blocks.

### 6.3 Output
- Path: `<PWD>/.ai-chat/<YYYYMMDD-HHMM>.txt`. Create `.ai-chat/` if missing.
- Timestamp = first message of that chat, in the user's local timezone (not the run time, unlike the script).
- Format: plain text, each message as `[user]` or `[assistant]`, a newline, the text, and a blank line (same as the script).
- Filenames are assigned from the full listed session set, not just the selected subset, so names are stable across reruns. If several sessions share the same minute, the earliest (by first-message time, then session id) gets the bare name and the others get a short session-id suffix. Re-exporting a chat therefore always overwrites its own file.
- After export, detect whether `.ai-chat/` is already git-ignored (`git check-ignore`). If it is, or the dir is not in a git repo, say nothing. Otherwise: in interactive mode offer a Yes/No prompt to append `.ai-chat/` to `.gitignore`; in non-interactive modes (`--all`, `--latest`) print a one-line tip and never modify `.gitignore`.

### 6.4 CLI
| Invocation | Behaviour |
|---|---|
| `ai-harness-export` | Interactive picker |
| `--all` | Export every listed chat, no picker |
| `--latest` | Export the most recent chat, no picker |
| `--include-tools` | See 6.2 |
| `--include-thinking` | See 6.2 |
| `--help`, `--version` | Usual |

Non-TTY without `--all`/`--latest`: print usage hint and exit non-zero.

### 6.5 Plugin architecture (internal)
A harness adapter implements a small contract, with Claude Code as the sole built-in adapter:
- `detect(projectDir)` and `listSessions(projectDir)` returning id, start time, file ref.
- `readMessages(session, options)` returning normalised `{role, text, timestamp}` entries (options: includeTools, includeThinking).

Core owns the picker, summaries, naming and writing, and works only with normalised messages. External plugin loading and contributor docs are V2.

## 7. Non-functional requirements
- Works on macOS and Linux (any env with bash). Tested on macOS only; Linux tests may be skipped. Node.js current LTS; ESM; no runtime native deps; minimal dependencies (TUI library only if needed).
- Stream-parse jsonl so large sessions do not exhaust memory.
- Never modifies source jsonl; writes only under `.ai-chat/`.
- Malformed jsonl lines are skipped, with a warning count.
- Clear errors for: no sessions, unreadable dir, unwritable output dir.

## 8. Success criteria
- Tested against real sessions from the contributor's own projects (generated per contributor, git-ignored; see docs/dev.md): all chats (archived included) are listed in newest-first order, and noise rules leave no `<system-reminder>`/command/task-notification text in output.
- For the same chat, export text matches `original_script.sh` output except for noise filtering and filename (verified by a fixture test).
- `npx ai-harness-export` works cold with no setup on macOS/Linux with a current Node LTS.

## 9. V2 (out of scope now)
- Adapters for Codex and Antigravity; external plugin loading.
- README guide for contributing plugins.
- Cross-harness export for switching harness mid-task.

## 10. Repo housekeeping implied
- `package.json`: fixed in this revision (`"type": "module"`, `bin`, `engines`). Still needs the `cli.js` entry file.
- Add fixture-based tests; update README with usage and the `.ai-chat/` gitignore note.

## 11. Spike findings and open questions

Spike findings (2026-12-08)
- A real project's session folder held 7 top-level `*.jsonl` spanning about two weeks. Subagent transcripts and tool results sit in per-session subdirectories and are ignored.
- Entry types in the jsonl include `user`, `assistant`, `system`, `attachment`, `queue-operation`, `api-request`, `ai-title`, `custom-title`, `relocated`, etc. Only `user`/`assistant` carry messages. Message `content` is a string or an array of blocks (`text`, `thinking`, `tool_use`, `tool_result`).
- Noise seen in `user` entries: `isMeta` (peer sessions, system reminders, caveats), `origin.kind` of `peer` and `task-notification`, and command/stdout wrappers. Real prompts have `origin.kind: human`.

Decisions from review feedback
- Timezone abbreviation: `GMT+8` or `SGT` are both acceptable; use whichever `Intl` gives.
- Platform: macOS/Linux only; macOS-only testing is fine.
- Archived chats are shown like all others, with no label and no desktop-app lookup.
- A session-count mismatch between the desktop app and the local session folder was noticed during the spike and is set aside for now.

Open questions
- Dotted or underscored paths in the directory encoding are unverified.
- Summary truncation width: assume terminal width, single line.
