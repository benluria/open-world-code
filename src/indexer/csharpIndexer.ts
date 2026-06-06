import * as vscode from "vscode";
import { CsprojInfo, parseCsproj } from "./csprojParser";
import { OpenWorldCodeEdge, OpenWorldCodeGraph, OpenWorldCodeNode } from "../model/openWorldCode";

const TYPE_KINDS = new Set([
  vscode.SymbolKind.Class,
  vscode.SymbolKind.Interface,
  vscode.SymbolKind.Struct,
  vscode.SymbolKind.Enum,
]);
const METHOD_KINDS = new Set([
  vscode.SymbolKind.Method,
  vscode.SymbolKind.Constructor,
]);
const MEMBER_KINDS = new Set([
  ...METHOD_KINDS,
  vscode.SymbolKind.Property,
  vscode.SymbolKind.Field,
]);

function rel(root: vscode.Uri, uri: vscode.Uri): string {
  return vscode.workspace.asRelativePath(uri, false).replace(/\\/g, "/");
}

function typeKindName(k: vscode.SymbolKind): string {
  switch (k) {
    case vscode.SymbolKind.Interface:
      return "interface";
    case vscode.SymbolKind.Struct:
      return "struct";
    case vscode.SymbolKind.Enum:
      return "enum";
    default:
      return "class";
  }
}

export class CsharpIndexer {
  constructor(private readonly root: vscode.Uri) {}

  async index(progress?: vscode.Progress<{ message?: string }>): Promise<OpenWorldCodeGraph> {
    const nodes: OpenWorldCodeNode[] = [];
    const edges: OpenWorldCodeEdge[] = [];

    progress?.report({ message: "Finding C# projects..." });
    const csprojUris = await vscode.workspace.findFiles(
      "**/*.csproj",
      "**/{bin,obj,node_modules}/**"
    );

    const projects: CsprojInfo[] = [];
    for (const uri of csprojUris) {
      const bytes = await vscode.workspace.fs.readFile(uri);
      const xml = Buffer.from(bytes).toString("utf8");
      const path = uri.path;
      const dir = path.substring(0, path.lastIndexOf("/"));
      projects.push(parseCsproj(path, dir, xml));
    }

    // project nodes
    const projectByPath = new Map(projects.map((p) => [p.path, p]));
    for (const p of projects) {
      const isService = p.projectType === "aspnetcore" || p.projectType === "azurefunctions";
      nodes.push({
        id: `project:${p.name}`,
        kind: isService ? "service" : "project",
        name: p.name,
        parent: null,
        projectType: p.projectType,
        source: { file: rel(this.root, vscode.Uri.file(p.path)), line: 1 },
      });
    }

    // project_ref edges (from -> to means: to is referenced by from)
    for (const p of projects) {
      for (const refPath of p.projectRefs) {
        const target = projectByPath.get(refPath);
        if (!target) continue;
        edges.push({
          from: `project:${target.name}`,
          to: `project:${p.name}`,
          kind: "project_ref",
          origin: "static",
          attrs: { direction: "referenced-by" },
        });
      }
    }

    // Map each .cs file to its owning project (longest matching dir prefix)
    progress?.report({ message: "Scanning source files..." });
    const csUris = await vscode.workspace.findFiles(
      "**/*.cs",
      "**/{bin,obj,node_modules}/**"
    );

    const sortedProjects = [...projects].sort((a, b) => b.dir.length - a.dir.length);
    const ownerOf = (filePath: string): CsprojInfo | undefined =>
      sortedProjects.find((p) => filePath.startsWith(p.dir + "/"));

    let processed = 0;
    for (const uri of csUris) {
      if (/[\\/](?:bin|obj)[\\/]/.test(uri.path)) continue;
      const owner = ownerOf(uri.path);
      if (!owner) continue;

      if (++processed % 25 === 0)
        progress?.report({ message: `Indexing symbols (${processed}/${csUris.length})...` });

      let symbols: vscode.DocumentSymbol[] | undefined;
      try {
        symbols = await vscode.commands.executeCommand<vscode.DocumentSymbol[]>(
          "vscode.executeDocumentSymbolProvider",
          uri
        );
      } catch {
        symbols = undefined;
      }
      if (!symbols || symbols.length === 0) continue;

      const fileRel = rel(this.root, uri);
      this.walkSymbols(symbols, "", owner, fileRel, nodes, "");
    }

    return { nodes, edges };
  }

  private walkSymbols(
    symbols: vscode.DocumentSymbol[],
    namespacePrefix: string,
    owner: CsprojInfo,
    fileRel: string,
    nodes: OpenWorldCodeNode[],
    parentTypeId: string
  ): void {
    for (const sym of symbols) {
      if (sym.kind === vscode.SymbolKind.Namespace) {
        const ns = namespacePrefix ? `${namespacePrefix}.${sym.name}` : sym.name;
        this.walkSymbols(sym.children ?? [], ns, owner, fileRel, nodes, parentTypeId);
        continue;
      }

      if (TYPE_KINDS.has(sym.kind)) {
        const fqn = namespacePrefix ? `${namespacePrefix}.${sym.name}` : sym.name;
        const typeId = `type:${owner.name}//${fqn}`;
        const members = (sym.children ?? []).filter((c) => MEMBER_KINDS.has(c.kind)).length;
        nodes.push({
          id: typeId,
          kind: "type",
          name: sym.name,
          fqn,
          parent: parentTypeId || `project:${owner.name}`,
          typeKind: typeKindName(sym.kind),
          source: { file: fileRel, line: sym.selectionRange.start.line + 1 },
          metrics: { members },
        });
        // members + nested types
        this.walkSymbols(sym.children ?? [], fqn, owner, fileRel, nodes, typeId);
        continue;
      }

      if (METHOD_KINDS.has(sym.kind) && parentTypeId) {
        const line = sym.selectionRange.start.line + 1;
        nodes.push({
          id: `method:${parentTypeId.slice("type:".length)}.${sym.name}#${line}`,
          kind: "method",
          name: sym.name,
          fqn: `${parentTypeId.slice("type:".length)}.${sym.name}`,
          parent: parentTypeId,
          source: { file: fileRel, line },
          metrics: {},
        });
      }
    }
  }
}
