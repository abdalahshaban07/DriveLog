import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  DoubleSide,
  Mesh,
  ShaderMaterial,
  SRGBColorSpace,
  Vector2,
  Vector4,
} from 'three';
import type { SceneCopy } from './copy';
import { board, spread } from './draw';

/** The receipt is one strip: down the wall, round the bend, then along the floor. */
const WIDTH = 4.7;
const WALL = 3.1;
const BEND = 2.1;
const FLOOR = 8.6;
const ARC = (BEND * Math.PI) / 2;
const BACK = -5.2;
/** Where the paper leaves the printer. */
export const SLOT = { y: BEND + WALL, z: BACK, width: WIDTH };
export const PAPER_LENGTH = WALL + ARC + FLOOR;

const PIXELS = 1024;
const SCALE = PIXELS / WIDTH;

/** A point on the strip, `d` metres from where it leaves the printer. */
function along(d: number): [y: number, z: number, ny: number, nz: number] {
  if (d < WALL) return [BEND + WALL - d, BACK, 0, 1];
  if (d < WALL + ARC) {
    const turn = (d - WALL) / BEND;
    return [
      BEND * (1 - Math.sin(turn)),
      BACK + BEND * (1 - Math.cos(turn)),
      Math.sin(turn),
      Math.cos(turn),
    ];
  }
  return [0, BACK + BEND + d - WALL - ARC, 1, 0];
}

function strip(): BufferGeometry {
  const columns = 12;
  const rows = 96;
  const position: number[] = [];
  const place: number[] = [];
  const index: number[] = [];
  for (let r = 0; r <= rows; r++) {
    const d = (r / rows) * PAPER_LENGTH;
    const [y, z, ny, nz] = along(d);
    for (let c = 0; c <= columns; c++) {
      const u = (c / columns) * 2 - 1;
      const curl = 0.16 * u ** 6;
      position.push((u * WIDTH) / 2, y + ny * curl, z + nz * curl);
      place.push((u * WIDTH) / 2, d);
      if (r < rows && c < columns) {
        const a = r * (columns + 1) + c;
        const b = a + columns + 1;
        index.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute('place', new BufferAttribute(new Float32Array(place), 2));
  geometry.setIndex(index);
  return geometry;
}

/** Prints the example month on the wall part, and the road down the floor. */
function print(copy: SceneCopy): CanvasTexture {
  const height = Math.round(PAPER_LENGTH * SCALE);
  const { canvas, pen } = board(PIXELS, height, '#fff9f0');
  const edge = 96;
  const ink = '#1a1814';
  pen.fillStyle = ink;
  pen.textBaseline = 'alphabetic';

  const rule = (y: number) => {
    pen.fillStyle = '#8a8072';
    for (let x = edge; x < PIXELS - edge; x += 26) pen.fillRect(x, y, 14, 4);
    pen.fillStyle = ink;
  };
  let y = 128;
  pen.textAlign = 'center';
  pen.font = `700 62px ${copy.font}`;
  pen.fillText(copy.receipt.title, PIXELS / 2, y);
  rule((y += 40));
  y += 84;
  for (const [label, amount] of copy.receipt.lines) {
    spread(pen, copy, label, amount, edge, y, PIXELS - edge * 2, `500 54px ${copy.font}`);
    y += 80;
  }
  rule(y - 38);
  y += 66;
  spread(pen, copy, ...copy.receipt.total, edge, y, PIXELS - edge * 2, `700 86px ${copy.font}`);
  rule((y += 40));
  y += 82;
  spread(pen, copy, ...copy.receipt.perKm, edge, y, PIXELS - edge * 2, `500 50px ${copy.font}`);

  // The road: a dashed middle line, with the kilometres it has covered beside it.
  const start = (WALL + ARC * 0.55) * SCALE;
  pen.fillStyle = '#e8a317';
  for (let d = start; d < height - 60; d += 190) pen.fillRect(PIXELS / 2 - 9, d, 18, 104);
  pen.fillStyle = '#1a1814';
  for (let d = start, tick = 0; d < height; d += 47.5, tick++) {
    const long = tick % 4 === 0;
    pen.fillRect(26, d, long ? 44 : 22, 5);
    pen.fillRect(PIXELS - 26 - (long ? 44 : 22), d, long ? 44 : 22, 5);
  }

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.flipY = false;
  texture.anisotropy = 8;
  return texture;
}

const VERTEX = /* glsl */ `
attribute vec2 place;
varying vec2 vPlace;
varying vec3 vWorld;
void main() {
  vPlace = place;
  vWorld = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
}`;

const FRAGMENT = /* glsl */ `
uniform sampler2D uPrint;
uniform float uFed, uLight, uBeam, uInk;
uniform vec4 uShade[3];
uniform vec4 uTurn[3];
uniform vec2 uCar;
varying vec2 vPlace;
varying vec3 vWorld;

float shade(int i, vec2 at) {
  vec2 p = at - uShade[i].xy;
  float c = uTurn[i].x, s = uTurn[i].y;
  p = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
  vec2 q = abs(p) - uShade[i].zw + .25;
  float d = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - .25;
  float soft = .3 + uTurn[i].w;
  return uTurn[i].z * (.72 * (1. - smoothstep(-soft * .9, soft * .55, d)) + .28 * (1. - smoothstep(-.2, soft * 2.6, d)));
}

void main() {
  // What sits here now left the printer when the paper was this much shorter.
  float d = vPlace.y;
  float teeth = abs(fract(vPlace.x * 5.) - .5) * .16;
  if (d > uFed - teeth) discard;
  float line = d + ${PAPER_LENGTH.toFixed(3)} - uFed;
  vec3 page = vec3(1., .947, .871);
  vec3 printed = texture2D(uPrint, vec2(vPlace.x / ${WIDTH.toFixed(2)} + .5, line / ${PAPER_LENGTH.toFixed(3)})).rgb;
  vec3 color = mix(page, printed, uInk);

  float floorness = smoothstep(.9, 0., vWorld.y);
  float around = length((vWorld - vec3(0., .4, -1.)) * vec3(.85, .62, .72));
  float light = uLight * (1.02 - .82 * smoothstep(2.2, 7.4, around));
  light *= mix(.93, 1., smoothstep(0., 1.4, abs(vWorld.y - 1.1)));
  light *= 1. - .1 * smoothstep(1.7, 2.35, abs(vPlace.x));
  float dark = 0.;
  for (int i = 0; i < 3; i++) dark = max(dark, shade(i, vWorld.xz));
  light *= 1. - .8 * dark * floorness;

  vec2 front = vWorld.xz - uCar;
  float beam = 0.;
  for (int i = 0; i < 2; i++) {
    vec2 b = front - vec2(i == 0 ? -.545 : .545, 2.05);
    float open = .16 + b.y * .3;
    beam += smoothstep(-.05, .35, b.y) * exp(-b.y * .42) * exp(-b.x * b.x / (open * open));
  }
  vec3 lit = color * light + color * vec3(1., .86, .6) * beam * uBeam * floorness;
  gl_FragColor = vec4(lit, 1.);
  #include <colorspace_fragment>
}`;

export type Shade = { x: number; z: number; w: number; l: number; turn: number; dark: number; lift: number };
export type Paper = {
  readonly mesh: Mesh;
  /** How many metres have come out of the printer. */
  fed(metres: number): void;
  light(level: number, beam: number, ink: number): void;
  shade(i: number, s: Shade): void;
  dispose(): void;
};

export function buildPaper(copy: SceneCopy): Paper {
  const shades = [0, 1, 2].map(() => new Vector4());
  const turns = [0, 1, 2].map(() => new Vector4(1, 0, 0, 0));
  const uniforms = {
    uPrint: { value: print(copy) },
    uFed: { value: PAPER_LENGTH },
    uLight: { value: 1 },
    uBeam: { value: 0 },
    uInk: { value: 1 },
    uShade: { value: shades },
    uTurn: { value: turns },
    uCar: { value: new Vector2() },
  };
  const mesh = new Mesh(
    strip(),
    new ShaderMaterial({
      uniforms,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      side: DoubleSide,
    }),
  );
  mesh.frustumCulled = false;
  return {
    mesh,
    fed: (metres) => (uniforms.uFed.value = metres),
    light: (level, beam, ink) => {
      uniforms.uLight.value = level;
      uniforms.uBeam.value = beam;
      uniforms.uInk.value = ink;
    },
    shade: (i, s) => {
      shades[i]!.set(s.x, s.z, s.w, s.l);
      turns[i]!.set(Math.cos(s.turn), Math.sin(s.turn), s.dark, s.lift);
      if (i === 0) uniforms.uCar.value.set(s.x, s.z);
    },
    dispose: () => uniforms.uPrint.value.dispose(),
  };
}
