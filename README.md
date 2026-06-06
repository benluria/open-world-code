# OpenWorldCode Explorer (POC)

Explore a multi-project C# workspace as a navigable 3D world, inside VS Code.

This is the proof of concept: the **tool** is a pure web/TS extension; C# is just
the first **language adapter**, and it reads the codebase entirely through the C#
extension's language server — **no .NET code of our own** yet.

## Prerequisites

- VS Code 1.85+
- Node.js 18+
- The **C# Dev Kit** (or C# / OmniSharp) extension installed and active, so the
  document-symbol and call-hierarchy providers exist for `.cs` files.

## Run it

```bash
npm install
npm run build
```

Then in VS Code:

1. Open **this** folder (the extension) in VS Code.
2. Press **F5** — a second "Extension Development Host" window launches.
3. In that window, open the C# workspace you want to explore.
4. Wait for the C# extension to finish loading (Roslyn/OmniSharp ready).
5. Run **OpenWorldCode: Open** from the Command Palette (Ctrl/Cmd+Shift+P).

The first run indexes the workspace, writes `.openworldcode/` to the workspace
root, and opens the world. Drag to orbit, scroll to zoom, click a structure to
open its source. Zoom in close to reveal method-level detail.

## Commands

- **OpenWorldCode: Open** — open the world (indexes if `.openworldcode/` is missing).
- **OpenWorldCode: Re-index Workspace** — rebuild `.openworldcode/` (structure + project refs).
- **OpenWorldCode: Compute Call Edges (slow)** — add method→method call roads via the
  call-hierarchy provider. Capped to keep it responsive; this is the expensive
  pass, so it's a separate command.

## What it does (POC scope)

- Finds every `.csproj`, classifies it (aspnetcore / azurefunctions / classlib /
  console / test), and draws **project-reference roads** between projects.
- Indexes types and methods per file via the language server's document symbols.
- Lays the world out **deterministically** (positions are a pure function of node
  ids) and writes the committable `.openworldcode/` artifact.
- Renders projects as platforms, types as buildings (height ∝ member count),
  methods as motes revealed on zoom, and click-to-open into the real file.

## Deliberately NOT in the POC (next steps)

- The .NET sidecar (full Roslyn + MSBuild) — needed for DI resolution, the Aspire
  AppHost topology, and whole-solution accuracy.
- OpenTelemetry runtime roads.
- `overrides.json` application (pins/renames/themes) and world diffing.
- AI / Claude session integration.

## Architecture

```
extension host (Node, TS)
  indexer/         LSP-driven C# adapter  ──►  .openworldcode/*.json  (the contract)
  webview/panel    hosts the renderer, resolves clicks to files
webview (browser, TS + three.js)
  main.ts          consumes .openworldcode graph + positions, renders the world
```

The renderer only ever sees the `.openworldcode` contract, so swapping in a
different language adapter (or later a Unity client) changes nothing downstream.
