# Claude Code Previous Chat Export

Run this tool in the current directory to create a copy of your previous chat(s).
This copy, by default, will be stripped of everything except for messages,
i.e. your prompts and the LLM responses.

Other items in the chat, such as tool calls and tool responses are discarded.

The intent is to enable you to create a handoff between ending one chat and the next,
**without** the need to use a handoff agent skill, compaction, etc;
and to be able to do this completely **offline**, i.e. no need for any LLM inference.

## Why

For more context, see my [original gist](https://gist.github.com/bguiz/28c5ecbed0fa051d2878e89db41f4aea),
and my [post about it](https://linkedin.com/posts/brendangraetz_heres-a-fast-way-to-export-an-entire-activity-7515642475370201089-NL6D).

## Author

[Brendan Graetz](https://me.bguiz.com/)

## Licence

GPL-3.0
