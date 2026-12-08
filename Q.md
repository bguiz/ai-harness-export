# Interview log: ai-chat-export PRD

Source: PRD-raw.md, original_script.sh. Answers are filled in as the interview proceeds.

## Round 1: runtime, output, content fidelity

### Q1. Runtime and distribution
package.json implies Node (`main: cli.js`; `"type": "esm"` is invalid, should be `"module"`). The original script needs `jq`.
- A. Node.js, zero `jq` dependency, run via `npx ai-chat-export` (global install optional)
- B. Node.js, shell out to `jq`
- C. Single compiled binary (Bun/Go/Rust)
- **Answer:** **A.** Node.js, no jq, via `npx` (recommended option chosen).

### Q2. Output location and filename
Original writes `./tmp/claude_chat_<timestamp>.txt` in the project dir.
- A. Keep `./tmp/`, name by first-message timestamp (+ short session id to avoid collisions)
- B. Configurable dir (flag), default `./tmp/`
- C. Dedicated dir such as `./.ai-chat-export/`
- **Answer:** **Custom (user-specified):** `${PROJ_DIR}/.ai-chat/${YYYYMMDD-HHMM}.txt`, where PROJ_DIR is the project's root directory. Timestamp = first message of that chat. Overrides all options above.

### Q3. What counts as a "message"
Raw jsonl includes slash-command wrappers, `<system-reminder>`, local-command caveats, sidechain/subagent turns, thinking blocks.
- A. Strict: only user/assistant `text` blocks, as the original script does
- B. A, plus drop synthetic noise (system reminders, command caveats, sidechains)
- C. B, plus flags to opt in to tool calls/thinking
- **Answer:** **C.** Drop synthetic noise (system reminders, command caveats, sidechains) by default; opt-in flags (`--include-tools`, `--include-thinking`) for tool calls/thinking.

### Q4. Output format
Original is plain text with `[user]` / `[assistant]` headers.
- A. Same plain `.txt`
- B. Markdown `.md` (readable and pasteable into any harness)
- C. Flag to choose, default `.md` or `.txt`
- **Answer:** **A.** Plain `.txt` with `[user]` / `[assistant]` headers, same as the script. No format flag.

## Round 2: project resolution, flags, plugins, collisions

### Q5. Project root resolution
PRD says "project's root directory". The script uses `$PWD`.
- A. `$PWD` exactly (matches how Claude Code keys sessions)
- B. Git root if present, else `$PWD`
- C. Walk up from `$PWD` to the nearest dir that has a Claude Code session dir
- **Answer:** **A.** `$PWD` exactly.

### Q6. Non-interactive flags in MVP
- A. None; interactive only
- B. `--all`, `--latest`, `--include-tools`/`--include-thinking`, `--help`/`--version`
- C. B, plus `--out`, `--format`
- **Answer:** **B (flags subset).** Interactive by default, plus `--all`, `--latest`, `--include-tools`, `--include-thinking`, `--help`, `--version`. No `--out`/`--format` (path and format are fixed).

### Q7. Plugin contract in MVP
- A. Internal interface only (list sessions, read messages); Claude Code is the sole built-in plugin
- B. A, plus loading external plugins (npm packages) in MVP
- **Answer:** **A.** Internal adapter interface only; Claude Code is the sole built-in adapter; external plugin loading deferred to V2.

### Q8. Collisions and git hygiene
Two chats can start in the same minute; reruns re-export the same chat.
- A. Overwrite same-name file; on same-minute collision of different chats append session-id suffix; warn about `.gitignore`
- B. Always add short session id to name
- C. Never overwrite; add numeric suffix
- **Answer:** **A.** Same chat re-export overwrites; different chats colliding in the same minute get a short session-id suffix; print a note to gitignore `.ai-chat/`. (Superseded in Round 6.)

## Round 3: display, listing rules, success criteria

### Q9. Timezone for filename timestamp
- A. User's local timezone (matches the displayed time)
- B. UTC (stable across machines)
- **Answer:** **A.** User's local timezone.

### Q10. Which chats appear in the list
- A. Only sessions with at least one real user/assistant message after filtering; newest first; paged list
- B. Every jsonl file
- **Answer:** **A.** Only sessions with at least one real message after filtering; newest first; scrolling list.

### Q11. Success criteria
Options (multi-select): (1) output parity with the script, (2) under ~1s on large chats, (3) works via npx with zero config, (4) handoff actually works (manual validation).
- **Answer:** **Chosen:** output parity with the script (aside from noise filtering and filename); works via `npx` with zero config. Not chosen: <1s perf target, manual handoff validation (still treated as non-goals/stretch).

## Round 4: user feedback on open questions (free text)
- Folder encoding / jsonl format: follow `original_script.sh`; a spike is allowed. Done, see PRD section 11.
- Noise rules: use a real project with many chats as the test source. Both current and archived chats are shown; archived are labeled (superseded in Round 5). Real-data tests are generated per contributor and git-ignored (see docs/dev.md).
- Date format: `GMT+8` or `SGT`, whichever is more expedient.
- Windows: not needed; macOS/Linux with bash is fine; macOS-only tests OK.
- `package.json`: fix it. Done.

## Round 5: archived chats
- Archived flag is stored by the desktop app, not in the jsonl. Decision: display all chats the same, newest first; no archived label, no desktop-app lookup. Supersedes the Round 4 labeling decision.
- A real-project session-count mismatch noted during the spike: skipped.

## Notes on option mapping
- Q2: the picker offered `./tmp/` (first-msg timestamp), configurable dir flag, dedicated `./.ai-chat-export/`; user wrote a custom path instead.
- Q3: picker options were "Drop noise + opt-in flags" (chosen, = C), "Strict like the script" (= A), "Drop noise, no flags" (= B).
- Q4: picker options were Markdown, plain `.txt` (chosen, = A), flag with default `.txt`.
- Q8 clarification: to make "overwrite same chat, suffix on conflict" implementable without metadata, filenames are assigned from the full listed session set (earliest session in a minute keeps the bare name, others get a session-id suffix), so names are stable across reruns and subsets.

## Readiness
~85% confident after 3 rounds. Remaining assumptions are listed under "Assumptions & open questions" in PRD.md.

## Round 6: real-data tests, picker layout, gitignore prompt
- Real-data tests are specific to the author's machine: not shipped. `test/real/` is git-ignored; docs/dev.md gives AI-harness prompts to generate them from a contributor's own repos. No personal repo names or paths anywhere in the repo.
- Picker: only the first user line sits next to the chat row. The last assistant line should appear under the `up/down to navigate` footer if @clack/prompts supports it; otherwise it is dropped ("nevermind").
- Gitignore: after export, auto-detect whether `.ai-chat/` is already ignored (git); skip if so or if not a git repo. Otherwise, in interactive mode offer Yes/No to add it to `.gitignore`; in non-interactive modes print the one-line tip only, never modify. Supersedes "do not edit .gitignore" in PRD 6.3.

## Round 7: package rename
- The npm package, `bin` command and all docs now use `ai-harness-export` (the old unscoped `ai-chat-export` is taken on npm). `ai-harness-export` was free on the registry when checked.
- The GitHub repo was renamed to `bguiz/ai-harness-export`; URLs updated. Unchanged on purpose: the `.ai-chat/` output folder, and the `AI_CHAT_EXPORT_HOME` test env var. Earlier rounds above keep the old name as historical record.
