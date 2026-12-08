# Contributing: adapters and development

## Adapter contract (stub)

Each harness is an adapter in `src/adapters/<name>/`, registered in `src/adapters/index.js`.
An adapter implements:

- `detect(projectDir): Promise<boolean>`: whether this harness has chats for the directory.
- `listSessions(projectDir): Promise<SessionInfo[]>`: sessions with at least one kept message, newest first.
  `SessionInfo` has `id`, `startedAt`, `firstUserLine`, `lastAssistantLine`, `file` and `versions`.
- `readMessages(session, options, report): AsyncIterable<Message>`: one `Message`
  (`role`, `text`, `timestamp`, `kind`) per text block, plus tool and thinking blocks when requested.

The core (listing UI, naming and writing) only sees these normalised messages. The full contributor guide
is planned for a later release. For adding a new Claude Code version, see
[supported versions](supported-versions.md).

## Development

See [dev.md](dev.md) for setup and how to test locally.
