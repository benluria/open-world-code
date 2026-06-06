// The .openworldcode graph contract. Language-agnostic: the C# indexer produces
// this, the webview renderer consumes it. Any future language adapter emits the same.

export type NodeKind =
  | "solution"
  | "service"
  | "project"
  | "type"
  | "method"
  | "resource";

export type EdgeKind =
  | "project_ref"
  | "package_ref"
  | "call"
  | "reference"
  | "inherits"
  | "implements"
  | "http"
  | "queue"
  | "resource";

export type EdgeOrigin = "static" | "aspire" | "runtime";

export interface SourceLoc {
  file: string; // workspace-relative POSIX path
  line: number; // 1-based
}

export interface OpenWorldCodeNode {
  id: string;
  kind: NodeKind;
  name: string;
  fqn?: string;
  parent: string | null;
  projectType?: string; // aspnetcore | azurefunctions | classlibrary | ...
  typeKind?: string; // class | interface | struct | enum | record
  source?: SourceLoc;
  metrics?: { members?: number; loc?: number };
}

export interface OpenWorldCodeEdge {
  from: string;
  to: string;
  kind: EdgeKind;
  origin: EdgeOrigin;
  cargo?: string[];
  weight?: number;
  attrs?: Record<string, unknown>;
}

export interface OpenWorldCodeGraph {
  nodes: OpenWorldCodeNode[];
  edges: OpenWorldCodeEdge[];
}

export interface Vec3 {
  level: number;
  x: number;
  y: number;
  z: number;
}

export type Positions = Record<string, Vec3>;

// Messages between extension host and webview
export type HostToWebview =
  | { type: "load"; graph: OpenWorldCodeGraph; positions: Positions }
  | { type: "patch"; graph: OpenWorldCodeGraph; positions: Positions };

export type WebviewToHost =
  | { type: "ready" }
  | { type: "open"; nodeId: string }
  | { type: "hover"; nodeId: string | null };
