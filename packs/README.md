# Packs

Hired packaged for the places people already talk to an assistant. Each pack teaches the
assistant how to work in Hired and sends the person back to their own instance for the
tools; none of them holds anyone's data or a connection token.

## Claude: a plugin with the three skills

The repository root is a Claude Code plugin marketplace (`.claude-plugin/`), and the plugin
it lists is the `skills/` directory the app already serves. One copy of each skill, so the
plugin can never drift from what Settings → Connections hands out.

```
/plugin marketplace add shifulaboratories/Hired
/plugin install hired@hired
```

In the Claude apps, skills are uploaded one at a time as zips from Settings → Connections in
your instance, which is unchanged.

## ChatGPT: a custom GPT

[`chatgpt/gpt.md`](chatgpt/gpt.md) has everything the GPT builder asks for: name,
description, instructions, conversation starters, and the files to add as knowledge. The
GPT gives advice in Hired's rules; the tools come from connecting your instance to ChatGPT
as an MCP server (Settings → Connections → ChatGPT in the app), because a GPT's actions
need a REST schema and Hired speaks MCP.

Publishing either one to a public directory is the owner's call and is done by hand. The
materials for the Claude and ChatGPT directories are kept outside the repository.
