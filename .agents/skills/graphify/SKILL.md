---
name: graphify
description: Foundational WASIT ERP knowledge-graph skill. Always consult graphify-out/ (MCP tools, CLI query/explain/path/section, and wiki/index.md) before reading raw files, and automatically update graphify-out/ whenever code changes or gaps are detected.
---

# Graphify — WASIT ERP Foundational Knowledge Graph Skill

This skill makes `graphify-out/` the **single source of truth** for codebase navigation, architectural analysis, impact assessment, and dependency tracing in **WASIT (وسيط التعاون)**.

## Mandatory Analysis Protocol (Graph-First)

1. **Always Query the Graph First (Never Blindly Scan Raw Files):**
   - When answering any question about the project, architecture, routes, components, hooks, or relationships:
     - **Via MCP (preferred when loaded):** `query_graph`, `get_node`, `shortest_path`, `get_neighbors`, `get_section`, `affected`, `god_nodes`, `graph_stats`.
     - **Via CLI (always available):**
       ```powershell
       graphify query "<question>" --graph graphify-out/graph.json
       graphify explain "<symbol_or_file>" --graph graphify-out/graph.json
       graphify path "<A>" "<B>" --graph graphify-out/graph.json
       graphify section "<heading>" --graph graphify-out/graph.json
       ```
     - **Via Wiki:** Navigate `graphify-out/wiki/index.md` for community-level summaries instead of opening large files.
     - **Broad Overview:** Read `graphify-out/GRAPH_REPORT.md` only when a full architectural summary is needed.

2. **Detect & Auto-Heal Missing/Stale Graph Data:**
   - If a file, symbol, or recent edit is missing from `graphify-out/graph.json` or `git rev-parse HEAD` differs from the commit recorded in `GRAPH_REPORT.md`:
     - Immediately refresh the graph and wiki (AST-only, zero LLM/API cost):
       ```powershell
       graphify update .
       graphify export wiki --graph graphify-out/graph.json
       ```
   - After modifying any code files in this project, always run `graphify update .` (git hooks `post-commit` / `post-merge` / `post-checkout` / `post-rewrite` also keep it synced automatically).

3. **Targeted File Reading Only After Graph Lookup:**
   - Use the exact file path and line number (`src=... loc=L...`) returned by `graphify` to read only the relevant slice of a file.

## Project Artifacts
- Knowledge Graph: `graphify-out/graph.json`
- Architectural Report: `graphify-out/GRAPH_REPORT.md`
- Agent Wiki Entry Point: `graphify-out/wiki/index.md`
- Interactive Visual Map: `graphify-out/graph.html`

