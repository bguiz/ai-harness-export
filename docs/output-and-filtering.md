# Output, naming and filtering

## Output location and naming

Files are written to `<project>/.ai-chat/`, one per chat, named from the chat's first message in
**your local time**:

```
.ai-chat/20261112-1421.txt
```

- Format: each message is a `[user]` or `[assistant]` label, a newline, the text, then a blank line.
- If several chats start in the same minute, the earliest one (by start time, then session id)
  keeps the bare name and the others get the first 8 characters of their session id, for example
  `20261112-1421-3027dcc4.txt`.
- Names depend on all the chats for the directory, not only the ones you export. Re-exporting a
  chat therefore always overwrites its own file, and a rerun never creates duplicates.
- Each file is written to a temporary name and renamed into place once complete, so a failed
  export never leaves a half-written file under its final name.

### Keep exports out of git

Exports can contain sensitive text, so `.ai-chat/` should be git-ignored. After an export the tool
checks, with `git check-ignore`, whether the folder is already ignored. It does nothing when:

- the project is not inside a git repository (or git is not installed), or
- `.ai-chat/` is already ignored.

Otherwise:

- **Interactive picker:** it asks `Add .ai-chat/ to .gitignore?`. The default is **Yes** (press Enter).
  Yes appends the line `.ai-chat/` to `.gitignore` (creating the file if needed) and prints
  `Added .ai-chat/ to .gitignore`. No, or cancelling with ctrl+c, changes nothing.
  The tool never reorders or rewrites other lines, and never adds the entry twice (`.ai-chat` and
  `/.ai-chat/` count as already present).
- **`--all` or `--latest`:** it never asks and never changes `.gitignore`. It prints a one-line tip
  instead, so you can add the line yourself.

## What is filtered

By default only your prompts and the assistant's text responses are kept. These are dropped:

- Synthetic entries (system reminders, local command caveats, image placeholders, peer-session
  injections): entries with `isMeta` set.
- User entries whose `origin.kind` is not `human` (for example `peer` and `task-notification`).
- Content that starts with an injected wrapper: `<command-name>`, `<local-command-stdout>`,
  `<local-command-caveat>`, `<system-reminder>` or `<task-notification`.
- Subagent transcripts (`isSidechain`), which live in a session's `subagents/` folder and are not read.
- Non-message entries such as metadata, queue operations, attachments and API request logs.
- Tool calls, tool results and thinking blocks, unless their flag is given.
- Messages with no text left after filtering. A chat with no real messages is not listed.

## What the include flags add

With `--include-tools`, each tool call is written as `[assistant:tool]`, with the tool name and its
JSON input on one line. Each tool result is written as `[user:tool]`, with its text.
With `--include-thinking`, each thinking block is written as `[assistant:thinking]`.
They use the same layout (label, text, blank line) and appear in the order they occurred in the chat.
Listing, sorting and file names do not change when these flags are given.
