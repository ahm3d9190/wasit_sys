---
trigger: always_on
description: Consult the graphify knowledge graph at graphify-out/ for codebase and architecture questions.
---

## graphify

This project has a graphify knowledge graph at graphify-out/.

Rules:
- For codebase or architecture questions, when `graphify-out/graph.json` exists, ALWAYS consult the `graphify` skill (`.agents/skills/graphify/SKILL.md`) first: run `graphify query "<question>"` (CLI) or `query_graph` (MCP). Use `graphify path "<A>" "<B>"` / `shortest_path` for relationships and `graphify explain "<concept>"` / `get_node` for focused concepts. When the answer is under a Markdown heading, `graphify section "<heading>"` / `get_section` returns that section's text, so the .md need not be opened.
- If `graphify-out/wiki/index.md` exists, navigate it instead of reading raw files.
- Read `graphify-out/GRAPH_REPORT.md` only for broad architecture review or when query/path/explain do not surface enough context.
- If any symbol/file is missing from the graph or the graph is stale, run `graphify update .` and `graphify export wiki --graph graphify-out/graph.json` immediately to heal the skill data.
- After modifying code files in this session, run `graphify update .` to keep the graph current (AST-only, no API cost).
