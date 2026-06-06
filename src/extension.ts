import * as vscode from "vscode";
import { CsharpIndexer } from "./indexer/csharpIndexer";
import { computeCallEdges } from "./indexer/callGraph";
import { computeLayout } from "./indexer/layout";
import { readOpenWorldCode, writeOpenWorldCode } from "./indexer/openWorldCodeWriter";
import { OpenWorldCodeGraph } from "./model/openWorldCode";
import { OpenWorldCodePanel } from "./webview/panel";

function workspaceRoot(): vscode.Uri | undefined {
  return vscode.workspace.workspaceFolders?.[0]?.uri;
}

async function runIndex(
  root: vscode.Uri,
  withCalls: boolean
): Promise<{ graph: OpenWorldCodeGraph; positions: ReturnType<typeof computeLayout> }> {
  return vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: "OpenWorldCode: indexing C# workspace", cancellable: false },
    async (progress) => {
      const indexer = new CsharpIndexer(root);
      const graph = await indexer.index(progress);
      if (withCalls) {
        const callEdges = await computeCallEdges(root, graph, progress);
        graph.edges.push(...callEdges);
      }
      const positions = computeLayout(graph);
      await writeOpenWorldCode(root, graph, positions);
      progress.report({ message: `Indexed ${graph.nodes.length} nodes, ${graph.edges.length} edges` });
      return { graph, positions };
    }
  );
}

export function activate(ctx: vscode.ExtensionContext): void {
  ctx.subscriptions.push(
    vscode.commands.registerCommand("openWorldCode.open", async () => {
      const root = workspaceRoot();
      if (!root) {
        vscode.window.showErrorMessage("OpenWorldCode: open a folder/workspace first.");
        return;
      }
      let data = await readOpenWorldCode(root);
      if (!data) data = await runIndex(root, false);
      OpenWorldCodePanel.createOrShow(ctx, root, data);
    }),

    vscode.commands.registerCommand("openWorldCode.index", async () => {
      const root = workspaceRoot();
      if (!root) {
        vscode.window.showErrorMessage("OpenWorldCode: open a folder/workspace first.");
        return;
      }
      const data = await runIndex(root, false);
      OpenWorldCodePanel.createOrShow(ctx, root, data);
    }),

    vscode.commands.registerCommand("openWorldCode.computeCallEdges", async () => {
      const root = workspaceRoot();
      if (!root) {
        vscode.window.showErrorMessage("OpenWorldCode: open a folder/workspace first.");
        return;
      }
      const data = await runIndex(root, true);
      OpenWorldCodePanel.createOrShow(ctx, root, data);
    })
  );
}

export function deactivate(): void {
  /* no-op */
}
