# Usage

Run it from the project directory you used with Claude Code. No install step is needed:

```sh
cd /path/to/your/project
npx ai-harness-export --latest
```

## Requirements

- Node.js 20.12 or newer
- macOS or Linux (any environment with bash). Tested on macOS only.

## Flags

| Flag | Effect |
|---|---|
| `--latest` | Export the most recent chat for this directory, no picker |
| `--all` | Export every chat for this directory, no picker |
| `--include-tools` | Also include tool calls (`[<role>:tool]`) and tool results |
| `--include-thinking` | Also include assistant thinking blocks (`[<role>:thinking]`) |
| `-h`, `--help` | Show the help and exit |
| `-v`, `--version` | Print the version and exit |

With neither `--all` nor `--latest`, an interactive picker opens in a terminal. Each row shows a
chat's start time and its first message. Arrow keys move, space toggles a chat, and enter exports the
ticked chats. Ctrl+c cancels without writing anything. The picker shows no other text per chat: the
last reply is not shown, because the picker's footer is fixed.
Without a terminal and without `--all` or `--latest`, the tool prints a usage hint and exits 2.
`--all` and `--latest` cannot be combined.

On success the absolute path of every written file is printed on stdout, one per line,
so the output can be piped. Notes and tips go to stderr.

Exit codes: `0` success (or nothing selected), `1` runtime error (for example, no chats found
for the directory), `2` usage error.

Pasting an export into a new chat is then a matter of opening the file and copying its contents.

Set `AI_CHAT_EXPORT_HOME` to point the tool at a different home directory (the tests use this).

See also: [output, naming and filtering](output-and-filtering.md).
