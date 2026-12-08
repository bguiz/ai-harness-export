# Claude Code Previous Chat Export

Run this tool in a project directory to create a copy of your previous chat(s) with
[Claude Code](https://claude.com/claude-code) for that directory.
This copy, by default, will be stripped of everything except for messages,
i.e. your prompts and the LLM responses.

Other items in the chat, such as tool calls and tool responses are discarded
unless you ask for them with `--include-tools` or `--include-thinking`.

The intent is to enable you to create a handoff between ending one chat and the next,
**without** the need to use a handoff agent skill, compaction, etc;
and to be able to do this completely **offline**, i.e. no need for any LLM inference.

## Quickstart

Run from your project directory (Node.js 20.12 or newer):

```sh
npx ai-harness-export            # pick chats from a list (interactive)
npx ai-harness-export --latest   # export the most recent chat
npx ai-harness-export --all      # export every chat
```

Files go to `.ai-chat/YYYYMMDD-HHMM.txt` in the project directory, named from the chat's first
message in local time.

The tool offers to add `.ai-chat/` to your `.gitignore` if needed (only inside a git repository, and only
when it is not already ignored). Exports can contain sensitive text.

## More docs

- [Usage and flags](docs/usage.md)
- [Output, naming and filtering](docs/output-and-filtering.md)
- [Supported Claude Code versions](docs/supported-versions.md)
- [Contributing: adapters](docs/contributing-adapters.md)
- [Developing this package and testing locally](docs/dev.md)

## Why

For more context, see my [original gist](https://gist.github.com/bguiz/28c5ecbed0fa051d2878e89db41f4aea),
and my [post about it](https://linkedin.com/posts/brendangraetz_heres-a-fast-way-to-export-an-entire-activity-7515642475370201089-NL6D).

## Author

[Brendan Graetz](https://me.bguiz.com/)

## Licence

GPL-3.0
