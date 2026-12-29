import {
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  LatheGeometry,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Path,
  Shape,
  Vector2,
} from 'three';
import { join, outline, overlap, soften, solid, type Points } from './solid';

/** Metres. The car points towards +z and stands on y = 0. */
export const WHEEL = { radius: 0.355, front: 1.27, rear: -1.2, side: 0.765, width: 0.215 };
const ARCH = 0.415;

const LOWER: Points = [
  [1.8, 0.2],
  [1.99, 0.24],
  [1.99, 0.5],
  [1.97, 0.76],
  [1.8, 0.86],
  [1.3, 0.92],
  [0.9, 0.98],
  [0, 1.0],
  [-1.2, 1.01],
  [-1.78, 1.01],
  [-1.92, 0.98],
  [-1.92, 0.6],
  [-1.9, 0.22],
  [-1.7, 0.2],
];
const CABIN: Points = [
  [1.16, 0.8],
  [0.88, 1.06],
  [0.5, 1.34],
  [0.24, 1.46],
  [-0.3, 1.5],
  [-0.95, 1.47],
  [-1.5, 1.4],
  [-1.68, 1.33],
  [-1.74, 1.18],
  [-1.92, 0.8],
];
const PLAN: Points = [
  [0.62, 2.03],
  [0.84, 1.96],
  [0.87, 1.4],
  [0.87, 0.6],
  [0.87, -1.0],
  [0.86, -1.6],
  [0.82, -1.93],
  [0.6, -1.97],
  [-0.6, -1.97],
  [-0.82, -1.93],
  [-0.86, -1.6],
  [-0.87, -1.0],
  [-0.87, 0.6],
  [-0.87, 1.4],
  [-0.84, 1.96],
  [-0.62, 2.03],
];
const SECTION: Points = [
  [0.7, 0.14],
  [0.84, 0.2],
  [0.86, 0.5],
  [0.885, 0.74],
  [0.84, 0.92],
  [0.76, 1.04],
  [-0.76, 1.04],
  [-0.84, 0.92],
  [-0.885, 0.74],
  [-0.86, 0.5],
  [-0.84, 0.2],
  [-0.7, 0.14],
];
const CABIN_SECTION: Points = [
  [0.8, 0.7],
  [0.79, 0.96],
  [0.68, 1.3],
  [0.62, 1.47],
  [0.4, 1.5],
  [-0.4, 1.5],
  [-0.62, 1.47],
  [-0.68, 1.3],
  [-0.79, 0.96],
  [-0.8, 0.7],
];
/** The side glass, cut into panes by the pillars in the shader. */
const GLASS: Points = [
  [0.86, 0.985],
  [0.5, 1.26],
  [0.22, 1.375],
  [-0.3, 1.4],
  [-0.92, 1.375],
  [-1.42, 1.31],
  [-1.52, 1.22],
  [-1.46, 1.03],
  [-0.9, 0.988],
];
/** The dark band across the nose that holds the lamps, and its twin at the back. */
const FACE = { y: 0.665, width: 0.7, height: 0.105, lamp: 0.545, rear: 0.78 };

function bodyField() {
  const lower = outline(LOWER);
  const cabin = outline(CABIN);
  const plan = outline(PLAN);
  const section = outline(SECTION);
  const cabinSection = outline(CABIN_SECTION);
  return (x: number, y: number, z: number): number => {
    const side = Math.abs(x);
    let d = overlap(overlap(lower(z, y), plan(x, z), 0.1), section(x, y), 0.05);
    const top = overlap(overlap(cabin(z, y), cabinSection(x, y), 0.08), plan(x, z) + 0.04, 0.06);
    d = join(d, top, 0.05);
    for (const axle of [WHEEL.front, WHEEL.rear]) {
      const round = Math.hypot(y - WHEEL.radius, z - axle);
      if (round > 0.75) continue;
      const flare = overlap(overlap(round - ARCH - 0.08, side - 0.91, 0.085), 0.4 - side, 0.02);
      d = join(d, overlap(flare, 0.3 - y, 0.05), 0.1);
      d = overlap(d, -overlap(round - ARCH, 0.5 - side, 0.04), 0.05);
    }
    // The air intake under the nose.
    const intake = Math.max(side - 0.46, Math.abs(y - 0.39) - 0.045, 1.9 - z) - 0.02;
    return overlap(d, -intake, 0.03);
  };
}

const vec2 = ([x, y]: readonly [number, number]) => `vec2(${x.toFixed(3)},${y.toFixed(3)})`;

/** The side windows, one line of code for each edge: old phone drivers get lists and loops wrong. */
const PANE = soften(GLASS, 1)
  .map((a, i, all) => {
    const b = all.at(i - 1)!;
    const slope = (b[0] - a[0]) / (b[1] - a[1] || 1e-6);
    return `d = min(d, seg(p, ${vec2(a)}, ${vec2(b)}));
  side *= 1. - 2. * abs(step(p.y, ${a[1].toFixed(3)}) - step(p.y, ${b[1].toFixed(3)})) * step(p.x, ${a[0].toFixed(3)} + (p.y - ${a[1].toFixed(3)}) * (${slope.toFixed(4)}));`;
  })
  .join('\n  ');

const SHAPES = /* glsl */ `
varying vec3 vPart;
varying vec3 vFace;
uniform float uLamps;
float seg(vec2 p, vec2 a, vec2 b) {
  vec2 e = b - a, w = p - a;
  return length(w - e * clamp(dot(w, e) / max(dot(e, e), 1e-8), 0., 1.));
}
float glassSide(vec2 p) {
  float d = 1e3, side = 1.;
  ${PANE}
  return d * side - .012;
}
float box(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r;
}
float mask(float d) { float w = max(fwidth(d), 1e-4); return 1. - smoothstep(-w, w, d); }
/* How much of the pixel a line of half-width t covers. */
float gap(float d, float t) {
  float w = max(fwidth(d), 1e-4) * 1.4;
  return clamp(min(d + w * .5, t) - max(d - w * .5, -t), 0., w) / w;
}
`;

/** Paint, glass, lamps and panel gaps, told apart by place so they stay sharp up close. */
const SURFACE = /* glsl */ `
vec3 p = vPart, n = normalize(vFace);
float ax = abs(p.x);
float onSide = step(.55, abs(n.x));
float glass = 0., trim = 0., seam = 0., band = 0., glow = 0., tail = 0.;
vec2 s = p.zy;
if (p.y > .93) {
  float g = glassSide(s);
  g = max(g, .026 - abs(s.x + .26 + (s.y - 1.) * .1));
  g = max(g, .016 - abs(s.x + 1.08 + (s.y - 1.) * .3));
  glass = max(glass, mask(g) * onSide);
  float lean = (p.y - .96) / .46;
  float front = box(vec2(p.x, p.y - 1.175), vec2(mix(.71, .57, lean), .195), .07);
  glass = max(glass, mask(front) * step(.3, n.z) * step(.25, p.z));
  float back = box(vec2(p.x, p.y - 1.2), vec2(mix(.64, .55, lean), .12), .06);
  glass = max(glass, mask(back) * step(.3, -n.z) * step(p.z, -1.3));
}
trim = max(trim, mask(p.y - .265));
float hub = min(length(s - vec2(${WHEEL.front}, ${WHEEL.radius})), length(s - vec2(${WHEEL.rear}, ${WHEEL.radius})));
trim = max(trim, mask(hub - ${ARCH} - mix(.06, .014, smoothstep(.84, .88, ax))));
trim = max(trim, mask(box(vec2(p.x, p.y - .39), vec2(.53, .075), .06)) * step(1.6, p.z));
trim = max(trim, mask(box(vec2(p.x, p.y - .37), vec2(.6, .07), .06)) * step(.4, -n.z) * step(p.z, -1.6));
if (p.y > .3 && p.y < 1.) {
  float line = min(seg(s, vec2(.76, .42), vec2(.82, .97)), seg(s, vec2(-.25, .33), vec2(-.245, .99)));
  line = min(line, min(seg(s, vec2(-.76, .52), vec2(-.98, .76)), seg(s, vec2(-.98, .76), vec2(-1.03, .99))));
  line = min(line, min(seg(s, vec2(.76, .42), vec2(.69, .33)), seg(s, vec2(.69, .33), vec2(-.66, .33))));
  line = min(line, seg(s, vec2(-.66, .33), vec2(-.76, .52)));
  seam = max(seam, gap(line, .0035) * onSide);
  seam = max(seam, gap(box(s - vec2(-1.36, .87), vec2(.07, .055), .025), .003) * onSide);
  float grip = min(box(s - vec2(-.1, .9), vec2(.075, .013), .012), box(s - vec2(-.86, .905), vec2(.075, .013), .012));
  trim = max(trim, mask(grip) * onSide);
}
vec2 up = vec2(ax, p.z);
float hood = min(seg(up, vec2(.74, 1.02), vec2(.68, 1.74)), seg(up, vec2(.68, 1.74), vec2(0., 1.83)));
seam = max(seam, gap(hood, .0035) * step(.5, n.y) * step(.5, p.z));
vec2 end = vec2(ax, p.y);
float hatch = min(seg(end, vec2(.66, .52), vec2(.7, .98)), seg(end, vec2(0., .52), vec2(.66, .52)));
seam = max(seam, gap(hatch, .0035) * step(.5, -n.z));
if (p.z > 1.55) {
  band = mask(box(vec2(p.x, p.y - ${FACE.y}), vec2(${FACE.width}, ${FACE.height}), ${FACE.height}));
  float r = length(vec2(ax - ${FACE.lamp}, p.y - ${FACE.y}));
  glow = mask(abs(r - .066) - .0095) + mask(r - .03) * .8;
  glow += mask(abs(p.y - ${FACE.y}) - .003) * step(ax, ${FACE.lamp - 0.1}) * .35;
} else if (p.z < -1.5) {
  band = mask(box(vec2(p.x, p.y - ${FACE.rear}), vec2(${FACE.width}, ${FACE.height - 0.015}), ${FACE.height - 0.015}));
  float r = length(vec2(ax - ${FACE.lamp}, p.y - ${FACE.rear}));
  tail = mask(abs(r - .055) - .012) + mask(abs(p.y - ${FACE.rear}) - .006) * step(ax, ${FACE.lamp - 0.09});
}
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.012, .011, .01), max(max(glass, band), seam * .9));
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.018, .017, .016), trim);
`;

const PAINT = {
  color: '#e8a317',
  roughness: 0.36,
  metalness: 0.22,
  clearcoat: 1,
  clearcoatRoughness: 0.04,
};

function bodyMaterial(lamps: { value: number }): MeshPhysicalMaterial {
  const material = new MeshPhysicalMaterial(PAINT);
  material.onBeforeCompile = (shader) => {
    shader.uniforms['uLamps'] = lamps;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPart;\nvarying vec3 vFace;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvPart = position;\nvFace = normal;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + SHAPES)
      .replace('#include <color_fragment>', SURFACE)
      .replace(
        '#include <roughnessmap_fragment>',
        'float roughnessFactor = mix(mix(roughness, .06, max(glass, band)), .7, trim);',
      )
      .replace(
        '#include <metalnessmap_fragment>',
        'float metalnessFactor = metalness * (1. - max(max(glass, trim), band));',
      )
      .replace(
        '#include <emissivemap_fragment>',
        `totalEmissiveRadiance += vec3(1., .88, .66) * glow * 1.5 * uLamps;
         totalEmissiveRadiance += vec3(1., .2, .02) * tail * uLamps;`,
      )
      .replace(
        '#include <lights_physical_fragment>',
        '#include <lights_physical_fragment>\nmaterial.clearcoat *= (1. - trim) * (1. - seam) * (1. - .55 * band);',
      );
  };
  return material;
}

function tyreShape(): LatheGeometry {
  const { radius: r, width } = WHEEL;
  const h = width / 2;
  const half: Points = [
    [r - 0.115, h * 0.8],
    [r - 0.09, h * 0.96],
    [r - 0.045, h],
    [r - 0.014, h * 0.88],
    [r - 0.002, h * 0.66],
    [r, h * 0.3],
  ];
  const profile = [
    ...half.map(([x, y]) => new Vector2(x, -y)),
    ...[...half].reverse().map(([x, y]) => new Vector2(x, y)),
  ];
  const shape = new LatheGeometry(profile, 56);
  shape.rotateZ(-Math.PI / 2);
  return shape;
}

/** Five split spokes cut out of a disc. */
function rimShape(): ExtrudeGeometry {
  const outer = WHEEL.radius - 0.1;
  const edge = outer - 0.02;
  const step = (Math.PI * 2) / 5;
  const shape = new Shape();
  shape.absarc(0, 0, outer, 0, Math.PI * 2, false);
  for (let i = 0; i < 5; i++) {
    const turn = i * step;
    const point = (radius: number, angle: number) =>
      [Math.cos(turn + angle) * radius, Math.sin(turn + angle) * radius] as const;
    const wide = new Path();
    wide.moveTo(...point(0.075, 0.42));
    wide.lineTo(...point(edge, 0.3));
    wide.absarc(0, 0, edge, turn + 0.3, turn + step - 0.3, false);
    wide.lineTo(...point(0.075, step - 0.42));
    wide.closePath();
    const slim = new Path();
    slim.moveTo(...point(0.1, 0));
    slim.lineTo(...point(edge, 0.13));
    slim.lineTo(...point(edge, -0.13));
    slim.closePath();
    shape.holes.push(wide, slim);
  }
  const rim = new ExtrudeGeometry(shape, {
    depth: 0.03,
    bevelSize: 0.007,
    bevelThickness: 0.01,
    bevelSegments: 2,
    curveSegments: 40,
  });
  rim.rotateY(Math.PI / 2);
  return rim;
}

function caliperShape(): ExtrudeGeometry {
  const shape = new Shape();
  shape.absarc(0, 0, 0.215, -0.5, 0.5, false);
  shape.absarc(0, 0, 0.13, 0.5, -0.5, true);
  shape.closePath();
  const caliper = new ExtrudeGeometry(shape, {
    depth: 0.07,
    bevelSize: 0.008,
    bevelThickness: 0.008,
    bevelSegments: 2,
  });
  caliper.rotateY(Math.PI / 2);
  caliper.translate(-0.035, 0, 0);
  return caliper;
}

export type Wheel = { group: Group; spin: Group; brake: Group; side: number; front: boolean };
export type Car = {
  readonly root: Group;
  /** Everything above the wheels; lifts away when the car opens up. */
  readonly body: Group;
  readonly wheels: readonly Wheel[];
  readonly lamps: { value: number };
};

export async function buildCar(): Promise<Car> {
  const root = new Group();
  const body = new Group();
  const lamps = { value: 1 };
  root.add(body);
  body.add(
    new Mesh(await solid(bodyField(), [0.1, -2.08], [0.98, 1.62, 2.1], 0.036), bodyMaterial(lamps)),
  );

  const ink = new MeshStandardMaterial({ color: '#0d0c0b', roughness: 0.75 });
  const mirror = await solid(
    (x, y, z) => (Math.hypot(x / 0.105, y / 0.066, z / (z > 0 ? 0.085 : 0.04)) - 1) * 0.045,
    [-0.09, -0.07],
    [0.13, 0.09, 0.11],
    0.012,
  );
  const paint = new MeshPhysicalMaterial(PAINT);
  for (const side of [-1, 1]) {
    const cup = new Mesh(mirror, paint);
    cup.position.set(side * 0.955, 1.03, 0.66);
    const arm = new Mesh(new CylinderGeometry(0.018, 0.024, 0.14, 12), ink);
    arm.rotation.z = Math.PI / 2;
    arm.position.set(side * 0.85, 1.0, 0.65);
    body.add(cup, arm);
  }

  const rubber = new MeshStandardMaterial({ color: '#12110f', roughness: 0.86 });
  const metal = new MeshStandardMaterial({ color: '#d9d4ca', roughness: 0.28, metalness: 0.95 });
  const dark = new MeshStandardMaterial({
    color: '#23211e',
    roughness: 0.5,
    metalness: 0.7,
    side: 2,
  });
  const amber = new MeshStandardMaterial({ color: '#e8a317', roughness: 0.45 });
  const lying = (shape: CylinderGeometry) => shape.rotateZ(Math.PI / 2);
  const tyre = tyreShape();
  const rim = rimShape();
  const barrel = lying(new CylinderGeometry(0.256, 0.256, 0.17, 40, 1, true));
  const disc = lying(new CylinderGeometry(0.185, 0.185, 0.018, 48));
  const hat = lying(new CylinderGeometry(0.075, 0.08, 0.05, 32));
  const cap = lying(new CylinderGeometry(0.034, 0.038, 0.02, 24));
  const caliper = caliperShape();

  const wheels = [WHEEL.front, WHEEL.rear].flatMap((z) =>
    [-1, 1].map((side): Wheel => {
      const group = new Group();
      group.position.set(side * WHEEL.side, WHEEL.radius, z);
      const face = new Mesh(rim, metal);
      face.position.x = side > 0 ? 0.052 : -0.082;
      const centre = new Mesh(cap, dark);
      centre.position.x = side * 0.09;
      const spin = new Group();
      spin.add(new Mesh(tyre, rubber), face, new Mesh(barrel, dark), centre);
      const brake = new Group();
      brake.add(new Mesh(disc, metal), new Mesh(hat, metal), new Mesh(caliper, amber));
      group.add(spin, brake);
      root.add(group);
      return { group, spin, brake, side, front: z > 0 };
    }),
  );
  return { root, body, wheels, lamps };
}
