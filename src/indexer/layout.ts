import { Positions, OpenWorldCodeGraph, OpenWorldCodeNode } from "../model/openWorldCode";

// Deterministic string hash -> 32-bit int
function hash(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

// Seeded PRNG (mulberry32)
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Layout levels:
 *  L0 projects/services on a ring around the origin
 *  L1 types clustered on/around their project
 *  L2 methods scattered near their type
 * Positions are a pure function of node ids, so a fresh clone renders identically.
 */
export function computeLayout(graph: OpenWorldCodeGraph): Positions {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const positions: Positions = {};

  const projects = graph.nodes.filter(
    (n) => n.kind === "project" || n.kind === "service" || n.kind === "resource"
  );
  const PROJECT_RING = Math.max(140, projects.length * 60);

  projects.forEach((p, i) => {
    const angle = (i / Math.max(1, projects.length)) * Math.PI * 2;
    positions[p.id] = {
      level: 0,
      x: Math.cos(angle) * PROJECT_RING,
      y: 0,
      z: Math.sin(angle) * PROJECT_RING,
    };
  });

  const center = (id: string | null): { x: number; z: number } => {
    if (id && positions[id]) return { x: positions[id].x, z: positions[id].z };
    return { x: 0, z: 0 };
  };

  const types = graph.nodes.filter((n) => n.kind === "type");
  for (const t of types) {
    const r = rng(hash(t.id));
    const base = center(t.parent);
    const radius = 18 + r() * 42;
    const a = r() * Math.PI * 2;
    positions[t.id] = {
      level: 1,
      x: base.x + Math.cos(a) * radius,
      y: 0,
      z: base.z + Math.sin(a) * radius,
    };
  }

  const methods = graph.nodes.filter((n) => n.kind === "method");
  for (const m of methods) {
    const r = rng(hash(m.id));
    const parent = m.parent ? positions[m.parent] : undefined;
    const base = parent ?? { x: center(parentProject(byId, m)).x, z: center(parentProject(byId, m)).z, y: 0 };
    const radius = 4 + r() * 8;
    const a = r() * Math.PI * 2;
    positions[m.id] = {
      level: 2,
      x: base.x + Math.cos(a) * radius,
      y: 6 + r() * 4,
      z: base.z + Math.sin(a) * radius,
    };
  }

  return positions;
}

function parentProject(byId: Map<string, OpenWorldCodeNode>, node: OpenWorldCodeNode): string | null {
  let cur: OpenWorldCodeNode | undefined = node;
  while (cur && cur.parent) {
    const p = byId.get(cur.parent);
    if (!p) break;
    if (p.kind === "project" || p.kind === "service") return p.id;
    cur = p;
  }
  return node.parent;
}
