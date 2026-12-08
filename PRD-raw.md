# Product Requirements Document

## Features, MVP

- CLI tool for developers using Claude Code
  - Use a plugin-based architecture to pre-empty multiple harness support in V2
- See original_script.sh for the "manual" version of what this tool accomplishes
- Expected user flow
  - In terminal dev `cd`-s into a project dir where they have previously used claude code
  - User runs `ai-chat-export` (this tool)
  - Tool detects if there's at least 1 previous chat from this dir
    - If no, error message, and exit
  - Tool displays a list of previous chats by date
  - User uses up/down arrows to move between them
  - As each chat is currently navigated too, tool displays a summary, which contains:
    - Date converted to user local, human understandable time in their timezone, e.g. "Yesterday 10:21pm SGT"
    - Truncated first line of first user prompt
    - Truncated first line of last LLM response
  - User presses space key to toggle that chat on or off
  - User presses enter key to proceed
  - If user has selected at least 1 chat, those chats is processed as per what original_script.sh does
    - Except that instead of using `date +"%Y%m%d-%H%M"` which uses the timestamp at which the script was run, it instead uses the timestamp of the first message in that chat
  - Note that if the user has selected multiple chats, multiple chats are processed
  - List of files (absolute paths) are displayed at the end

## Features, V2

- CLI tool for developers using all popular AI coding harnesses: Claude Code, Codex, Antigravity
- Plugin based system that enables the support of the others
- Update the README to provide the instructions for contributing your own plugins

## Intent

- Enable devs to create a handoff between ending one chat and the next:
  - without the need to use a handoff agent skill, compaction, etc;
  - to do this completely offline, i.e. no need for any LLM inference.
- This enables devs to:
  - switch from a stale thread to a new one without "reviving"
    an old stale thread whose cache context has already expired
  - switch between one coding harness and another
