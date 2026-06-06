import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { HostToWebview, Positions, OpenWorldCodeGraph, OpenWorldCodeNode } from "../src/model/openWorldCode";

declare function acquireVsCodeApi(): {
  postMessage(msg: unknown): void;
  getState(): unknown;
  setState(s: unknown): void;
};
const vscodeApi = acquireVsCodeApi();

const PALETTE: Record<string, number> = {
  aspnetcore: 0x4aa3ff,
  azurefunctions: 0xff9f43,
  classlibrary: 0x36d6c3,
  console: 0x9aa3b2,
  test: 0x6b7280,
  resource: 0xe05d6f,
  unknown: 0x8a93a6,
};

const canvas = document.getElementById("c") as HTMLCanvasElement;
const hudName = document.querySelector("#hud .name") as HTMLElement;
const hudMeta = document.querySelector("#hud .meta") as HTMLElement;
const legendEl = document.getElementById("legend") as HTMLElement;

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x07080d);
scene.fog = new THREE.Fog(0x07080d, 400, 1400);

const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 50000);
camera.position.set(260, 280, 360);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxPolarAngle = Math.PI * 0.49;

scene.add(new THREE.AmbientLight(0x6f7d93, 0.7));
const key = new THREE.DirectionalLight(0xffffff, 1.1);
key.position.set(200, 400, 150);
scene.add(key);
const grid = new THREE.GridHelper(3000, 120, 0x1a2030, 0x12161f);
(grid.material as THREE.Material).opacity = 0.5;
(grid.material as THREE.Material).transparent = true;
scene.add(grid);

let world = new THREE.Group();
scene.add(world);
const methodGroup = new THREE.Group();
world.add(methodGroup);

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const pickables: THREE.Object3D[] = [];
let hovered: THREE.Object3D | null = null;

function colorFor(node: OpenWorldCodeNode): number {
  if (node.kind === "resource") return PALETTE.resource;
  if (node.kind === "service" || node.kind === "project")
    return PALETTE[node.projectType ?? "unknown"] ?? PALETTE.unknown;
  // types inherit a desaturated parent hue handled at build time
  return PALETTE.unknown;
}

function buildWorld(graph: OpenWorldCodeGraph, positions: Positions): void {
  scene.remove(world);
  world = new THREE.Group();
  scene.add(world);
  methodGroup.clear();
  world.add(methodGroup);
  pickables.length = 0;

  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const projectColor = new Map<string, number>();

  // platforms for projects/services/resources
  for (const n of graph.nodes) {
    const p = positions[n.id];
    if (!p) continue;

    if (n.kind === "service" || n.kind === "project") {
      const c = colorFor(n);
      projectColor.set(n.id, c);
      const disk = new THREE.Mesh(
        new THREE.CylinderGeometry(58, 62, 4, 48),
        new THREE.MeshStandardMaterial({ color: new THREE.Color(c).multiplyScalar(0.35), emissive: c, emissiveIntensity: 0.45, roughness: 0.7 })
      );
      disk.position.set(p.x, 0, p.z);
      disk.userData = { nodeId: n.id, node: n };
      world.add(disk);
      pickables.push(disk);

      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(60, 0.6, 8, 64),
        new THREE.MeshBasicMaterial({ color: c })
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.set(p.x, 2.2, p.z);
      world.add(ring);
    } else if (n.kind === "resource") {
      const c = PALETTE.resource;
      const m = new THREE.Mesh(
        new THREE.OctahedronGeometry(14),
        new THREE.MeshStandardMaterial({ color: 0x14181f, emissive: c, emissiveIntensity: 0.5, roughness: 0.4 })
      );
      m.position.set(p.x, 16, p.z);
      m.userData = { nodeId: n.id, node: n };
      world.add(m);
      pickables.push(m);
    }
  }

  // type buildings
  for (const n of graph.nodes) {
    if (n.kind !== "type") continue;
    const p = positions[n.id];
    if (!p) continue;
    const parentColor = projectColor.get(n.parent ?? "") ?? PALETTE.unknown;
    const members = Math.max(1, n.metrics?.members ?? 1);
    const h = Math.min(60, 8 + members * 3);
    const isInterface = n.typeKind === "interface";
    const geo = isInterface
      ? new THREE.CylinderGeometry(4.5, 4.5, h, 6)
      : new THREE.BoxGeometry(9, h, 9);
    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(parentColor).multiplyScalar(0.5),
      emissive: parentColor,
      emissiveIntensity: 0.12,
      roughness: 0.6,
      metalness: 0.1,
    });
    const b = new THREE.Mesh(geo, mat);
    b.position.set(p.x, h / 2, p.z);
    b.userData = { nodeId: n.id, node: n, baseEmissive: 0.12 };
    world.add(b);
    pickables.push(b);
  }

  // methods (shown only when zoomed in)
  for (const n of graph.nodes) {
    if (n.kind !== "method") continue;
    const p = positions[n.id];
    if (!p) continue;
    const m = new THREE.Mesh(
      new THREE.SphereGeometry(1.6, 12, 12),
      new THREE.MeshStandardMaterial({ color: 0xcdd6e4, emissive: 0x33405a, emissiveIntensity: 0.4 })
    );
    m.position.set(p.x, p.y, p.z);
    m.userData = { nodeId: n.id, node: n };
    methodGroup.add(m);
    pickables.push(m);
  }

  // edges
  const pos = (id: string) => positions[id];
  const addLine = (a: THREE.Vector3, b: THREE.Vector3, color: number, opacity: number) => {
    const g = new THREE.BufferGeometry().setFromPoints([a, b]);
    const line = new THREE.Line(g, new THREE.LineBasicMaterial({ color, transparent: true, opacity }));
    world.add(line);
  };
  for (const e of graph.edges) {
    const a = pos(e.from);
    const b = pos(e.to);
    if (!a || !b) continue;
    if (e.kind === "project_ref") {
      addLine(new THREE.Vector3(a.x, 3, a.z), new THREE.Vector3(b.x, 3, b.z), 0x44506a, 0.5);
    } else if (e.kind === "call") {
      addLine(new THREE.Vector3(a.x, a.y, a.z), new THREE.Vector3(b.x, b.y, b.z), 0xd8b35a, 0.35);
    } else {
      addLine(new THREE.Vector3(a.x, 4, a.z), new THREE.Vector3(b.x, 4, b.z), 0x6f7d93, 0.3);
    }
  }

  frameWorld();
  buildLegend(byId);
}

function frameWorld(): void {
  const box = new THREE.Box3().setFromObject(world);
  if (box.isEmpty()) return;
  const sphere = box.getBoundingSphere(new THREE.Sphere());
  const radius = Math.max(sphere.radius, 50);
  const fovRad = (camera.fov * Math.PI) / 180;
  // distance such that the bounding sphere fills the vertical FOV, with a 1.1x margin
  const dist = (radius / Math.sin(fovRad / 2)) * 1.1;
  const dir = new THREE.Vector3(1, 0.7, 1).normalize();
  camera.position.copy(sphere.center).addScaledVector(dir, dist);
  controls.target.copy(sphere.center);
  // scale fog and clip planes to world size so nothing falls into the void
  const fogNear = dist * 0.6;
  const fogFar = dist * 3.0;
  scene.fog = new THREE.Fog(0x07080d, fogNear, fogFar);
  camera.far = Math.max(5000, fogFar * 3);
  camera.near = Math.max(0.1, dist / 2000);
  camera.updateProjectionMatrix();
  controls.update();
}

function buildLegend(byId: Map<string, OpenWorldCodeNode>): void {
  const kinds = new Set<string>();
  byId.forEach((n) => {
    if (n.kind === "service" || n.kind === "project") kinds.add(n.projectType ?? "unknown");
    if (n.kind === "resource") kinds.add("resource");
  });
  const rows = [...kinds].map((k) => {
    const hex = "#" + (PALETTE[k] ?? PALETTE.unknown).toString(16).padStart(6, "0");
    return `<div><span style="background:${hex}"></span>${k}</div>`;
  });
  legendEl.innerHTML = rows.join("");
}

function onPointerMove(ev: PointerEvent): void {
  pointer.x = (ev.clientX / window.innerWidth) * 2 - 1;
  pointer.y = -(ev.clientY / window.innerHeight) * 2 + 1;
}

function onClick(): void {
  if (hovered) {
    const id = (hovered.userData as any).nodeId as string;
    if (id) vscodeApi.postMessage({ type: "open", nodeId: id });
  }
}

function updateHover(): void {
  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObjects(pickables, false);
  const top = hits.length ? hits[0].object : null;
  if (top === hovered) return;
  hovered = top;
  if (top) {
    const node = (top.userData as any).node as OpenWorldCodeNode;
    hudName.textContent = node.fqn ?? node.name;
    const bits: string[] = [node.kind];
    if (node.projectType) bits.push(node.projectType);
    if (node.typeKind) bits.push(node.typeKind);
    if (node.metrics?.members) bits.push(`${node.metrics.members} members`);
    hudMeta.textContent = bits.join(" · ");
    document.body.style.cursor = "pointer";
  } else {
    hudName.textContent = "—";
    hudMeta.textContent = "click a structure to open its source";
    document.body.style.cursor = "default";
  }
}

function resize(): void {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}

function animate(): void {
  requestAnimationFrame(animate);
  controls.update();
  // LOD: reveal methods only when the camera is close to its target
  const dist = camera.position.distanceTo(controls.target);
  methodGroup.visible = dist < 160;
  updateHover();
  renderer.render(scene, camera);
}

window.addEventListener("resize", resize);
window.addEventListener("pointermove", onPointerMove);
window.addEventListener("click", onClick);
window.addEventListener("keydown", (ev) => {
  if (ev.key === "f" || ev.key === "F" || ev.key === "Home") frameWorld();
});

window.addEventListener("message", (ev: MessageEvent<HostToWebview>) => {
  const msg = ev.data;
  if (msg.type === "load" || msg.type === "patch") {
    buildWorld(msg.graph, msg.positions);
  }
});

resize();
animate();
vscodeApi.postMessage({ type: "ready" });
