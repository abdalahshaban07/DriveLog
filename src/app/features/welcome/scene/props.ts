import {
  BufferGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  CylinderGeometry,
  Curve,
  ExtrudeGeometry,
  Group,
  Line,
  LineBasicMaterial,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Shape,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  TextureLoader,
  TubeGeometry,
  Vector3,
  type Material,
  type Texture,
} from 'three';
import type { SceneCopy } from './copy';
import { board, write, type Pen } from './draw';

const INK = '#1c1a17';
const CREAM = '#fff9f0';
const AMBER = '#e8a317';

const matte = (color: string, roughness = 0.55, metalness = 0) =>
  new MeshStandardMaterial({ color, roughness, metalness });
const gloss = (color: string) =>
  new MeshPhysicalMaterial({ color, roughness: 0.4, clearcoat: 1, clearcoatRoughness: 0.08 });

/** A block with rounded corners, centred, its face towards +z. */
function slab(width: number, height: number, depth: number, radius: number, bevel = 0.02) {
  const w = width / 2 - bevel;
  const h = height / 2 - bevel;
  const r = Math.max(0.001, radius - bevel);
  const shape = new Shape();
  shape.moveTo(-w + r, -h);
  shape.lineTo(w - r, -h);
  shape.absarc(w - r, -h + r, r, -Math.PI / 2, 0, false);
  shape.lineTo(w, h - r);
  shape.absarc(w - r, h - r, r, 0, Math.PI / 2, false);
  shape.lineTo(-w + r, h);
  shape.absarc(-w + r, h - r, r, Math.PI / 2, Math.PI, false);
  shape.lineTo(-w, -h + r);
  shape.absarc(-w + r, -h + r, r, Math.PI, Math.PI * 1.5, false);
  const geometry = new ExtrudeGeometry(shape, {
    depth: depth - bevel * 2,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 4,
    curveSegments: 10,
  });
  geometry.translate(0, 0, -depth / 2 + bevel);
  return geometry;
}

function picture(canvas: HTMLCanvasElement): CanvasTexture {
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** A flat picture that keeps its own colours whatever the light. */
function screen(width: number, height: number, map: Texture): Mesh {
  const mesh = new Mesh(
    new PlaneGeometry(width, height),
    new MeshBasicMaterial({ map, transparent: true, toneMapped: false }),
  );
  return mesh;
}

function add(group: Group, geometry: Mesh['geometry'], material: Material, x = 0, y = 0, z = 0) {
  const mesh = new Mesh(geometry, material);
  mesh.position.set(x, y, z);
  group.add(mesh);
  return mesh;
}

/** The printer the receipt hangs from. */
export function buildPrinter(width: number): { group: Group; led: { emissiveIntensity: number } } {
  const group = new Group();
  add(group, slab(width + 0.7, 1.0, 1.1, 0.22, 0.05), gloss('#24201c'), 0, 0.42, 0);
  add(group, slab(width + 0.14, 0.07, 0.24, 0.03, 0.01), matte('#050505', 0.9), 0, -0.07, 0.02);
  const led = new MeshStandardMaterial({ color: AMBER, emissive: AMBER, emissiveIntensity: 1 });
  add(group, new SphereGeometry(0.055, 20, 12), led, width / 2 + 0.05, 0.42, 0.55);
  return { group, led };
}

export type Pump = { readonly group: Group; count(share: number): void };

/** The pump stands on the paper beside the car, on its right (1) or its left (-1). */
export function buildPump(copy: SceneCopy, nozzleAt: Vector3, side: number): Pump {
  const group = new Group();
  const cabinet = new Group();
  cabinet.rotation.y = side * 0.95;
  group.add(cabinet);
  const cream = gloss('#f6ecdc');
  const ink = gloss('#171512');
  const amber = gloss(AMBER);
  add(cabinet, slab(0.92, 0.12, 0.62, 0.05), ink, 0, 0.06, 0);
  add(cabinet, slab(0.78, 1.72, 0.48, 0.14, 0.035), cream, 0, 0.97, 0);
  add(cabinet, slab(0.79, 0.16, 0.49, 0.03), amber, 0, 0.42, 0);
  add(cabinet, slab(0.68, 0.62, 0.03, 0.06, 0.01), ink, 0, 1.4, 0.24);
  add(cabinet, slab(0.86, 0.14, 0.56, 0.06), ink, 0, 1.87, 0);

  const face = board(512, 440);
  const map = picture(face.canvas);
  const display = screen(0.64, 0.55, map);
  display.position.set(0, 1.4, 0.262);
  cabinet.add(display);

  let shown = '';
  const count = (share: number) => {
    const { liters, price, number, labels } = copy.pump;
    const now = liters * share;
    const rows = [
      [labels[0], number(now * price, 2)],
      [labels[1], number(now, 2)],
    ] as const;
    const key = rows.join();
    if (key === shown) return;
    shown = key;
    const { pen, canvas } = face;
    pen.fillStyle = '#171512';
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.direction = copy.rtl ? 'rtl' : 'ltr';
    rows.forEach(([label, value], i) => {
      const y = i * 218;
      pen.textAlign = copy.rtl ? 'right' : 'left';
      pen.fillStyle = 'rgb(255 249 240 / 70%)';
      pen.font = `600 46px ${copy.font}`;
      write(pen, label, copy.rtl ? 488 : 24, y + 54, 440);
      pen.textAlign = copy.rtl ? 'left' : 'right';
      pen.fillStyle = i ? CREAM : '#ffbd3d';
      pen.font = `700 134px ${copy.font}`;
      write(pen, value, copy.rtl ? 24 : 488, y + 188, 464);
    });
    map.needsUpdate = true;
  };

  // The hose hangs from the arm to the car, and the nozzle sits in the filler.
  const from = new Vector3(side * 0.02, 1.62, 0.5);
  nozzleAt.x *= side;
  const nozzle = new Group();
  nozzle.position.copy(nozzleAt);
  nozzle.scale.x = side;
  add(nozzle, new CylinderGeometry(0.022, 0.026, 0.2, 16).rotateZ(Math.PI / 2), matte('#c9c3b8', 0.3, 0.9), 0.06, 0, 0);
  add(nozzle, slab(0.3, 0.1, 0.08, 0.045, 0.012), amber, 0.26, 0.012, 0).rotation.z = 0.12;
  add(nozzle, slab(0.055, 0.2, 0.05, 0.025, 0.01), ink, 0.3, -0.1, 0).rotation.z = -0.35;
  group.add(nozzle);
  const end = nozzleAt.clone().add(new Vector3(side * 0.4, 0.04, 0));
  const hose = new CatmullRomCurve3([
    from,
    from.clone().add(new Vector3(side * 0.06, 0.02, 0.22)),
    new Vector3(side * -0.1, 0.72, 0.98),
    new Vector3(side * -0.42, 0.34, 1.12),
    end.clone().add(new Vector3(side * 0.24, -0.2, 0.02)),
    end,
  ]);
  add(group, new TubeGeometry(hose, 72, 0.034, 12), matte('#14120f', 0.5));
  add(group, new SphereGeometry(0.06, 20, 14), ink, from.x, from.y, from.z - 0.02);
  return { group, count };
}

class Coil extends Curve<Vector3> {
  constructor(
    private readonly radius: number,
    private readonly height: number,
    private readonly turns: number,
  ) {
    super();
  }

  override getPoint(t: number, target = new Vector3()): Vector3 {
    const a = t * this.turns * Math.PI * 2;
    return target.set(Math.cos(a) * this.radius, t * this.height, Math.sin(a) * this.radius);
  }
}

/** What the body hides: engine, battery, filter, exhaust, springs. */
export function buildChassis(): Group {
  const group = new Group();
  const steel = matte('#b9b2a6', 0.36, 0.85);
  const iron = matte('#3a3631', 0.55, 0.6);
  const dark = matte('#1b1917', 0.6, 0.3);
  const amber = gloss(AMBER);
  const cream = matte('#efe4d2', 0.5);
  const lying = (r: number, length: number, r2 = r) =>
    new CylinderGeometry(r, r2, length, 28).rotateZ(Math.PI / 2);
  const along = (r: number, length: number) =>
    new CylinderGeometry(r, r, length, 28).rotateX(Math.PI / 2);

  // Floor pan and rails.
  const pan = slab(1.16, 2.5, 0.05, 0.12);
  pan.rotateX(-Math.PI / 2);
  add(group, pan, dark, 0, 0.3, -0.05);
  for (const side of [-1, 1]) add(group, slab(0.09, 0.11, 3.5, 0.03), iron, side * 0.5, 0.34, 0.05);
  for (const z of [1.27, -1.2]) {
    add(group, lying(0.035, 1.42), steel, 0, 0.355, z);
    add(group, slab(1.0, 0.09, 0.2, 0.03), iron, 0, 0.36, z);
  }

  // Engine: block, head, belt side, intake.
  const engine = new Group();
  engine.position.set(0.02, 0.5, 1.28);
  add(engine, slab(0.66, 0.36, 0.44, 0.04), steel, 0, 0.04, 0);
  add(engine, slab(0.62, 0.12, 0.34, 0.04), dark, 0, 0.27, 0);
  add(engine, slab(0.5, 0.035, 0.12, 0.015, 0.008), amber, 0, 0.345, 0);
  for (let i = 0; i < 4; i++) {
    const pipe = new CatmullRomCurve3([
      new Vector3(-0.23 + i * 0.15, 0.2, 0.2),
      new Vector3(-0.23 + i * 0.15, 0.24, 0.36),
      new Vector3(-0.17 + i * 0.11, 0.02, 0.4),
    ]);
    add(engine, new TubeGeometry(pipe, 16, 0.032, 10), steel);
  }
  for (const [y, z, r] of [
    [0.1, -0.08, 0.11],
    [-0.06, 0.1, 0.08],
    [0.16, 0.14, 0.055],
  ] as const) {
    add(engine, lying(r, 0.05), iron, 0.37, y, z);
    add(engine, lying(r * 0.45, 0.06), steel, 0.375, y, z);
  }
  group.add(engine);
  add(group, slab(1.0, 0.42, 0.06, 0.03), iron, 0, 0.56, 1.72);
  add(group, slab(0.92, 0.34, 0.07, 0.02), matte('#6d665b', 0.6, 0.5), 0, 0.56, 1.725);

  // Oil filter and battery, the two that get a label besides the brakes.
  const filter = new Group();
  filter.position.set(0.47, 0.42, 0.98);
  add(filter, new CylinderGeometry(0.09, 0.09, 0.2, 32), amber);
  add(filter, new CylinderGeometry(0.075, 0.09, 0.03, 32), dark, 0, -0.11, 0);
  group.add(filter);
  const battery = new Group();
  battery.position.set(-0.52, 0.66, 1.05);
  add(battery, slab(0.34, 0.24, 0.24, 0.03), dark);
  add(battery, slab(0.35, 0.05, 0.25, 0.02), cream, 0, 0.13, 0);
  for (const x of [-0.1, 0.1]) add(battery, new CylinderGeometry(0.022, 0.022, 0.05, 16), steel, x, 0.18, 0);
  group.add(battery);

  // Gearbox, exhaust and tank.
  add(group, slab(0.34, 0.26, 0.4, 0.08), iron, -0.36, 0.48, 1.18);
  const exhaust = new CatmullRomCurve3([
    new Vector3(0, 0.36, 1.0),
    new Vector3(0.18, 0.37, 0.5),
    new Vector3(0.2, 0.37, -0.7),
    new Vector3(0.34, 0.36, -1.5),
  ]);
  add(group, new TubeGeometry(exhaust, 40, 0.036, 12), steel);
  add(group, along(0.09, 0.4), steel, 0.19, 0.38, 0.1);
  add(group, lying(0.12, 0.56), steel, 0.24, 0.42, -1.62);
  add(group, slab(0.7, 0.22, 0.46, 0.08), iron, -0.1, 0.46, -0.72);

  const spring = new TubeGeometry(new Coil(0.07, 0.34, 6), 120, 0.013, 8);
  for (const z of [1.27, -1.2]) {
    for (const side of [-1, 1]) {
      add(group, spring, amber, side * 0.56, 0.42, z);
      add(group, new CylinderGeometry(0.026, 0.026, 0.42, 16), steel, side * 0.56, 0.6, z);
      add(group, new CylinderGeometry(0.095, 0.095, 0.03, 24), dark, side * 0.56, 0.78, z);
    }
  }
  return group;
}

function ring(pen: Pen, x: number, y: number, r: number, left: number, thick: number) {
  pen.lineWidth = thick;
  pen.lineCap = 'round';
  pen.strokeStyle = 'rgb(255 249 240 / 22%)';
  pen.beginPath();
  pen.arc(x, y, r, 0, Math.PI * 2);
  pen.stroke();
  pen.strokeStyle = AMBER;
  pen.beginPath();
  pen.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * left);
  pen.stroke();
}

/** A thin line from a label down to its part. */
export function buildLead(from: Vector3, to: Vector3): Line {
  return new Line(
    new BufferGeometry().setFromPoints([from, to]),
    new LineBasicMaterial({ color: INK, transparent: true, opacity: 0.55, depthTest: false }),
  );
}

/** A label that always faces the camera: the part's name beside how much is left of it. */
export function buildTag(copy: SceneCopy, name: string, left: number): Sprite {
  const { canvas, pen } = board(640, 160);
  pen.font = `700 60px ${copy.font}`;
  const wide = Math.min(620, pen.measureText(name).width + 200);
  const x0 = (640 - wide) / 2;
  pen.fillStyle = INK;
  pen.beginPath();
  pen.roundRect(x0, 14, wide, 132, 66);
  pen.fill();
  ring(pen, copy.rtl ? x0 + wide - 72 : x0 + 72, 80, 36, left, 14);
  pen.fillStyle = CREAM;
  pen.direction = copy.rtl ? 'rtl' : 'ltr';
  pen.textAlign = copy.rtl ? 'right' : 'left';
  pen.textBaseline = 'middle';
  write(pen, name, copy.rtl ? x0 + wide - 134 : x0 + 134, 84, wide - 180);
  const sprite = new Sprite(
    new SpriteMaterial({ map: picture(canvas), depthTest: false, toneMapped: false }),
  );
  sprite.scale.set(1.72, 0.43, 1);
  sprite.renderOrder = 5;
  return sprite;
}

/** A document with its name, the days left, and a bar that empties. */
export function buildCard(copy: SceneCopy, paper: SceneCopy['papers'][number], soon: boolean): Group {
  const width = 1.74;
  const height = 1.08;
  const group = new Group();
  add(group, slab(width, height, 0.05, 0.1, 0.014), gloss(soon ? AMBER : '#201d1a'));
  const { canvas, pen } = board(870, 540);
  const main = soon ? '#1a1814' : CREAM;
  const start = copy.rtl ? 810 : 60;
  pen.direction = copy.rtl ? 'rtl' : 'ltr';
  pen.textAlign = copy.rtl ? 'right' : 'left';
  pen.fillStyle = main;
  pen.font = `700 104px ${copy.font}`;
  write(pen, paper.name, start, 168, 600);
  pen.font = `600 66px ${copy.font}`;
  pen.globalAlpha = 0.86;
  write(pen, paper.note, start, 290, 740);
  pen.globalAlpha = 0.24;
  pen.beginPath();
  pen.roundRect(60, 400, 750, 34, 17);
  pen.fill();
  pen.globalAlpha = 1;
  pen.fillStyle = soon ? '#1a1814' : AMBER;
  const long = 750 * paper.left;
  pen.beginPath();
  pen.roundRect(copy.rtl ? 810 - long : 60, 400, long, 34, 17);
  pen.fill();
  const front = screen(width, height, picture(canvas));
  front.position.z = 0.027;
  group.add(front);
  return group;
}

/** The phone in the last scene, with the real app on it. */
export function buildPhone(copy: SceneCopy, onLoad: () => void): Group {
  const width = 2.0;
  const height = 4.16;
  const group = new Group();
  add(group, slab(width + 0.14, height + 0.14, 0.2, 0.32, 0.03), gloss('#171512'));
  const map = new TextureLoader().load(copy.shot, onLoad);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 8;
  const glass = new Mesh(slab(width, height, 0.02, 0.26, 0.004), new MeshBasicMaterial({ map, toneMapped: false }));
  // Extruded shapes carry their own size as texture coordinates; turn those into 0..1.
  const uv = glass.geometry.getAttribute('uv');
  const at = glass.geometry.getAttribute('position');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, at.getX(i) / width + 0.5, at.getY(i) / height + 0.5);
  glass.position.z = 0.098;
  group.add(glass);
  return group;
}
