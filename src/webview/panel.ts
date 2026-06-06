import * as vscode from "vscode";
import { HostToWebview, Positions, OpenWorldCodeGraph, WebviewToHost } from "../model/openWorldCode";

export class OpenWorldCodePanel {
  private static current: OpenWorldCodePanel | undefined;
  private readonly panel: vscode.WebviewPanel;
  private disposables: vscode.Disposable[] = [];
  private pending: HostToWebview | null = null;
  private ready = false;

  static createOrShow(
    ctx: vscode.ExtensionContext,
    root: vscode.Uri,
    data: { graph: OpenWorldCodeGraph; positions: Positions }
  ): OpenWorldCodePanel {
    if (OpenWorldCodePanel.current) {
      OpenWorldCodePanel.current.panel.reveal();
      OpenWorldCodePanel.current.load(data.graph, data.positions);
      return OpenWorldCodePanel.current;
    }
    const panel = vscode.window.createWebviewPanel(
      "openWorldCode.world",
      "OpenWorldCode",
      vscode.ViewColumn.Active,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [vscode.Uri.joinPath(ctx.extensionUri, "dist")],
      }
    );
    OpenWorldCodePanel.current = new OpenWorldCodePanel(panel, ctx, root);
    OpenWorldCodePanel.current.load(data.graph, data.positions);
    return OpenWorldCodePanel.current;
  }

  private constructor(
    panel: vscode.WebviewPanel,
    ctx: vscode.ExtensionContext,
    private readonly root: vscode.Uri
  ) {
    this.panel = panel;
    this.panel.webview.html = this.html(ctx);

    this.panel.webview.onDidReceiveMessage(
      (msg: WebviewToHost) => this.onMessage(msg),
      null,
      this.disposables
    );
    this.panel.onDidDispose(() => this.dispose(), null, this.disposables);
  }

  load(graph: OpenWorldCodeGraph, positions: Positions): void {
    this.rememberLocs(graph);
    const msg: HostToWebview = { type: "load", graph, positions };
    if (this.ready) this.panel.webview.postMessage(msg);
    else this.pending = msg;
  }

  private onMessage(msg: WebviewToHost): void {
    switch (msg.type) {
      case "ready":
        this.ready = true;
        if (this.pending) {
          this.panel.webview.postMessage(this.pending);
          this.pending = null;
        }
        break;
      case "open":
        this.openNode(msg.nodeId);
        break;
    }
  }

  private async openNode(nodeId: string): Promise<void> {
    // The webview sends back the source loc it already has; but to keep the host
    // authoritative we re-read from the loaded message. Here we trust the webview's
    // stored node and expect file/line in the id-less payload, so we resolve via a
    // simple convention: the webview includes source in its own state and only
    // sends nodeId. We look the node up from the last loaded graph.
    const loc = this.lastLocs.get(nodeId);
    if (!loc) return;
    const uri = vscode.Uri.joinPath(this.root, loc.file);
    try {
      const doc = await vscode.workspace.openTextDocument(uri);
      const editor = await vscode.window.showTextDocument(doc, vscode.ViewColumn.Beside);
      const pos = new vscode.Position(Math.max(0, loc.line - 1), 0);
      editor.selection = new vscode.Selection(pos, pos);
      editor.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenter);
    } catch {
      vscode.window.showWarningMessage(`OpenWorldCode: could not open ${loc.file}`);
    }
  }

  private lastLocs = new Map<string, { file: string; line: number }>();

  private rememberLocs(graph: OpenWorldCodeGraph): void {
    this.lastLocs.clear();
    for (const n of graph.nodes) if (n.source) this.lastLocs.set(n.id, n.source);
  }

  private html(ctx: vscode.ExtensionContext): string {
    const scriptUri = this.panel.webview.asWebviewUri(
      vscode.Uri.joinPath(ctx.extensionUri, "dist", "webview.js")
    );
    const nonce = getNonce();
    const csp = [
      `default-src 'none'`,
      `img-src ${this.panel.webview.cspSource} data:`,
      `style-src ${this.panel.webview.cspSource} 'unsafe-inline'`,
      `script-src 'nonce-${nonce}'`,
    ].join("; ");

    return /* html */ `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta http-equiv="Content-Security-Policy" content="${csp}" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<style nonce="${nonce}">
  :root { color-scheme: dark; }
  html, body { margin: 0; height: 100%; overflow: hidden; background: #07080d; }
  #c { width: 100vw; height: 100vh; display: block; }
  #hud {
    position: fixed; top: 14px; left: 16px; pointer-events: none;
    font-family: "Berkeley Mono", "JetBrains Mono", ui-monospace, monospace;
    color: #c9d4e3; text-shadow: 0 1px 2px #000a;
  }
  #hud .title { font-size: 12px; letter-spacing: .28em; color: #6f7d93; text-transform: uppercase; }
  #hud .name { font-size: 20px; font-weight: 600; margin-top: 2px; }
  #hud .meta { font-size: 12px; color: #8b97ab; margin-top: 2px; }
  #legend {
    position: fixed; bottom: 14px; left: 16px;
    font-family: ui-monospace, monospace; font-size: 11px; color: #7f8aa0; line-height: 1.7;
  }
  #legend span { display: inline-block; width: 10px; height: 10px; border-radius: 2px; margin-right: 6px; vertical-align: middle; }
  #hint { position: fixed; bottom: 14px; right: 16px; font-family: ui-monospace, monospace; font-size: 11px; color: #586073; }
  .vignette { position: fixed; inset: 0; pointer-events: none; box-shadow: inset 0 0 240px 40px #000c; }
</style>
</head>
<body>
  <canvas id="c"></canvas>
  <div class="vignette"></div>
  <div id="hud"><div class="title">OpenWorldCode</div><div class="name">—</div><div class="meta">click a structure to open its source</div></div>
  <div id="legend"></div>
  <div id="hint">drag orbit · scroll zoom · click open · F fit-to-view</div>
  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
  }

  private dispose(): void {
    OpenWorldCodePanel.current = undefined;
    for (const d of this.disposables) d.dispose();
    this.panel.dispose();
  }
}

// expose rememberLocs through load (handled inside load)

function getNonce(): string {
  let text = "";
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  for (let i = 0; i < 32; i++) text += chars.charAt(Math.floor(Math.random() * chars.length));
  return text;
}
