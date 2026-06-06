import * as vscode from "vscode";
import { OpenWorldCodeEdge, OpenWorldCodeGraph, OpenWorldCodeNode } from "../model/openWorldCode";

// Builds method->method call edges using the C# server's call hierarchy.
// Kept separate from indexing because it issues many LSP requests.
export async function computeCallEdges(
  root: vscode.Uri,
  graph: OpenWorldCodeGraph,
  progress?: vscode.Progress<{ message?: string }>,
  cap = 400
): Promise<OpenWorldCodeEdge[]> {
  const methodNodes = graph.nodes.filter((n) => n.kind === "method" && n.source);
  const byFqn = new Map<string, OpenWorldCodeNode>();
  for (const m of methodNodes) if (m.fqn) byFqn.set(m.fqn, m);

  const edges: OpenWorldCodeEdge[] = [];
  const seen = new Set<string>();
  let count = 0;

  for (const m of methodNodes) {
    if (count >= cap) break;
    if (!m.source) continue;
    const uri = vscode.Uri.joinPath(root, m.source.file);
    const pos = new vscode.Position(Math.max(0, m.source.line - 1), 0);

    let items: vscode.CallHierarchyItem[] | undefined;
    try {
      items = await vscode.commands.executeCommand<vscode.CallHierarchyItem[]>(
        "vscode.prepareCallHierarchy",
        uri,
        pos
      );
    } catch {
      continue;
    }
    if (!items || items.length === 0) continue;

    let outgoing: vscode.CallHierarchyOutgoingCall[] | undefined;
    try {
      outgoing = await vscode.commands.executeCommand<
        vscode.CallHierarchyOutgoingCall[]
      >("vscode.provideOutgoingCalls", items[0]);
    } catch {
      continue;
    }
    if (!outgoing) continue;

    for (const call of outgoing) {
      const targetName = call.to.name;
      // Best-effort: match by simple name suffix to a known method node.
      const target = methodNodes.find((n) => n.name === targetName);
      if (!target || target.id === m.id) continue;
      const key = `${m.id}->${target.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push({ from: m.id, to: target.id, kind: "call", origin: "static" });
    }
    count++;
    if (count % 20 === 0)
      progress?.report({ message: `Tracing calls (${count}/${Math.min(cap, methodNodes.length)})...` });
  }

  return edges;
}
