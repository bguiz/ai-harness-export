# Supported Claude Code versions

Claude Code's session format is undocumented and can change between releases. This tool reads the
`version` recorded on each entry, and dispatches each entry to the parser for its version. Versions it has
been tested against: **2.1.289 to 2.1.334** (newest tested: `2.1.334`).

If a chat was written by a newer Claude Code release, the tool still exports what it recognises, but
prints a note on stderr:

```
Note: chat(s) written by Claude Code <versions>, newer than tested (2.1.334); output may be incomplete. Please report at https://github.com/bguiz/ai-harness-export/issues.
```

Other notes say when a chat was written by a version older than the tested range, when some
entries had unrecognised types (listed with counts), or when lines in a session file could not be
read. Unknown entry types are never written to the export. Warnings do not change the exit code.

## Adding support for a new Claude Code version

This is the playbook for maintainers (it needs no change for patch releases with the same format):

1. Run `npm run census`. It scans `~/.claude/projects/**/*.jsonl` and prints a table of version x entry
   type x content-block type, flagging any combination no parser claims. The census only reads.
2. Copy a sanitised sample session into `test/fixtures/` (the fixtures are generated in
   `test/fixtures/scenarios.js`; add the new version there).
3. If the shape is unchanged, extend the newest parser's range in `src/adapters/claude-code/parsers/v2.js`
   and bump `NEWEST_TESTED` in `src/adapters/claude-code/registry.js`. If the shape changed, add a
   `parsers/<id>.js` with a new non-overlapping range, add it to `PARSERS` in `registry.js`, and add its
   fixtures.
4. Run `npm test`. The contract tests fail until every registered parser has fixtures, and the guard test
   fails if `NEWEST_TESTED` is older than a fixture version.
