import {
  Color,
  DirectionalLight,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  NeutralToneMapping,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  Vector3,
  WebGLRenderer,
  type Material,
  type Texture,
} from 'three';
import { buildCar, WHEEL } from './car';
import type { SceneCopy } from './copy';
import { buildPaper, PAPER_LENGTH, SLOT } from './paper';
import {
  buildCard,
  buildChassis,
  buildLead,
  buildPhone,
  buildPrinter,
  buildPump,
  buildTag,
} from './props';

export type { SceneCopy } from './copy';

/** Where the camera stands for a scene, and how much around the target must stay in view. */
type Pose = {
  readonly turn: number;
  readonly rise: number;
  readonly at: readonly [number, number, number];
  readonly wide: number;
  readonly tall: number;
  readonly lens: number;
};

const START: Pose = { turn: -21, rise: 3, at: [-0.78, 0.7, 1.6], wide: 0.98, tall: 0.5, lens: 26 };
const POSES: readonly Pose[] = [
  { turn: 7, rise: 8, at: [0, 2.02, -0.4], wide: 2.12, tall: 2.4, lens: 32 },
  { turn: 64, rise: 9, at: [0.95, 1.02, -1.75], wide: 1.62, tall: 1.25, lens: 32 },
  { turn: 47, rise: 17, at: [0.05, 1.2, 0.1], wide: 2.45, tall: 1.75, lens: 32 },
  { turn: -22, rise: 10, at: [0, 1.85, -0.6], wide: 2.12, tall: 2.4, lens: 34 },
  { turn: 15, rise: 6, at: [0.1, 2.05, -0.6], wide: 1.9, tall: 2.75, lens: 32 },
];
/** How far the car is turned from the road in each scene. */
const HEADING = [-27, 0, 0, 0, -30] as const;
export const SCENES = POSES.length;
const NOZZLE = new Vector3(0.9, 0.87, -1.36);

const { clamp, lerp, smoothstep, degToRad } = MathUtils;
/** Settles with a small overshoot, like something set down by hand. */
const settle = (t: number) => {
  const x = clamp(t, 0, 1) - 1;
  return 1 + 2.2 * x * x * x + 1.2 * x * x;
};
const near = (p: number, scene: number) => smoothstep(1 - Math.abs(p - scene) * 1.25, 0, 1);

/** A studio of soft lamps over a cream floor, for the reflections only. */
function studio(renderer: WebGLRenderer): Texture {
  const room = new Scene();
  room.background = new Color('#26221e');
  const panel = (w: number, h: number, at: [number, number, number], power: number) => {
    const lamp = new Mesh(
      new PlaneGeometry(w, h),
      new MeshBasicMaterial({ color: new Color('#fff3dc').multiplyScalar(power), side: 2 }),
    );
    lamp.position.set(...at);
    lamp.lookAt(0, 0, 0);
    room.add(lamp);
  };
  panel(7, 3, [0, 6, 1], 7);
  panel(1.6, 5, [-7, 2.8, 3], 9);
  panel(1.6, 5, [7, 2.8, 3], 9);
  panel(6, 2.5, [0, 2.5, -8], 2.2);
  panel(6, 1, [0, 2.6, 8], 2);
  const floor = new Mesh(
    new PlaneGeometry(40, 40),
    new MeshBasicMaterial({ color: new Color('#fff9f0').multiplyScalar(0.72) }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -1.2;
  room.add(floor);
  const maker = new PMREMGenerator(renderer);
  const { texture } = maker.fromScene(room, 0.02);
  maker.dispose();
  free(room);
  return texture;
}

function free(root: Scene): void {
  root.traverse((node) => {
    const mesh = node as Mesh;
    mesh.geometry?.dispose();
    const materials = mesh.material as Material | Material[] | undefined;
    for (const material of [materials ?? []].flat()) {
      (material as MeshBasicMaterial).map?.dispose();
      material.dispose();
    }
  });
}

/** The free part of the window, in pixels: from under the top bar to where each scene's text starts. */
export type Room = { readonly top: number; readonly bottoms: readonly number[] };

export type WelcomeScene = {
  /** 0 is the first scene; fractions are the way between two. */
  goTo(progress: number): void;
  resize(room: Room): void;
  /** Leans the view a little towards the pointer, -1 to 1. */
  lean(x: number): void;
  play(on: boolean): void;
  /** `leaving` gives the graphics memory back at once; the canvas cannot be drawn on again. */
  dispose(leaving?: boolean): void;
};

export async function createScene(
  canvas: HTMLCanvasElement,
  copy: SceneCopy,
  options: { still: boolean; intro: boolean; progress: number; room: Room },
): Promise<WelcomeScene> {
  const renderer = new WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
    failIfMajorPerformanceCaveat: false,
  });
  renderer.toneMapping = NeutralToneMapping;
  renderer.setClearColor('#1c1a17');
  const scene = new Scene();
  const camera = new PerspectiveCamera(30, 1, 0.5, 60);
  scene.environment = studio(renderer);
  const key = new DirectionalLight('#fff3dc', 1);
  scene.add(key);

  const dir = copy.rtl ? -1 : 1;
  key.position.set(-3 * dir, 6, 4);

  const paper = buildPaper(copy);
  scene.add(paper.mesh);
  const car = await buildCar();
  scene.add(car.root);
  const chassis = buildChassis();
  car.root.add(chassis);

  const printer = buildPrinter(SLOT.width);
  printer.group.position.set(0, SLOT.y, SLOT.z);
  scene.add(printer.group);

  // The pump is built for the right side of the car and turned over for Arabic.
  const pump = buildPump(copy, new Vector3(-1.62, NOZZLE.y, 1.02), dir);
  pump.group.position.set(dir * 1.96, 0, -2.38);
  scene.add(pump.group);

  const tags = copy.parts.map(({ name, left }, i) => {
    const tag = buildTag(copy, name, left);
    const [x, y, z, partX, partY, partZ] = (
      [
        [1.85, 0.5, 0.3, 0.86, 0.36, 1.2],
        [0.5, 1.6, 0.4, 0.47, 0.5, 0.98],
        [-0.7, 1.45, 1.6, -0.52, 0.8, 1.05],
      ] as const
    )[i]!;
    const spot = new Vector3(x * dir, y, z);
    tag.position.copy(spot);
    const lead = buildLead(spot, new Vector3(partX * dir, partY, partZ));
    scene.add(lead, tag);
    return { tag, lead };
  });
  const cards = copy.papers.map((item, i) => {
    const card = buildCard(copy, item, i === 0);
    scene.add(card);
    return card;
  });
  const phone = buildPhone(copy, () => draw());
  scene.add(phone);

  let goal = options.progress;
  let at = goal;
  let leanGoal = 0;
  let leaned = 0;
  let still = options.still;
  let clock = options.intro && !still ? 0 : 99;
  let quiet = 0;
  let running = false;
  let frame = 0;
  let last = 0;
  let ratio = Math.min(devicePixelRatio || 1, 2);
  let slow = 0;
  let width = 1;
  let height = 1;
  let room = options.room;
  const target = new Vector3();

  function look(p: number, opening: number): void {
    const i = Math.min(Math.floor(p), SCENES - 2);
    const f = smoothstep(p - i, 0, 1);
    const a = POSES[i]!;
    const b = POSES[i + 1]!;
    const mix = (pick: (pose: Pose) => number) =>
      lerp(pick(START), lerp(pick(a), pick(b), f), opening);
    const wideScreen = width >= height;
    // The part of the window left free by the text: the top on a phone, one side on a desk.
    const bottom = lerp(room.bottoms[i] ?? height, room.bottoms[i + 1] ?? height, f);
    const roomX = wideScreen ? 0.54 : 0.96;
    const roomY = wideScreen ? 0.8 : Math.max(0.2, (bottom - room.top) / height);
    const middleX = wideScreen ? 0.5 + dir * 0.21 : 0.5;
    const middleY = wideScreen ? 0.48 : room.top / height + roomY / 2;

    camera.fov = mix((pose) => pose.lens);
    camera.aspect = width / height;
    const open = Math.tan(degToRad(camera.fov / 2));
    const distance = Math.max(
      mix((pose) => pose.wide) / (open * camera.aspect * roomX),
      mix((pose) => pose.tall) / (open * roomY),
    );
    const sway = Math.sin(clock * 0.45) * 2.2 * (1 - smoothstep(quiet, 7, 11)) * +!still;
    const turn = degToRad((mix((pose) => pose.turn) + sway) * dir + leaned * 5);
    const rise = degToRad(mix((pose) => pose.rise));
    target.set(mix((pose) => pose.at[0]) * dir, mix((pose) => pose.at[1]), mix((pose) => pose.at[2]));
    camera.position.set(
      target.x + Math.sin(turn) * Math.cos(rise) * distance,
      Math.max(0.35, target.y + Math.sin(rise) * distance),
      target.z + Math.cos(turn) * Math.cos(rise) * distance,
    );
    camera.lookAt(target);
    camera.setViewOffset(
      width,
      height,
      (0.5 - middleX) * width,
      (0.5 - middleY) * height,
      width,
      height,
    );
  }

  function pose(): void {
    const p = at;
    const opening = smoothstep(clock, 0.5, 2.9);
    const fed = 1 - (1 - clamp((clock - 0.3) / 3, 0, 1)) ** 3;
    const lights = smoothstep(clock, 0.15, 0.35) * (clock > 0.42 && clock < 0.5 ? 0.35 : 1);
    const day = smoothstep(clock, 0.95, 2.6);
    look(p, opening);

    const fuel = near(p, 1);
    const open = near(p, 2);
    const papers = near(p, 3);
    const home = near(p, 4);

    // The car: aside for the pump, small in front of the phone, in pieces in between.
    const scale = lerp(1, 0.6, home);
    const forward = home * 1.35 - papers * 0.2;
    car.root.position.set(dir * (-0.5 * fuel + 0.75 * home), 0, forward);
    const from = Math.min(Math.floor(p), SCENES - 2);
    const heading = lerp(HEADING[from]!, HEADING[from + 1]!, smoothstep(p - from, 0, 1));
    car.root.rotation.y = degToRad(dir * heading);
    car.root.scale.setScalar(scale);
    const roll = (forward - (1 - fed) * PAPER_LENGTH) / WHEEL.radius;
    for (const [i, wheel] of car.wheels.entries()) {
      const out = clamp(open * 1.4 - (i % 2) * 0.15, 0, 1);
      wheel.group.position.x = wheel.side * (WHEEL.side + 0.34 * out);
      wheel.group.rotation.y = wheel.front ? dir * 0.42 * (1 - open) * (1 - papers * 2) * (1 - home) : 0;
      wheel.spin.position.x = wheel.side * 0.52 * out;
      wheel.spin.rotation.x = roll;
    }
    car.body.position.y = 1.42 * open;
    car.body.rotation.z = dir * 0.05 * Math.sin(open * Math.PI);
    car.lamps.value = lights * (0.45 + 0.75 * (1 - day)) + 0.2 * lights * papers;
    chassis.visible = open > 0.02;

    pump.group.visible = fuel > 0.01;
    pump.group.position.y = -2.1 * (1 - settle(fuel * 1.15));
    pump.count(still ? 1 : smoothstep(fuel, 0.35, 0.98));
    for (const [i, { tag, lead }] of tags.entries()) {
      const show = settle((open - 0.5 - i * 0.1) * 3.4);
      tag.visible = lead.visible = open > 0.5 + i * 0.1;
      tag.scale.set(1.72 * show, 0.43 * show, 1);
    }
    for (const [i, card] of cards.entries()) {
      const show = settle(papers * 1.5 - i * 0.22);
      card.visible = papers > 0.02;
      card.position.set(
        dir * (0.62 - i * 0.62),
        lerp(-1.2, 1.98 + i * 0.86, show),
        -1.15 - i * 0.75,
      );
      card.rotation.set(-0.05, degToRad(-24 * dir), dir * lerp(0.5, 0.045 - i * 0.03, show));
    }
    phone.visible = home > 0.01;
    phone.position.set(dir * -0.28, lerp(-2.6, 2.2, settle(home * 1.1)), -1.5);
    phone.rotation.y = dir * 0.12;

    scene.environmentIntensity = 0.02 + 0.98 * day;
    key.intensity = 1.5 * day;
    printer.led.emissiveIntensity = fed < 1 && clock % 0.24 < 0.12 ? 0.2 : 1.6;
    paper.fed(fed * (PAPER_LENGTH + 0.2));
    paper.light(day, 0.9 * lights * (1 - day), 1 - 0.72 * Math.max(open, papers, home));
    paper.shade(0, {
      x: car.root.position.x,
      z: car.root.position.z,
      w: lerp(0.86, 1.3, open) * scale,
      l: 1.98 * scale,
      turn: car.root.rotation.y,
      dark: 1 - 0.25 * open,
      lift: 0.25 * open,
    });
    paper.shade(1, { x: dir * 1.96, z: -2.38, w: 0.3, l: 0.44, turn: 0, dark: 0.85 * fuel, lift: 0 });
    paper.shade(2, { x: dir * -0.28, z: -1.5, w: 1.05, l: 0.14, turn: dir * 0.12, dark: 0.9 * home, lift: 0 });
  }

  function draw(): void {
    pose();
    renderer.render(scene, camera);
  }

  function tick(now: number): void {
    frame = 0;
    if (!running) return;
    // The first frame can carry an earlier time than the call that asked for it.
    const step = clamp((now - last) / 1000, 0, 0.1);
    last = now;
    clock += step;
    quiet += step;
    at = Math.abs(goal - at) < 0.0005 ? goal : at + (goal - at) * (1 - Math.exp(-step * 6));
    leaned += (leanGoal - leaned) * (1 - Math.exp(-step * 3));
    if (at !== goal) quiet = 0;
    draw();
    // Fewer pixels on phones that cannot keep up, then no movement but the reader's own.
    slow = step > 0.024 ? slow + (step > 0.09 ? 4 : 1) : Math.max(0, slow - 0.5);
    if (slow > 24) {
      slow = 0;
      if (ratio > 1) {
        ratio = Math.max(1, ratio * 0.8);
      } else if (step > 0.045) {
        still = true;
        clock = 99;
        at = goal;
      }
      fit();
      if (still) return;
    }
    // Nothing moves once the sway has died down, so nothing needs drawing.
    if (quiet < 11) frame = requestAnimationFrame(tick);
  }

  function wake(): void {
    if (still) {
      at = goal;
      if (running) draw();
      return;
    }
    if (!running || frame) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  }

  function fit(): void {
    width = canvas.clientWidth || 1;
    height = canvas.clientHeight || 1;
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height, false);
    quiet = Math.min(quiet, 8);
    if (running) draw();
  }

  fit();
  pose();
  // Everything is shown once so no scene stutters the first time it appears.
  const hidden = scene.children.filter((child) => !child.visible);
  for (const child of hidden) child.visible = true;
  chassis.visible = true;
  await renderer.compileAsync(scene, camera);
  for (const child of hidden) child.visible = false;

  return {
    goTo: (progress) => {
      goal = clamp(progress, 0, SCENES - 1);
      quiet = 0;
      wake();
    },
    resize: (next) => {
      room = next;
      fit();
      wake();
    },
    lean: (x) => {
      leanGoal = x;
      quiet = Math.min(quiet, 3);
      wake();
    },
    play: (on) => {
      running = on;
      if (on) {
        wake();
      } else if (frame) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
    },
    dispose: (leaving) => {
      running = false;
      cancelAnimationFrame(frame);
      paper.dispose();
      free(scene);
      scene.environment?.dispose();
      // The next scene may draw on this canvas, and expects it as new.
      renderer.resetState();
      renderer.dispose();
      if (leaving) renderer.forceContextLoss();
    },
  };
}
