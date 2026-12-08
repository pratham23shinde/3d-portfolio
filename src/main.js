import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import "./style.css";
import { startMotion } from "./motion.js";

// ---- Content -------------------------------------------------------------

// Shown as cards in the Projects section.
const PROJECTS = [
  {
    title: "Order Event Platform",
    subtitle: "An event-driven order system: each order is saved as PENDING, published to Kafka, checked by an inventory service, and returned as CONFIRMED or REJECTED.",
    url: "https://github.com/pratham23shinde/order-event-platform",
    tag: "Kafka · Redis",
    stack: ["java", "spring", "kafka", "redis", "postgres"],
  },
  {
    title: "Patient Management System",
    subtitle: "Appointment scheduling and health records with MySQL-backed REST APIs, role-based access through Auth0, and deployment on AWS with Docker.",
    url: "https://github.com/pratham23shinde/patient-management-system",
    tag: "Microservices",
    stack: ["spring", "angular", "mysql", "docker", "aws"],
  },
  {
    title: "Expense Splitter",
    subtitle: "Splits group bills with equal and exact splits, live balances and the fewest settlement payments. Integration tests run on a real PostgreSQL container.",
    url: "https://github.com/pratham23shinde/expense-splitter",
    tag: "Spring Boot",
    stack: ["spring", "react", "postgres", "docker"],
  },
];
// ---- Page wiring ----------------------------------------------------------
// The nav gets a solid background once you scroll, and the bar on the left edge
// shows how far down the page you are.
const progressBar = document.getElementById("progress-bar");
function updateProgress() {
  const max = document.documentElement.scrollHeight - window.innerHeight;
  progressBar.style.transform = `scaleY(${max > 0 ? Math.min(1, window.scrollY / max).toFixed(4) : 0})`;
}
window.addEventListener(
  "scroll",
  () => {
    document.body.classList.toggle("scrolled", window.scrollY > 100);
    if (!hero.nudge) hero.lastActive = performance.now();
    updateProgress();
  },
  { passive: true },
);
window.addEventListener("resize", updateProgress);
updateProgress();

// A press that moves more than a few pixels is a drag (selecting text, say), and
// its click should not send him anywhere.
let dragDistance = 0;
let pressX = 0;
let pressY = 0;
window.addEventListener("pointerdown", (event) => {
  dragDistance = 0;
  pressX = event.clientX;
  pressY = event.clientY;
});
window.addEventListener("pointermove", (event) => {
  if (event.buttons) dragDistance = Math.max(dragDistance, Math.hypot(event.clientX - pressX, event.clientY - pressY));
});

// ---- Overlay stage: the presenter walks over the page -------------------
// Pixels map to metres at PX_PER_M, so the figure is about 290 px tall; on a phone
// he is drawn at 70% (about 200 px) so he doesn't cover the text he stands on.
// Decided once at load: values measured from the clips depend on it.
const SIZE = Math.min(window.innerWidth, window.innerHeight) < 600 ? 0.7 : 1;
const PX_PER_M = 160 * SIZE;
const stageRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
stageRenderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
stageRenderer.setClearColor(0x000000, 0);
stageRenderer.domElement.id = "stage";
document.body.appendChild(stageRenderer.domElement);

const stageScene = new THREE.Scene();
const stageCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, -10, 10);
stageCamera.position.z = 5;

function fitStage() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  stageCamera.left = -w / 2 / PX_PER_M;
  stageCamera.right = w / 2 / PX_PER_M;
  stageCamera.top = h / 2 / PX_PER_M;
  stageCamera.bottom = -h / 2 / PX_PER_M;
  stageCamera.updateProjectionMatrix();
  stageRenderer.setSize(w, h);
}
fitStage();

stageScene.add(new THREE.HemisphereLight(0xffffff, 0x6a5a4a, 1.6));
const stageKey = new THREE.DirectionalLight(0xffffff, 1.8);
stageKey.position.set(2, 4, 6);
stageScene.add(stageKey);

const actor = new THREE.Group();
stageScene.add(actor);

// Speech bubble for the idle nudge.
const bubble = document.createElement("div");
bubble.className = "nudge-bubble";
document.body.appendChild(bubble);

// ---- Presenter model ------------------------------------------------------
// Mixamo character "Joe" (suit and tie) with separate Mixamo animation files, loaded
// from public/models/presenter (joe.glb and clips/*.clip). Some clips were made on
// Joe, some on Remy.
let presenterReady = false;
let mixer = null;
let presenterModel = null;
const bones = {};
const actions = {};
let currentAction = null;

// Clips that may be missing fall back to one that is there.
const FALLBACK = { jump: "run", wave: "idle", talk: "idle" };

// The "Jumping Down" clip starts on a ledge, leans over it, pushes off, falls and lands
// in a crouch. Only push-off, fall and landing are used, and the clip is played by hand
// in step with the jump across the page. Times are found from the hip track.
const JUMP = { pre: 1.05, peak: 1.35, land: 1.95, end: 2.5 };
// The climb clip's own rise (pixels) over time, so the page lifts him in step with it.
const climbRise = { times: null, px: null, duration: 0 };
let metresPerUnitAll = 0.01;

function fitJump(times, v, standY) {
  const n = times.length;
  const unit = 1 / metresPerUnitAll; // rig units per metre
  const ledge = v[1] - standY; // he starts this high above the ground
  let top = 0;
  for (let k = 0; k < n * 0.7; k++) if (v[3 * k + 1] > v[3 * top + 1]) top = k;
  // The crouch before take-off is the lowest the hips go before the top of the jump;
  // his feet leave the ledge just after it.
  let low = top;
  for (let k = 0; k < top; k++) if (times[k] > 0.3 && v[3 * k + 1] <= v[3 * low + 1]) low = k;
  let peak = low;
  while (peak < top && times[peak] < times[low] + 0.1) peak++;
  let land = -1;
  for (let k = peak; k < n; k++)
    if (v[3 * k + 1] <= standY - 0.2 * unit) {
      land = k;
      break;
    }
  if (land < 0) land = Math.min(n - 1, peak + 1);
  const yPeak = v[3 * peak + 1] - ledge;
  const yLand = v[3 * land + 1];
  for (let k = 0; k < n; k++) {
    const i = 3 * k + 1;
    if (k <= peak) v[i] -= ledge; // on the ledge: relative to where he stands
    else if (k < land) v[i] = yPeak + (yLand - yPeak) * ((times[k] - times[peak]) / (times[land] - times[peak])); // the page arc does the fall
  }
  JUMP.peak = times[peak]; // take-off
  JUMP.pre = Math.max(0, times[low] - 0.3);
  JUMP.land = times[land];
  JUMP.end = Math.min(times[n - 1], JUMP.land + 0.55);
}

// The second "Jumping Down" clip (jump-down.clip) pushes off a ledge, drops, lands in a
// deep crouch and stands all the way up. Used on the tour when he jumps down into the
// next stop from above the screen: the drop and landing are played by hand like the jump.
const JUMP_DOWN = { peak: 1.0, land: 1.75, end: 2.35 };

function fitJumpDown(times, v) {
  const n = times.length;
  const endY = v[3 * n - 2]; // standing on the ground at the end
  const ledge = v[1] - endY; // he starts this high above it
  let peak = 0;
  for (let k = 0; k < n * 0.6; k++) if (v[3 * k + 1] > v[3 * peak + 1]) peak = k;
  let land = peak;
  while (land < n - 1 && v[3 * land + 1] > endY) land++; // reaches the ground
  let low = land;
  for (let k = land; k < n && times[k] < times[land] + 0.5; k++) if (v[3 * k + 1] < v[3 * low + 1]) low = k;
  let end = low;
  while (end < n - 1 && v[3 * end + 1] < endY - 2) end++; // stood back up
  const yPeak = v[3 * peak + 1] - ledge;
  const yLand = v[3 * land + 1];
  for (let k = 0; k < n; k++) {
    const i = 3 * k + 1;
    if (k <= peak) v[i] -= ledge;
    else if (k < land) v[i] = yPeak + (yLand - yPeak) * ((times[k] - times[peak]) / (times[land] - times[peak])); // the page does the fall
  }
  JUMP_DOWN.peak = times[peak];
  JUMP_DOWN.land = times[land];
  JUMP_DOWN.end = Math.min(times[n - 1], times[end] + 0.1);
}

// Climbing clips. Loops repeat for as long as the climb lasts; the others play once,
// stretched over the real height between two surfaces.
//   climb          Climbing Up Wall (loop): tall climbs, hand over hand
//   freehang       Freehang Climb: hangs and pulls himself up and over the top
//   climbing       Climbing: climbs up onto a ledge
//   climbDown      Climbing Down: lowers himself off a ledge
//   climbDownWall  Climbing Down Wall (loop): long ways down
const CLIMB_CLIPS = {
  climb: { loop: true },
  freehang: { start: 0 },
  climbing: { start: 0 },
  climbDown: { start: 0.9 },
  climbDownWall: { loop: true },
};
const clipRise = {}; // per clip: { times, px, duration }, the clip's own rise in pixels

function riseAt(key, t) {
  const r = clipRise[key];
  if (!r) return 0;
  const { times, px } = r;
  let k = 1;
  while (k < times.length - 1 && times[k] < t) k++;
  const u = THREE.MathUtils.clamp((t - times[k - 1]) / (times[k] - times[k - 1] || 1), 0, 1);
  return px[k - 1] + (px[k] - px[k - 1]) * u;
}

function climbRiseAt(t) {
  const { times, px } = climbRise;
  if (!times) return 0;
  let k = 1;
  while (k < times.length - 1 && times[k] < t) k++;
  const u = THREE.MathUtils.clamp((t - times[k - 1]) / (times[k] - times[k - 1] || 1), 0, 1);
  return px[k - 1] + (px[k] - px[k - 1]) * u;
}

function playAction(name, fade = 0.45) {
  const action = actions[name] || actions[FALLBACK[name]];
  if (!action || action === currentAction) return;
  action.reset().fadeIn(fade).play();
  if (currentAction) currentAction.fadeOut(fade);
  currentAction = action;
}

const PRESENTER = import.meta.env.BASE_URL + "models/presenter/";
const ANIMATION_FILES = {
  idle: "idle.clip",
  walk: "walk.clip",
  run: "run.clip",
  point2: "point2.clip",
  kneel: "kneel-point.clip",
  sit: "sit.clip",
  sitRub: "sit-rub.clip",
  climb: "climb.clip",
  vault: "vault.clip",
};
// Optional clips: used when the file is in the folder, skipped when it is not.
const OPTIONAL_FILES = {
  jump: "jump.clip",
  jumpDown: "jump-down.clip", // Jumping Down: into the next stop of the tour, instead of falling
  freehang: "freehang.clip", // pulling up hand over hand, legs hanging free
  climbing: "climbing.clip",
  climbDown: "climb-down.clip",
  climbDownWall: "climb-down-wall.clip",
  bow: "bow.clip", // Quick Formal Bow: before he sits down
  falling: "falling.clip", // Falling: flailing in the air, after one click too many
  fallPool: "fall-pool.clip", // Falling Into Pool: after you drag him and let go
  fallFlat: "fall-flat.clip", // Fall Flat: dropped onto something, he lands flat on it
  hardLanding: "hard-landing.clip", // Hard Landing: from its deep crouch, how he gets back up after falling flat
  // Not in the folder yet; used as soon as they are (see README, "Adding an animation").
  wave: "wave.clip", // Waving: says hello when the tour starts
  talk: "talk.clip", // Talking: while he explains a stop on the tour
  kick: "kick.clip", // a kick: knocks the tile or card next to him
};
const stripRig = (name) => name.replace(/^mixamorig\d*:?/, "");
const CLIP_FILES = { ...ANIMATION_FILES, ...OPTIONAL_FILES };
// Loaded with the model, before he appears: what his entrance and first moments use.
// The rest follow one at a time in the background, so the page never stalls on them.
const FIRST_CLIPS = ["idle", "walk", "run", "falling", "fallFlat", "hardLanding", "sit", "sitRub", "bow", "kneel", "climb"];
const LATER_CLIPS = Object.keys(CLIP_FILES).filter((key) => !FIRST_CLIPS.includes(key));
// Clips are Mixamo FBX files packed to .clip by scripts/pack-clips.mjs (keyframes only).
const loadClip = (key) =>
  fetch(PRESENTER + "clips/" + CLIP_FILES[key])
    .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(r.status)))
    .then(parseClip)
    .catch(() => null);

function parseClip(buf) {
  const headLen = new DataView(buf).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, headLen)));
  let at = 4 + headLen;
  const take = (n) => {
    const a = new Float32Array(buf, at, n);
    at += n * 4;
    return a;
  };
  const TRACK = { quaternion: THREE.QuaternionKeyframeTrack, vector: THREE.VectorKeyframeTrack, number: THREE.NumberKeyframeTrack };
  const tracks = head.tracks.map((t) => {
    const times = take(t.keys);
    const values = take(t.keys * t.size);
    return new (TRACK[t.type] || THREE.KeyframeTrack)(t.name, times, values);
  });
  return new THREE.AnimationClip(head.name, head.duration, tracks);
}

// Joe was converted from Mixamo's 55 MB FBX (4K textures, unindexed mesh) to a 3 MB
// GLB. The exported materials keep his original Phong settings in userData.phong.
function phongFromGltf(model) {
  model.traverse((child) => {
    if (!child.isMesh) return;
    const swap = (m) => {
      const p = m.userData.phong;
      if (!p) return m;
      const phong = new THREE.MeshPhongMaterial({
        name: m.name,
        color: p.color,
        specular: p.specular,
        shininess: p.shininess,
        emissive: p.emissive,
        map: m.map,
        normalMap: m.normalMap,
        transparent: m.transparent,
        opacity: m.opacity,
        side: m.side,
        alphaTest: m.alphaTest,
      });
      if (m.normalMap) phong.normalScale.set(p.normalScale, p.normalScale);
      return phong;
    };
    child.material = Array.isArray(child.material) ? child.material.map(swap) : swap(child.material);
  });
  return model;
}

Promise.all([
  new GLTFLoader().loadAsync(PRESENTER + "joe.glb").then((gltf) => phongFromGltf(gltf.scene)), // Mixamo "Joe": dark suit, white shirt, tie
  ...FIRST_CLIPS.map(loadClip),
])
  .then(([model, ...clips]) => {
    // Scale to about 1.8 m tall and stand on the floor.
    const box = new THREE.Box3().setFromObject(model);
    model.scale.setScalar(1.8 / (box.max.y - box.min.y));
    const scaled = new THREE.Box3().setFromObject(model);
    model.position.y -= scaled.min.y;

    model.traverse((child) => {
      // Some bone names appear twice (an end bone under the real one); keep the first.
      if (child.isBone && !bones[stripRig(child.name)]) bones[stripRig(child.name)] = child;
    });

    // Characters can use a numbered rig prefix (Joe's bones are "mixamorig7Hips"),
    // while the clips use "mixamorigHips". Rename the clip tracks to match the model.
    let rigPrefix = "mixamorig";
    model.traverse((child) => {
      const match = child.isBone && child.name.match(/^(mixamorig\d*:?)Hips$/);
      if (match) rigPrefix = match[1];
    });

    // Clips made on another character (Remy) have that rig's hip height. Scale their
    // hip positions so his standing hip height matches this model's. Clips made on
    // Joe himself (same rig prefix) are used as they are.
    const hipsBone = model.getObjectByName(`${rigPrefix}Hips`);
    const hipsOf = (clip) => clip?.tracks.find((t) => /Hips\.position$/.test(t.name));
    const idleHips = hipsOf(clips[FIRST_CLIPS.indexOf("idle")]);
    const remyScale = hipsBone && idleHips && idleHips.values[1] ? hipsBone.position.y / idleHips.values[1] : 1;
    // Metres per rig unit, to turn a clip's travel into page speed.
    const metresPerUnit = hipsBone ? hipsBone.getWorldPosition(new THREE.Vector3()).y / hipsBone.position.y : 0.01;
    metresPerUnitAll = metresPerUnit;

    mixer = new THREE.AnimationMixer(model);
    const addClip = (key, source) => {
      if (!source) return;
      const hips = hipsOf(source);
      const madeOnModel = hips && hips.name.startsWith(`${rigPrefix}Hips`);
      for (const track of source.tracks) track.name = track.name.replace(/^mixamorig\d*:?/, rigPrefix);
      if (hips && !madeOnModel) for (let k = 0; k < hips.values.length; k++) hips.values[k] *= remyScale;

      if (hips && (key === "falling" || key === "fallPool" || key === "fallFlat" || key === "hardLanding")) {
        // The page moves him while he falls, so the clips stay in place: the pool dive
        // keeps its tumble but not its drop or its travel.
        const v = hips.values;
        const standY = hipsBone ? hipsBone.position.y : v[1];
        for (let k = 0; k < v.length; k += 3) {
          v[k] = v[0];
          v[k + 1] = key === "fallPool" ? standY : v[k + 1];
          v[k + 2] = v[2];
        }
      }
      if (hips && (key === "walk" || key === "run" || key === "jump" || key === "jumpDown" || key === "vault" || key === "bow" || key in CLIMB_CLIPS)) {
        // These clips travel. Keep him in place; the page path moves him instead.
        const v = hips.values;
        const n = v.length / 3;
        if (key === "walk" || key === "run") {
          // Match page speed to the stride so the feet do not slide.
          const travel = Math.hypot(v[3 * n - 3] - v[0], v[3 * n - 1] - v[2]);
          const speed = (travel / source.duration) * metresPerUnit * PX_PER_M;
          if (key === "walk" && speed > 60 * SIZE) MOVE.walk = THREE.MathUtils.clamp(speed, 150 * SIZE, 320 * SIZE);
          if (key === "run" && speed > 200 * SIZE) MOVE.run = THREE.MathUtils.clamp(speed, 380 * SIZE, 700 * SIZE);
        }
        const standY = hipsBone ? hipsBone.position.y : v[1];
        const times = hips.times;
        if (key === "jump") fitJump(times, v, standY);
        if (key === "jumpDown") fitJumpDown(times, v);
        if (key in CLIMB_CLIPS) {
          // Keep the clip's own rise (or drop) so the page can move him by exactly that
          // much: his hands then stay put on the page while he pulls or lowers himself.
          clipRise[key] = {
            times: Float32Array.from(times),
            px: Float32Array.from({ length: n }, (_, k) => (v[3 * k + 1] - v[1]) * metresPerUnit * PX_PER_M),
            duration: source.duration,
          };
        }
        // Climbing clips are held at standing hip height (the old wall climb at its
        // first frame); the page path does the rising and lowering.
        const holdY = key === "climb" ? v[1] : standY;
        for (let k = 0; k < v.length; k += 3) {
          v[k] = v[0];
          v[k + 2] = v[2];
          if (key in CLIMB_CLIPS) v[k + 1] = holdY;
        }
      }
      if (key === "sit" && hips) sitHipPx = hips.values[1] * metresPerUnit * PX_PER_M;
      if (key === "sitRub" && hips) sitRubHipPx = hips.values[1] * metresPerUnit * PX_PER_M;
      actions[key] = mixer.clipAction(source);
      if (key === "climb") Object.assign(climbRise, clipRise.climb);
      if (["jump", "vault", "bow", "fallPool", "fallFlat", "hardLanding", "kick"].includes(key)) {
        actions[key].setLoop(THREE.LoopOnce);
        actions[key].clampWhenFinished = true;
      }
    };
    FIRST_CLIPS.forEach((key, i) => addClip(key, clips[i]));
    playAction("idle");

    actor.add(model);
    presenterModel = model;
    presenterReady = true;

    // The rest, one at a time, each parsed when the page is idle.
    (async () => {
      const idle = () => new Promise((r) => (window.requestIdleCallback ? requestIdleCallback(r, { timeout: 500 }) : setTimeout(r, 30)));
      for (const key of LATER_CLIPS) {
        const clip = await loadClip(key);
        await idle();
        addClip(key, clip);
      }
    })();
  })
  .catch((error) => console.warn("Presenter model failed to load.", error));

// Turn one bone so its child points at the target, blended by weight.
function aimBone(bone, child, target, weight) {
  const base = bone.quaternion.clone();
  const bonePos = bone.getWorldPosition(new THREE.Vector3());
  const childPos = child.getWorldPosition(new THREE.Vector3());
  const current = childPos.sub(bonePos).normalize();
  const wanted = target.clone().sub(bonePos).normalize();
  const worldQ = bone.getWorldQuaternion(new THREE.Quaternion());
  const aimedWorld = new THREE.Quaternion().setFromUnitVectors(current, wanted).multiply(worldQ);
  const parentQ = bone.parent.getWorldQuaternion(new THREE.Quaternion());
  const aimedLocal = parentQ.invert().multiply(aimedWorld);
  bone.quaternion.copy(base).slerp(aimedLocal, weight);
}

function armFor(right) {
  const side = right ? "Right" : "Left";
  const arm = { upper: bones[`${side}Arm`], fore: bones[`${side}ForeArm`], hand: bones[`${side}Hand`] };
  return arm.upper && arm.fore && arm.hand ? arm : null;
}

// ---- Presenter controller ------------------------------------------------
// The page is his playground. The top edges of headings, paragraphs, buttons, tiles,
// cards and the sidebar are surfaces he can stand on. He finds a route over them to
// wherever he is going: walks along a surface, jumps down off its edge, hops short
// gaps, vaults up onto low surfaces and climbs up the side of high ones. Standing on
// something, he rides along with it as the page scrolls. He drops in from above for
// his entrance from the top of the page.
const MOVE = { walk: 200, run: 520, climb: 190 }; // pixels per second
const CLIMB_RATE = 1.5; // climb clip speed
const BOW_SPEED = 1.15; // bow clip speed
const ACTION_FOR = {
  idle: "idle",
  wait: "idle",
  walk: "walk",
  run: "run",
  climb: "climb",
  descend: "climb",
  mantle: "idle",
  vault: "vault",
  jump: "jump",
  land: "jump",
  jumpDown: "jumpDown",
  landDown: "jumpDown",
  point2: "point2",
  sit: "sit",
  sitRub: "sitRub",
  kneel: "kneel",
  bow: "bow",
  held: "falling",
  fallLoop: "falling",
  fallPool: "fallPool",
  flat: "fallFlat",
  getup: "hardLanding",
  wave: "wave",
  talk: "talk",
  kick: "kick",
};
// Seated hip height in pixels (set from the sit clip when it loads).
let sitHipPx = 88;
let sitRubHipPx = 0; // the other seated pose holds his hips at its own height
let seatOff = 0; // eased seated draw offset
let flatOff = 0; // eased lying-flat draw offset
const STANDABLE = [
  "h1",
  "h2",
  "h3",
  ".lede",
  ".status",
  ".btn",
  ".stats li",
  ".card",
  ".split p",
  ".section-lede",
  ".contact p",
  ".sidenav",
  ".statement",
  ".node",
  ".tile",
  ".portrait-frame",
].join(", ");
const HEADROOM = 240 * SIZE; // a surface higher than this leaves his head off the screen
const NUDGE_LINES = {
  Top: "Back to the top, right here",
  About: "Want to know who I am? Click here",
  Projects: "The good stuff: my projects",
  Tools: "The tools I use every day",
  Experience: "Where I've worked. Take a look",
  Contact: "Say hi. It's one click",
};

const heading = document.getElementById("hero-title");
const floorY = () => window.innerHeight - 10;
const hero = {
  x: 0,
  y: 0,
  on: null, // the element he stands on; null is the bottom of the screen
  goal: null, // { on, el, act, x } where he is going and what he does there
  leg: null, // the current step of the route
  phase: "rest", // rest, walk, drop, fall, flat, getup, jump, land, vault, climb, mantle, ...
  mode: "idle",
  face: 1,
  speed: 0,
  move: null, // timing for jumps, vaults, climbs
  landUntil: 0,
  restSince: performance.now(),
  started: false,
  intro: true, // drops in onto the first heading and sits there
  lastManual: 0,
  lastActive: performance.now(), // last time the visitor scrolled or clicked
  nudge: null, // idle nudge: goes to the sidebar and points at its links
  nudgeAgainAt: 0,
  pointAt: null, // the sidebar link he is pointing at
  dropTo: null, // the heading he is about to drop onto
  clipT: 0, // jump clip time, played by hand
};
let lastScrollAt = 0;
// The last time the visitor scrolled or moved the pointer. Left alone, he stays put
// until this is STAY_MS old.
let lastUserMove = 0;
const STAY_MS = 10000;
window.addEventListener("pointermove", () => (lastUserMove = performance.now()), { passive: true });
window.addEventListener("scroll", () => (lastUserMove = performance.now()), { passive: true });
let lastScrollY = window.scrollY;
let scrollDir = 0; // 1 scrolling down the page, -1 scrolling up
const scrolling = (dir, now) => scrollDir === dir && now - lastScrollAt < 1200;

// While you scroll up he climbs up to the next thing above him; while you scroll down
// he climbs down to the next thing below.
function followScroll(now, support) {
  // Right after a click he stays where he was sent, unless you scroll after it.
  if (hero.intro || hero.nudge || hero.tour || !support || (now - hero.lastManual < 3000 && lastScrollAt < hero.lastManual + 400)) return;
  if (hero.goal && hero.goal.on !== hero.on) return; // already on his way somewhere
  const H = window.innerHeight;
  if (scrolling(-1, now) && support.top > H * 0.6) {
    let best = null;
    for (const { el, s } of visibleSurfaces()) {
      if (el === hero.on || el.matches(".sidenav") || s.top > hero.y - 70 * SIZE) continue;
      const off = Math.max(0, s.left + 30 - hero.x, hero.x - (s.right - 30));
      if (off > 320) continue;
      if (!best || s.top - off * 0.5 > best.score) best = { el, score: s.top - off * 0.5 };
    }
    if (best) goTo(best.el, actFor(best.el));
  } else if (scrolling(1, now) && hero.on && support.top < H * 0.42) {
    const c = catchSurface(hero.x, hero.y);
    if (c.to !== hero.on) hero.goal = { on: c.to, el: c.to, act: c.to ? actFor(c.to) : "idle", x: c.to ? null : c.landX };
  }
}

// Up to a higher surface: a short climb onto a ledge, a free-hanging pull-up, or for a
// tall one, hand over hand up the page.
function startClimbUp(leg, now) {
  const ts = surfaceOf(leg.to);
  const rise = ts ? hero.y - ts.top : 0;
  hero.face = leg.landX > hero.x ? 1 : -1;
  let key = null;
  if (clipRise.climbing && rise <= 300 && (rise < 200 || !clipRise.freehang || Math.random() < 0.5)) key = "climbing";
  else if (clipRise.freehang && rise <= 480) key = "freehang";
  if (key && ts) startClipMove(key, leg, ts);
  else {
    hero.phase = "climb";
    hero.clipKey = "climb";
    hero.move = { ct: 0, below: ts ? hero.y - ts.top : 0 };
  }
}

// Down to a lower surface: lowers himself off the ledge, or for a long way, climbs
// down the page hand over hand.
function startClimbDown(leg, now) {
  const below = surfaceOf(leg.to) || surfaceOf(null);
  const drop = below.top - hero.y;
  hero.face = leg.landX > hero.x ? 1 : -1;
  if (clipRise.climbDown && drop <= 240) {
    startClipMove("climbDown", leg, below);
    return;
  }
  hero.phase = "descend";
  hero.clipKey = clipRise.climbDownWall ? "climbDownWall" : "climb";
  hero.move = { ct: 0, start: hero.y - below.top, x0: hero.x };
}

// A one-off climbing clip, stretched over the real height from here to the surface.
function startClipMove(key, leg, ts) {
  const r = clipRise[key];
  const t0 = CLIMB_CLIPS[key].start || 0;
  hero.phase = "clipmove";
  hero.clipKey = key;
  hero.move = { key, t: t0, t1: r.duration, p0: riseAt(key, t0), p1: riseAt(key, r.duration), off: hero.y - ts.top, x0: hero.x };
  if (key === "climbDown") {
    // Both fists on the edge he lowers himself from, pulling the page down with him.
    grabPage(hero.x - 16, hero.y, "edge");
    grabPage(hero.x + 16, hero.y, "edge");
  }
}

// Drops him in from above onto a heading: his entrance, and after a jump to a section
// from the menu or sidebar. If he is on screen, he first falls off the bottom while
// the page scrolls there, then comes down from the top: Falling, Fall Flat on the
// heading, and Hard Landing to get up.
function dropIn(el, now, act = "sit") {
  hero.dropAct = act;
  // Going up the page (the section is above the screen): he climbs up from below
  // instead of falling in from the top.
  hero.dropUp = !!(el && hero.started && el.getBoundingClientRect().bottom < 0);
  const onScreen = presenterModel && hero.started && hero.y > -40 && hero.y < window.innerHeight + 40;
  if (hero.phase === "fall" || hero.phase === "drop") {
    hero.dropTo = el; // already on his way down: aim for the new heading
  } else if (onScreen) {
    // He rides along with the page as it scrolls: off the top going down the page (then
    // drops in from above onto the heading), off the bottom going up (then climbs up).
    hero.phase = "drop";
    hero.move = { ride: hero.y, scroll0: window.scrollY };
    hero.dropTo = el;
  } else {
    hero.phase = "drop";
    hero.move = {};
    hero.on = null;
    hero.dropTo = el;
  }
  hero.goal = null;
  hero.leg = null;
  hero.intro = true;
}

// Where he can land falling from (x, y): the nearest surface below, preferring one
// right under him.
function catchSurface(x, y) {
  let best = { to: null, landX: THREE.MathUtils.clamp(x, 30, window.innerWidth - 30) };
  let bestScore = floorY() - y + 160;
  for (const { el, s } of visibleSurfaces()) {
    if (s.top < y + 6 || el.matches(".sidenav")) continue;
    const off = Math.max(0, s.left + 12 - x, x - (s.right - 12));
    if (off > 320) continue;
    const score = s.top - y + off * 1.6;
    if (score < bestScore) {
      bestScore = score;
      best = { to: el, landX: clampInto(x, s) };
    }
  }
  return best;
}

// His footing scrolled away mid-move: jump down onto whatever is below.
function bail(now) {
  const c = catchSurface(hero.x, Math.max(hero.y, HEADROOM - 60));
  if (hero.goal && hero.goal.on === hero.on) hero.goal = null;
  hero.leg = { to: c.to, kind: "jump", baseX: hero.x, landX: c.landX };
  startJump(hero.leg, now, true);
}

const aimTarget = new THREE.Vector3();
let aimArm = null;
let aimWanted = 0;
let aimWeight = 0;
let lastTime = 0;

// ---- Surfaces ----
// The walkable top edge of an element, in viewport pixels. For text it is the top of
// the first line's capitals, spanning only the words on that line.
function surfaceOf(el) {
  if (!el) return { left: 0, right: window.innerWidth, top: floorY(), floor: true };
  if (!el.isConnected) return null;
  const r = el.getBoundingClientRect();
  if (r.width < 30 || r.height < 8) return null;
  if (el.matches("h1, h2, h3, p")) {
    const range = document.createRange();
    range.selectNodeContents(el);
    const rects = [...range.getClientRects()].filter((q) => q.width > 1);
    if (!rects.length) return null;
    const top = Math.min(...rects.map((q) => q.top));
    const line = rects.filter((q) => q.top < top + 4);
    const size = parseFloat(getComputedStyle(el).fontSize) || 16;
    return { left: Math.min(...line.map((q) => q.left)), right: Math.max(...line.map((q) => q.right)), top: top + size * 0.2 };
  }
  return { left: r.left, right: r.right, top: r.top };
}

// Surfaces on screen with room for him to stand.
function visibleSurfaces() {
  const H = window.innerHeight;
  const W = window.innerWidth;
  const list = [];
  for (const el of document.querySelectorAll(STANDABLE)) {
    const s = surfaceOf(el);
    if (s && s.top > HEADROOM && s.top < H - 40 && s.right > 20 && s.left < W - 20) list.push({ el, s });
  }
  return list;
}

// Whatever he lands on falling from (x, y): the highest surface below, or the bottom.
function landingAt(list, x, y) {
  let best = null;
  let bestTop = floorY();
  for (const { el, s } of list) {
    if (x >= s.left + 8 && x <= s.right - 8 && s.top > y + 6 && s.top < bestTop) {
      best = el;
      bestTop = s.top;
    }
  }
  return best;
}

function clampInto(x, s) {
  const W = window.innerWidth;
  return s.floor ? THREE.MathUtils.clamp(x, 30, W - 30) : THREE.MathUtils.clamp(x, s.left + 10, s.right - 10);
}

// Every move he can make from surface a: down off either edge, a hop across a short
// gap, a vault up onto a low surface, or a climb up the side of a high one.
function legsFrom(a, as, list, surf) {
  const W = window.innerWidth;
  const legs = [];
  const isFloor = a === null;
  const minX = isFloor ? 20 : as.left + 6;
  const maxX = isFloor ? W - 20 : as.right - 6;
  if (!isFloor) {
    for (const dir of [-1, 1]) {
      const baseX = dir < 0 ? minX : maxX;
      const landX = THREE.MathUtils.clamp(baseX + dir * 36, 20, W - 20);
      const to = landingAt(list, landX, as.top);
      const ts = surf.get(to);
      if (ts) legs.push({ to, kind: "jump", baseX, landX: clampInto(landX, ts), cost: 0.6 + (ts.top - as.top) / 900 });
    }
  }
  for (const { el: to, s: bs } of list) {
    if (to === a) continue;
    const dy = bs.top - as.top;
    if (dy < -8) {
      const rise = -dy;
      if (!isFloor && rise > 420) continue;
      const vault = rise <= 110;
      for (const side of [-1, 1]) {
        // A climb goes up the page in front of the content, just inside its edge; a
        // vault starts just outside it.
        let baseX = side < 0 ? bs.left - 14 : bs.right + 14;
        if (!vault) {
          const inside = side < 0 ? bs.left + 30 : bs.right - 30;
          if (inside >= minX && inside <= maxX && inside > 40 && inside < W - 40) baseX = inside;
        }
        if (baseX < minX || baseX > maxX) continue;
        const landX = vault ? (side < 0 ? bs.left + 22 : bs.right - 22) : baseX;
        legs.push({ to, kind: vault ? "vault" : "climb", baseX, landX, cost: vault ? 0.7 : 0.4 + rise / MOVE.climb });
      }
    } else if (Math.abs(dy) <= 8 && !isFloor) {
      const gapRight = bs.left - as.right;
      const gapLeft = as.left - bs.right;
      if (gapRight > -4 && gapRight <= 150) legs.push({ to, kind: "jump", baseX: maxX, landX: bs.left + 16, cost: 0.6 });
      else if (gapLeft > -4 && gapLeft <= 150) legs.push({ to, kind: "jump", baseX: minX, landX: bs.right - 16, cost: 0.6 });
    }
  }
  return legs;
}

// Cheapest route from where he stands to the goal surface. Returns the first step,
// null when he is already on it, or undefined when there is no way there.
function firstLegTo(goalOn) {
  const list = visibleSurfaces();
  const surf = new Map([[null, surfaceOf(null)]]);
  for (const { el, s } of list) surf.set(el, s);
  for (const el of [hero.on, goalOn]) {
    if (el && !surf.has(el)) {
      const s = surfaceOf(el);
      if (s) {
        surf.set(el, s);
        list.push({ el, s });
      }
    }
  }
  if (!surf.has(goalOn) || !surf.has(hero.on)) return undefined;
  const start = hero.on;
  if (start === goalOn) return null;
  // The goal's top is scrolled above his reach (a climb there would bail at once):
  // wait for it to come back instead of looping climb, bail, climb.
  const gTop = surf.get(goalOn).top;
  if (goalOn && (gTop < HEADROOM - 40 || gTop > window.innerHeight - 14)) return false;
  const best = new Map([[start, { cost: 0, x: hero.x, prev: undefined, leg: null }]]);
  const open = [start];
  const done = new Set();
  while (open.length) {
    open.sort((p, q) => best.get(p).cost - best.get(q).cost);
    const a = open.shift();
    if (done.has(a)) continue;
    done.add(a);
    if (a === goalOn) break;
    const here = best.get(a);
    for (const leg of legsFrom(a, surf.get(a), list, surf)) {
      const cost = here.cost + Math.abs(here.x - leg.baseX) / MOVE.walk + leg.cost;
      const prior = best.get(leg.to);
      if (!prior || cost < prior.cost) {
        best.set(leg.to, { cost, x: leg.landX, prev: a, leg });
        if (!done.has(leg.to)) open.push(leg.to);
      }
    }
  }
  if (!best.has(goalOn)) return undefined;
  let node = goalOn;
  let first = null;
  while (node !== start) {
    const b = best.get(node);
    first = b.leg;
    node = b.prev;
  }
  return first;
}

// Where on the goal surface he ends up.
function goalX(goal, s) {
  if (goal.act === "sit") return clampInto(goal.x != null ? goal.x : s.right - 26, s);
  if (goal.act === "nudge") return Math.max(s.left + 4, Math.min((s.left + s.right) / 2, window.innerWidth - 48));
  if (goal.x != null) return clampInto(goal.x, s);
  if (goal.el) {
    const r = goal.el.getBoundingClientRect();
    return clampInto(r.left + r.width / 2, s);
  }
  return clampInto(hero.x, s);
}

function actFor(el) {
  if (el.matches("h1, h2")) return "sit";
  if (el.matches(".btn, .card, .tile, .stats li, h3")) return "kneel";
  return "idle";
}

function goTo(el, act) {
  hero.goal = { on: el, el, act };
  if (hero.phase === "walk") hero.phase = "rest"; // re-plan at once
}

function toStage(px, py) {
  return new THREE.Vector3((px - window.innerWidth / 2) / PX_PER_M, (window.innerHeight / 2 - py) / PX_PER_M, 0.2);
}

function say(text) {
  bubble.textContent = text;
  bubble.classList.add("show");
}

function hush() {
  bubble.classList.remove("show");
}

// On a first visit, once he has landed, he says what he can do.
function firstHint(now) {
  try {
    if (localStorage.getItem("joe-hint")) return;
    localStorage.setItem("joe-hint", "1");
  } catch {
    return;
  }
  hero.hintUntil = now + 5500;
  say(matchMedia("(hover: none)").matches ? "Hi! Tap anywhere and I'll go sit there" : "Hi! Click anywhere and I'll go sit there. Or drag me");
}

// The sidebar link he is pointing at lights up.
function highlight(el) {
  document.querySelectorAll(".sidenav a.nudge-target").forEach((a) => a.classList.remove("nudge-target"));
  if (el) el.classList.add("nudge-target");
}

function endNudge(now) {
  highlight(null);
  hush();
  hero.nudge = null;
  hero.pointAt = null;
  hero.nudgeAgainAt = now + 40000;
  hero.restSince = now - 2500; // moves on soon after
  if (hero.goal && (hero.goal.act === "nudge" || hero.goal.act === "nudgeFloor")) hero.goal = null;
}

// ---- Poking and dragging him ----
// Click him a few times in a row and he loses his footing and falls off the screen;
// grab him and drag, and he dangles from the pointer until you let go and he dives
// off the bottom. Either way he climbs back up from the bottom of the screen.
const GRAVITY = 2600; // pixels per second squared
// Fall Flat: from mid-fall (already tipping forward) to lying still on the ground.
// His legs kick up after the impact and only settle flat at about 2.2 s, so the clip
// plays that far (a little faster than real time) before he gets up.
const FLAT = { from: 0.82, end: 2.25, speed: 1.25, sink: 16 * SIZE };
// Hard Landing, used to get up: from its deep crouch (one hand on the ground) to
// standing.
const GETUP = { from: 0.4, end: 1.7 };
const POKES_TO_FALL = 4;
const POKE_WINDOW = 2500; // ms
let heroDragged = false;
let grab = null;
const boneSpot = new THREE.Vector3();

// His outline on screen, from his bones.
function heroRect() {
  if (!presenterModel) return null;
  actor.updateMatrixWorld(true);
  const W = window.innerWidth;
  const H = window.innerHeight;
  let l = Infinity, r = -Infinity, t = Infinity, b = -Infinity;
  for (const name of ["Head", "Hips", "LeftHand", "RightHand", "LeftFoot", "RightFoot", "LeftShoulder", "RightShoulder"]) {
    if (!bones[name]) continue;
    bones[name].getWorldPosition(boneSpot);
    const x = W / 2 + boneSpot.x * PX_PER_M;
    const y = H / 2 - boneSpot.y * PX_PER_M;
    l = Math.min(l, x);
    r = Math.max(r, x);
    t = Math.min(t, y);
    b = Math.max(b, y);
  }
  return l < r ? { left: l - 26, right: r + 26, top: t - 34, bottom: b + 14 } : null;
}

const onHero = (x, y) => {
  const r = heroRect();
  return !!r && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
};
const busy = () => ["drop", "fall", "gone", "held"].includes(hero.phase);

function startFall(key, vx, vy, now) {
  hero.prevOn = hero.on && hero.on.isConnected ? hero.on : hero.prevOn;
  hero.phase = "fall";
  hero.on = null;
  hero.leg = null;
  hero.goal = null;
  hero.intro = false;
  hero.dropTo = null;
  hero.speed = 0;
  if (hero.nudge) endNudge(now);
  if (Math.abs(vx) > 30) hero.face = Math.sign(vx);
  hero.move = { key, vx, vy, fresh: true };
}

// Back from below the bottom edge, climbing, then on to where he was before.
function comeBack(now) {
  const W = window.innerWidth;
  hero.x = THREE.MathUtils.clamp(hero.x, 70, W - 90);
  hero.y = floorY() + 250;
  hero.on = null;
  hero.leg = { to: null, kind: "climb", baseX: hero.x, landX: hero.x };
  hero.lastManual = now;
  hero.restSince = now;
  const back = hero.prevOn && hero.prevOn.isConnected && surfaceOf(hero.prevOn);
  hero.goal = back && back.top > HEADROOM - 40 && back.top < window.innerHeight - 40 ? { on: hero.prevOn, el: hero.prevOn, act: "sit" } : null;
  startClimbUp(hero.leg, now);
}

// A click on him: counts the pokes; enough in a row and he falls.
function pokeHero(event) {
  if (!presenterReady || busy() || !onHero(event.clientX, event.clientY)) return false;
  const now = performance.now();
  hero.lastManual = now;
  hero.pokes = (hero.pokes || []).filter((t) => now - t < POKE_WINDOW);
  hero.pokes.push(now);
  if (hero.pokes.length >= POKES_TO_FALL) {
    hero.pokes = [];
    startFall("falling", (Math.random() < 0.5 ? -1 : 1) * 120, -650, now); // a startled hop, then down
  }
  return true;
}

window.addEventListener("pointerdown", (event) => {
  if (!joeOn) return;
  if (event.button !== 0 || !presenterReady || busy() || !onHero(event.clientX, event.clientY)) return;
  event.preventDefault(); // no text selection while dragging him
  grab = { x: event.clientX, y: event.clientY, dx: hero.x - event.clientX, dy: hero.y - event.clientY, held: false, px: event.clientX, py: event.clientY, t: performance.now(), vx: 0, vy: 0 };
});

window.addEventListener("pointermove", (event) => {
  if (!grab) {
    // Show that he can be picked up.
    if (joeOn && presenterReady && !busy() && event.pointerType === "mouse") {
      const over = onHero(event.clientX, event.clientY);
      if (over !== hero.hover) {
        hero.hover = over;
        document.body.style.cursor = over ? "grab" : "";
      }
    }
    return;
  }
  const now = performance.now();
  if (!grab.held && Math.hypot(event.clientX - grab.x, event.clientY - grab.y) > 6) {
    grab.held = true;
    hero.prevOn = hero.on && hero.on.isConnected ? hero.on : hero.prevOn;
    hero.phase = "held";
    hero.on = null;
    hero.leg = null;
    hero.goal = null;
    hero.intro = false;
    if (hero.nudge) endNudge(now);
    document.body.style.cursor = "grabbing";
  }
  if (!grab.held) return;
  hero.holdX = event.clientX + grab.dx;
  hero.holdY = event.clientY + grab.dy;
  // How fast he is being swung, for the throw when you let go.
  const dt = Math.max(0.008, (now - grab.t) / 1000);
  grab.vx = grab.vx * 0.6 + ((event.clientX - grab.px) / dt) * 0.4;
  grab.vy = grab.vy * 0.6 + ((event.clientY - grab.py) / dt) * 0.4;
  grab.px = event.clientX;
  grab.py = event.clientY;
  grab.t = now;
});

// On a touch screen, a finger on him picks him up instead of scrolling the page (and a
// tap on him still counts as a poke, since the browser then sends no click).
window.addEventListener(
  "touchstart",
  (event) => {
    const t = event.touches[0];
    if (event.touches.length === 1 && joeOn && presenterReady && !busy() && onHero(t.clientX, t.clientY)) event.preventDefault();
  },
  { passive: false }
);

function releaseHero(event) {
  if (!grab) return;
  if (!grab.held && event.type === "pointerup" && event.pointerType !== "mouse") pokeHero(event);
  if (grab.held) {
    heroDragged = true;
    setTimeout(() => (heroDragged = false), 0); // only swallow the click this release makes
    const now = performance.now();
    startFall("fallPool", THREE.MathUtils.clamp(grab.vx * 0.35, -500, 500), THREE.MathUtils.clamp(grab.vy * 0.4, -700, 500), now);
    document.body.style.cursor = "";
    hero.hover = false;
  }
  grab = null;
}
window.addEventListener("pointerup", releaseHero);
window.addEventListener("pointercancel", releaseHero); // the browser took the gesture over: let go of him too

// Clicking sends him there: onto the thing you clicked, or onto whatever surface is
// under the spot you clicked.
window.addEventListener("click", (event) => {
  if (!joeOn) return;
  if (heroDragged) {
    heroDragged = false; // the end of dragging him, not a click
    return;
  }
  if (pokeHero(event)) return;
  if (dragDistance > 6) return; // a drag, not a click
  // A link to a section of the page: once it has scrolled there, he drops in onto that
  // section's heading.
  const jump = event.target.closest('a[href^="#"]');
  if (jump) {
    const id = jump.getAttribute("href").slice(1);
    const section = id && document.getElementById(id);
    const target = section && section.querySelector("h1, h2");
    if (target) {
      const now = performance.now();
      hero.lastManual = now;
      hero.lastActive = now;
      if (hero.nudge) endNudge(now);
      lastScrollAt = now; // wait for the scroll that is about to start
      if (hero.phase === "play") endPlay(now);
      // The section is already on screen (its own link, or one a short scroll away):
      // no fall, he just goes over to its heading and sits there.
      const shift = section.getBoundingClientRect().top - (parseFloat(getComputedStyle(section).scrollMarginTop) || 0);
      if (hero.started && !busy() && Math.abs(shift) < window.innerHeight * 0.4) {
        hero.intro = false;
        if (hero.on !== target) goTo(target, "sit");
        return;
      }
      dropIn(target, now);
    }
    return;
  }
  if (event.target.closest(".sidenav, .nav, .nudge-bubble")) return;
  const now = performance.now();
  if (hero.phase === "play") endPlay(now);
  hero.lastManual = now;
  hero.lastActive = now;
  hero.intro = false;
  if (hero.nudge) endNudge(now);
  // Wherever you click, he goes there and sits down.
  const el = event.target.closest(STANDABLE);
  if (el && surfaceOf(el)) {
    goTo(el, "sit");
    hero.goal.x = THREE.MathUtils.clamp(event.clientX, surfaceOf(el).left + 30, surfaceOf(el).right - 30);
  } else {
    const on = landingAt(visibleSurfaces(), event.clientX, event.clientY - 40);
    hero.goal = { on, el: null, act: "sit", x: event.clientX };
    if (hero.phase === "walk") hero.phase = "rest";
  }
});

// Scrolling counts as activity and stops the nudge.
window.addEventListener(
  "scroll",
  () => {
    hero.lastActive = lastScrollAt = performance.now();
    const d = window.scrollY - lastScrollY;
    if (Math.abs(d) > 1) scrollDir = Math.sign(d);
    lastScrollY = window.scrollY;
    if (hero.nudge) endNudge(hero.lastActive);
  },
  { passive: true },
);

// When scrolling stops, he heads for the section heading that sits comfortably in
// view and sits on it.
const sectionIds = ["about", "platform", "work", "skills", "experience", "contact"];
let settleTimer = 0;
function pickSectionHeading() {
  if (hero.intro || hero.nudge || hero.tour || performance.now() - hero.lastManual < 5000) return;
  const H = window.innerHeight;
  const candidate = sectionIds
    .map((id) => document.querySelector(`#${id} h2`))
    .find((h) => {
      const s = h && surfaceOf(h);
      return s && s.top > HEADROOM + 20 && s.top < H * 0.7;
    });
  if (candidate && (!hero.goal || hero.goal.el !== candidate)) goTo(candidate, "sit");
}
window.addEventListener(
  "scroll",
  () => {
    clearTimeout(settleTimer);
    settleTimer = setTimeout(pickSectionHeading, 450);
  },
  { passive: true },
);

// Left alone, he wanders: onto a heading to sit, a card or button to look at, or back
// down to the bottom of the screen.
function wander(now) {
  const list = visibleSurfaces().filter(({ el }) => el !== hero.on && !el.matches(".sidenav"));
  const near = list.filter(({ s }) => Math.abs((s.left + s.right) / 2 - hero.x) < 700);
  const pool = near.length ? near : list;
  if (!pool.length || Math.random() < 0.2) {
    hero.goal = { on: null, el: null, act: "idle", x: 120 + Math.random() * (window.innerWidth - 240) };
    return;
  }
  // Headings are the favourite spot.
  const weighted = pool.flatMap((item) => (item.el.matches("h1, h2") ? [item, item, item] : [item]));
  const pick = weighted[Math.floor(Math.random() * weighted.length)];
  goTo(pick.el, actFor(pick.el));
}

// After 10 s without a scroll or click: he goes to the sidebar, climbs onto it, kneels
// and points at its links one by one, saying what each one is.
function updateNudge(dt, now) {
  if (!hero.nudge) {
    if (hero.intro || hero.tour || hero.phase !== "rest" || now - hero.lastActive < 10000 || now < hero.nudgeAgainAt) return;
    if (!document.body.classList.contains("scrolled")) return; // the side bar is out of sight until you scroll
    const side = document.querySelector(".sidenav");
    if (!side || side.getBoundingClientRect().width === 0) return;
    hero.nudge = { phase: "go", count: 0, timer: 0 };
    const s = surfaceOf(side);
    if (s && s.top > HEADROOM) {
      hero.goal = { on: side, el: side, act: "nudge" };
    } else {
      // Too little room above the sidebar: stand beside it and point up.
      hero.goal = { on: null, el: side, act: "nudgeFloor", x: side.getBoundingClientRect().left - 70 };
    }
    return;
  }
  const n = hero.nudge;
  if (n.phase !== "point") return;
  n.timer += dt;
  if (n.timer < 3.2) return;
  n.timer = 0;
  const links = [...document.querySelectorAll(".sidenav a")].filter((a) => a.offsetParent);
  if (n.count >= 3 || links.length === 0) {
    endNudge(now);
    return;
  }
  let pick = links[Math.floor(Math.random() * links.length)];
  if (pick === hero.pointAt) pick = links[(links.indexOf(pick) + 1) % links.length];
  hero.pointAt = pick;
  highlight(pick);
  n.count++;
  say(NUDGE_LINES[pick.getAttribute("aria-label")] || "Go on, click this");
}

// A jump: a short crouch and push-off, an arc through the air across the page, and a
// crouched landing. The clip is played in step with each part.
function startJump(leg, now, falling = false) {
  hero.y = Math.max(hero.y, -220); // far off the top: he drops back in from just above
  const ts = surfaceOf(leg.to) || surfaceOf(null);
  const drop = Math.max(0, ts.top - hero.y);
  hero.phase = "jump";
  hero.move = {
    t: 0,
    T: 0.34 + Math.sqrt(drop) / 52,
    y0: hero.y,
    x0: hero.x,
    hop: falling ? 0 : drop > 8 ? 22 : 40,
    windup: falling || !actions.jump ? 0 : (JUMP.peak - JUMP.pre) * 0.9,
  };
  hero.clipT = falling ? JUMP.peak : JUMP.pre;
  if (Math.abs(leg.landX - hero.x) > 2) hero.face = Math.sign(leg.landX - hero.x);
}

function startVault(leg) {
  hero.phase = "vault";
  hero.move = { t: 0, T: 0.85, y0: hero.y, x0: hero.x };
  if (Math.abs(leg.landX - hero.x) > 2) hero.face = Math.sign(leg.landX - hero.x);
  if (actions.vault) {
    actions.vault.timeScale = actions.vault.getClip().duration / 1.1;
    actions.vault.reset();
  }
}

// Lands on (or reaches) the next surface of the route.
function finishLeg(now) {
  hero.on = hero.leg ? hero.leg.to : hero.on;
  hero.leg = null;
  hero.restSince = now;
}

function updateHero(dt, now) {
  if (!presenterReady) return;
  const W = window.innerWidth;
  const H = window.innerHeight;

  // Entrance: he drops in onto the first heading.
  if (!hero.started) {
    hero.started = true;
    hero.x = W * 0.7;
    hero.y = -400;
    dropIn(heading, now);
  }

  updateNudge(dt, now);
  updateTour(dt, now);
  updatePlay(now);

  let mode = "idle";
  const support = surfaceOf(hero.on);

  switch (hero.phase) {
    case "play": {
      // Playing with what is around him (see updatePlay).
      const pl = hero.play;
      if (!pl || !support || (hero.on && (support.top < HEADROOM - 40 || support.top > H - 14))) {
        endPlay(now);
        break;
      }
      hero.y = support.top;
      pl.t += dt;
      if (pl.walkTo != null && Math.abs(pl.walkTo - hero.x) > 3) {
        // First over to the edge, next to what he will kick.
        const dx = pl.walkTo - hero.x;
        hero.face = Math.sign(dx);
        hero.x += Math.sign(dx) * Math.min(Math.abs(dx), MOVE.walk * 0.8 * dt);
        mode = "walk";
        pl.t = 0;
        break;
      }
      if (pl.kind === "kick") {
        mode = "kick";
        if (!pl.started) {
          pl.started = true;
          actions.kick.reset();
        }
        const d = actions.kick.getClip().duration;
        if (!pl.hit && pl.t > d * 0.42) {
          pl.hit = true;
          shove(pl.el, hero.face * 420, -60);
        }
        if (pl.t > d) endPlay(now);
        break;
      }
      // Tug or press: kneels at the edge, takes hold of the line or tile below and
      // pulls it up toward him (or presses it down), then lets it go.
      mode = "kneel";
      if (!pl.held && pl.t > 0.8) {
        pl.held = true;
        holdAt(pl.el, 0, pl.kind === "tug" ? -18 : 14);
      }
      if (pl.held && !pl.let && pl.t > (pl.kind === "tug" ? 2.1 : 1.7)) {
        pl.let = true;
        release(pl.el);
        shove(pl.el, 0, pl.kind === "tug" ? 160 : -140);
      }
      if (pl.t > 3.2) endPlay(now);
      break;
    }
    case "drop": {
      // Out of sight above the screen until the page stops scrolling, then he falls
      // onto the heading (or, if it sits badly, the first thing of its section that
      // sits well on screen; failing that, the bottom).
      const riding = hero.move && hero.move.ride != null;
      if (riding) {
        // Moves with the page while it scrolls, standing as he was.
        mode = "idle";
        hero.y = hero.move.ride + (hero.move.scroll0 - window.scrollY);
      } else {
        mode = "fallLoop";
        hero.y = -400;
      }
      if (now - lastScrollAt < 300) break;
      if (riding && hero.y > 60 && hero.y < H + 40) {
        // The page didn't carry him off the screen: he stays on what is under him and
        // goes to the heading from there.
        const c = catchSurface(hero.x, hero.y - 8);
        hero.on = c.to;
        hero.y = (surfaceOf(c.to) || surfaceOf(null)).top;
        hero.phase = "rest";
        hero.restSince = now;
        hero.intro = false;
        hero.goal = hero.dropTo ? { on: hero.dropTo, el: hero.dropTo, act: hero.dropAct || "sit", bowed: true } : null;
        hero.dropTo = null;
        hero.dropUp = false;
        hero.move = null;
        break;
      }
      let el = hero.dropTo;
      let s = el && surfaceOf(el);
      if (!s || s.top < 150 || s.top > H - 120) {
        const section = el && el.closest("section, header");
        el = section && [...section.querySelectorAll(STANDABLE)].find((e) => {
          const a = surfaceOf(e);
          return a && a.top >= 180 && a.top <= H - 140 && a.right - a.left > 60;
        });
        s = el && surfaceOf(el);
      }
      if (!s) el = null;
      if (hero.dropUp) {
        // Up the page: climbs in from below the bottom edge, then on up onto the heading
        // and sits there.
        hero.dropUp = false;
        hero.dropTo = null;
        hero.x = s ? THREE.MathUtils.clamp(clampInto(s.right - 30, s), 60, W - 60) : THREE.MathUtils.clamp(hero.x, 60, W - 60);
        hero.y = floorY() + 250 * SIZE;
        hero.on = null;
        hero.intro = false;
        hero.restSince = now;
        hero.lastManual = now;
        hero.goal = el ? { on: el, el, act: hero.dropAct || "sit", bowed: true } : null;
        // One climb all the way from below the screen up the page onto the heading.
        hero.leg = { to: el, kind: "climb", baseX: hero.x, landX: hero.x };
        startClimbUp(hero.leg, now);
        break;
      }
      hero.x = s ? clampInto(Math.min(s.right - 40, s.left + (s.right - s.left) * 0.75), s) : THREE.MathUtils.clamp(hero.x, 60, W - 60);
      hero.y = -320 * SIZE;
      hero.face = hero.x > W / 2 ? -1 : 1;
      if (hero.tour && actions.jumpDown) {
        // On the tour he jumps down into the stop instead of falling, lands in a crouch
        // and stands up.
        hero.on = null;
        hero.leg = { to: el, kind: "jump", landX: hero.x };
        startJump(hero.leg, now, true);
        hero.move.down = true;
        hero.clipT = JUMP_DOWN.peak;
        hero.dropTo = null;
        break;
      }
      hero.phase = "fall";
      hero.move = { key: "falling", vx: 0, vy: 250, drop: true, target: el };
      hero.dropTo = null;
      break;
    }
    case "rest": {
      // Ride along with what he stands on; if it scrolls out of reach, get off it.
      // Sitting needs less room above him than standing.
      const sitsHere = hero.seated || (hero.goal && hero.goal.act === "sit" && hero.goal.on === hero.on);
      const minTop = sitsHere ? 130 : HEADROOM - 40;
      if (!support || (hero.on && (support.top < minTop || support.top > H - 14))) {
        if (support && support.top > H - 14) {
          hero.on = null; // it went below the screen: he is on the bottom now
          hero.y = floorY();
          if (hero.goal && hero.goal.on === null) hero.goal = null;
          followScroll(now, surfaceOf(null)); // scrolling up: climb to what is above
        } else {
          // It scrolled up out of reach: he climbs down to the next thing below while
          // you scroll down, or jumps down to it.
          const c = catchSurface(hero.x, Math.max(hero.y, minTop));
          if (hero.goal && hero.goal.on === hero.on) hero.goal = null;
          hero.leg = { to: c.to, kind: "jump", baseX: hero.x, landX: c.landX };
          const ct = (surfaceOf(c.to) || surfaceOf(null)).top;
          if (support && support.top > 60 && scrolling(1, now) && ct - hero.y > 90 && (clipRise.climbDown || clipRise.climbDownWall)) {
            startClimbDown(hero.leg, now);
            mode = "descend";
          } else {
            startJump(hero.leg, now, support && support.top < -40);
            mode = "jump";
          }
          break;
        }
      } else {
        hero.y = support.top;
        followScroll(now, support);
      }

      const goal = hero.goal;
      const gs = goal ? surfaceOf(goal.on) : null;
      if (goal && !gs) hero.goal = null;

      if (hero.goal && hero.on === hero.goal.on) {
        const gx = goalX(hero.goal, gs);
        if (Math.abs(gx - hero.x) > 3) {
          hero.leg = { to: hero.on, kind: "none", baseX: gx, landX: gx };
          hero.phase = "walk";
          break;
        }
        // Arrived: do what he came for.
        hero.x = gx;
        const act = hero.goal.act;
        if ((act === "nudge" || act === "nudgeFloor") && hero.nudge && hero.nudge.phase === "go") {
          hero.nudge.phase = "point";
          hero.nudge.timer = 99; // point at the first link at once
        }
        // Before sitting down somewhere new, a quick formal bow to the visitor.
        // (Not again within 25 seconds, so a run of clicks doesn't turn into a run of bows.)
        if (act === "sit" && actions.bow && !hero.goal.bowed && now - (hero.lastBow || -1e9) > 25000) {
          hero.lastBow = now;
          hero.bowUntil = now + (actions.bow.getClip().duration / BOW_SPEED) * 1000 - 250;
        }
        if (act === "sit") hero.goal.bowed = true;
        if (act === "sit" && now < hero.bowUntil) mode = "bow";
        else if (act === "sit") mode = Math.floor(now / 9000) % 2 === 1 ? "sitRub" : "sit";
        else if (act === "kneel" || act === "nudge") mode = "kneel";
        else if (act === "nudgeFloor") mode = "point2";
        else mode = "idle";
      } else if (hero.goal) {
        const leg = firstLegTo(hero.goal.on);
        if (leg === undefined) {
          hero.goal = null; // no way there from here
        } else if (leg === false) {
          // Out of reach for now; give up if it stays that way.
          hero.goal.waitSince ??= now;
          if (now - hero.goal.waitSince > 4000) hero.goal = null;
        } else if (leg) {
          hero.leg = leg;
          hero.phase = "walk";
        }
      }

      // Left alone for a while, he finds something else to do.
      const resting = hero.phase === "rest";
      const sitting = mode === "sit" || mode === "sitRub" || mode === "bow";
      const calm = now - Math.max(hero.restSince, lastUserMove, hero.lastManual);
      if (resting && !hero.nudge && !hero.tour && !hero.intro && calm > (sitting ? STAY_MS : STAY_MS * 0.6)) {
        hero.restSince = now;
        wander(now);
      }
      break;
    }
    case "walk": {
      const leg = hero.leg;
      if (!leg || !support) {
        hero.phase = "rest";
        break;
      }
      if (hero.on && support.top < HEADROOM - 40) {
        bail(now);
        break;
      }
      hero.y = support.top;
      const dx = leg.baseX - hero.x;
      const cruise = Math.abs(dx) > 420 ? MOVE.run : MOVE.walk;
      const wanted = Math.min(cruise, 40 + Math.abs(dx) * 1.7); // eases in to a stop
      hero.speed += (wanted - hero.speed) * Math.min(1, dt * 2.6);
      hero.x += Math.sign(dx) * Math.min(Math.abs(dx), hero.speed * dt);
      if (Math.abs(dx) > 2) hero.face = Math.sign(dx);
      // Some slack between run and walk, so he doesn't flicker between them.
      hero.running = hero.running ? hero.speed > 260 : hero.speed > 340;
      mode = hero.running ? "run" : "walk";
      if (Math.abs(leg.baseX - hero.x) <= 3) {
        hero.x = leg.baseX;
        hero.speed = 0;
        const drop = (surfaceOf(leg.to) || surfaceOf(null)).top - hero.y;
        // Down: climbs down while you scroll down, and often on a long way down;
        // otherwise jumps.
        const climbDown = drop > 90 && (scrolling(1, now) || (drop > 170 && Math.random() < 0.6));
        if (leg.kind === "jump" && climbDown && (clipRise.climbDown || clipRise.climbDownWall || climbRise.px)) startClimbDown(leg, now);
        else if (leg.kind === "jump") startJump(leg, now);
        else if (leg.kind === "vault") startVault(leg);
        else if (leg.kind === "climb") startClimbUp(leg, now);
        else {
          hero.leg = null;
          hero.phase = "rest";
          hero.restSince = now;
        }
      }
      break;
    }
    case "jump": {
      const j = hero.move;
      let ts = surfaceOf(hero.leg && hero.leg.to);
      mode = "jump";
      j.t += dt;
      if (j.t < j.windup) {
        // Crouch and push off, riding along with the edge he stands on.
        if (support) hero.y = j.y0 = support.top;
        hero.clipT = JUMP.pre + (j.t / j.windup) * (JUMP.peak - JUMP.pre);
        break;
      }
      // Where he was heading scrolled away: aim for whatever is below now.
      if (hero.leg.to && (!ts || ts.top < HEADROOM - 40 || ts.top > H - 14)) {
        const c = catchSurface(hero.x, hero.y);
        hero.leg.to = c.to;
        hero.leg.landX = c.landX;
        Object.assign(j, { t: j.windup, y0: hero.y, x0: hero.x, hop: 0, T: 0.34 + Math.sqrt(Math.max(0, (surfaceOf(c.to) || surfaceOf(null)).top - hero.y)) / 52 });
        ts = surfaceOf(c.to);
      }
      ts = ts || surfaceOf(null);
      const p = Math.min(1, (j.t - j.windup) / j.T);
      const J = j.down ? JUMP_DOWN : JUMP;
      if (j.down) mode = "jumpDown";
      hero.clipT = J.peak + p * (J.land - J.peak);
      // Up a little, then falls under gravity, drifting toward where he lands.
      hero.y = j.y0 + (ts.top - j.y0) * p * p - j.hop * Math.sin(Math.PI * p);
      hero.x = j.x0 + (hero.leg.landX - j.x0) * p;
      if (p >= 1) {
        hero.y = ts.top;
        finishLeg(now);
        if (hero.on) shove(hero.on, 0, j.down ? 240 : hero.play && hero.play.kind === "stomp" ? 300 : 110);
        hero.phase = "land";
        hero.move = { t: 0, down: j.down };
        hero.clipT = J.land;
        if (j.down) mode = "landDown";
      }
      break;
    }
    case "land": {
      // Absorbs the landing in a crouch, then stands up into whatever comes next.
      if (support) hero.y = support.top;
      hero.move.t += dt;
      if (hero.move.down) {
        // Jumped down into a tour stop: rises out of the crouch at the clip's own pace,
        // then goes on to kneel there.
        mode = "landDown";
        hero.clipT = Math.min(JUMP_DOWN.end, JUMP_DOWN.land + hero.move.t);
        if (hero.clipT >= JUMP_DOWN.end) {
          hero.phase = "rest";
          hero.restSince = now;
          hero.lastManual = now;
          hero.intro = false;
          hero.goal = hero.on ? { on: hero.on, el: hero.on, act: hero.dropAct || "sit", bowed: true } : null;
          mode = "idle";
        }
        break;
      }
      mode = "land";
      hero.clipT = Math.min(JUMP.end, JUMP.land + hero.move.t * 1.15);
      if (!actions.jump || hero.move.t * 1.15 >= JUMP.end - JUMP.land) {
        hero.phase = "rest";
        hero.restSince = now;
        // Stomping on something: another hop, or done.
        if (hero.play && hero.play.kind === "stomp") {
          if (--hero.play.n > 0 && hero.on && support) stomp(now);
          else endPlay(now);
        }
      }
      break;
    }
    case "vault": {
      const v = hero.move;
      const ts = surfaceOf(hero.leg && hero.leg.to);
      if (!ts || ts.top < HEADROOM - 40) {
        bail(now);
        break;
      }
      v.t += dt;
      const p = Math.min(1, v.t / v.T);
      const ease = 1 - (1 - p) * (1 - p);
      hero.y = v.y0 + (ts.top - v.y0) * ease - 22 * Math.sin(Math.PI * p);
      hero.x = v.x0 + (hero.leg.landX - v.x0) * p;
      mode = "vault";
      if (p >= 1) {
        hero.y = ts.top;
        finishLeg(now);
        if (hero.on) shove(hero.on, 0, 80);
        hero.phase = "rest";
      }
      break;
    }
    case "climb": {
      // Up the side of the element, back to the viewer, then over the top.
      const ts = surfaceOf(hero.leg && hero.leg.to);
      if (!ts || ts.top < HEADROOM - 40) {
        bail(now);
        break;
      }
      const c = hero.move;
      c.ct += dt * CLIMB_RATE;
      // Rises exactly as much as the clip pulls him up, so his hands stay where they
      // grabbed the page.
      const dur = climbRise.duration;
      const perLoop = climbRise.px ? climbRise.px[climbRise.px.length - 1] : 0;
      const rise = perLoop > 20 ? Math.floor(c.ct / dur) * perLoop + climbRiseAt(c.ct % dur) : c.ct * MOVE.climb;
      hero.y = ts.top + c.below - rise;
      hero.clipT = dur ? c.ct % dur : 0;
      mode = "climb";
      if (hero.y <= ts.top + 6) {
        hero.phase = "mantle";
        hero.move = { t: 0, T: 0.45, x0: hero.x, y0: hero.y };
        grabPage(hero.x - 18, ts.top, "edge"); // both fists on the top edge
        grabPage(hero.x + 18, ts.top, "edge");
      }
      break;
    }
    case "descend": {
      // Climbing down the page: the climb clip played backwards, lowered exactly as
      // much as it would have risen, so each grip stays where the hand closed.
      const ts = surfaceOf(hero.leg && hero.leg.to) || (hero.leg && !hero.leg.to ? surfaceOf(null) : null);
      if (!ts || ts.top < HEADROOM - 40) {
        bail(now);
        break;
      }
      const c = hero.move;
      c.ct += dt * CLIMB_RATE;
      let lowered;
      if (hero.clipKey === "climbDownWall") {
        // Climbing Down Wall, played forwards.
        const r = clipRise.climbDownWall;
        const perLoop = -r.px[r.px.length - 1];
        lowered = Math.floor(c.ct / r.duration) * perLoop - riseAt("climbDownWall", c.ct % r.duration);
        hero.clipT = c.ct % r.duration;
      } else {
        // No climb-down clip: the climb clip played backwards.
        const dur = climbRise.duration;
        const perLoop = climbRise.px[climbRise.px.length - 1];
        const back = dur - (c.ct % dur);
        lowered = Math.floor(c.ct / dur) * perLoop + (perLoop - climbRiseAt(back));
        hero.clipT = back;
      }
      hero.y = ts.top + c.start + lowered;
      // Steps out over the edge in the first moments.
      hero.x = THREE.MathUtils.clamp(c.x0 + (hero.leg.landX - c.x0) * Math.min(1, c.ct / 0.35), 50, W - 50);
      mode = "descend";
      if (hero.y >= ts.top) {
        hero.y = ts.top;
        finishLeg(now);
        hero.phase = "rest";
      }
      break;
    }
    case "held": {
      // Dangling from the pointer, flailing.
      mode = "held";
      hero.x += (hero.holdX - hero.x) * Math.min(1, dt * 16);
      hero.y += (hero.holdY - hero.y) * Math.min(1, dt * 16);
      break;
    }
    case "fall": {
      // Off the screen under gravity: the pool dive after a drag, flailing after the pokes.
      const m = hero.move;
      const y0 = hero.y;
      m.vy += GRAVITY * dt;
      hero.y += m.vy * dt;
      // Dropped from a drag onto something below him (a line of text, a tile, the
      // photo): he hits it and falls flat on it. Nothing below: all the way down.
      if (hero.dropTo && hero.y > H + 60) {
        // Fell off on his way to a section: come back down from the top.
        hero.phase = "drop";
        break;
      }
      if ((m.key === "fallPool" || m.drop) && actions.fallFlat && m.vy > 0) {
        let hit = null;
        // Dropping in: only onto the heading he is aimed at (or the bottom).
        const list = m.drop ? [{ el: m.target, s: m.target ? surfaceOf(m.target) : surfaceOf(null) }] : visibleSurfaces();
        for (const { el, s } of list) {
          if (!s) continue;
          if (s.top < y0 - 2 || s.top > hero.y || hero.x < s.left + 10 || hero.x > s.right - 10) continue;
          if (!hit || s.top < hit.s.top) hit = { el, s };
        }
        if (hit) {
          hero.y = hit.s.top;
          hero.on = hit.el;
          if (hit.el) shove(hit.el, 0, 320); // what he lands on gives under him
          hero.phase = "flat";
          hero.clipT = FLAT.from;
          hero.move = { lie: 0, sitAfter: !!m.drop && !!hit.el };
          // The thud tugs the page where he hits it.
          grabPage(hero.x - 40, hit.s.top, "impact");
          grabPage(hero.x + 40, hit.s.top, "impact");
          mode = "flat";
          break;
        }
      }
      hero.x = THREE.MathUtils.clamp(hero.x + m.vx * dt, 40, W - 40);
      m.vx *= Math.exp(-dt * 1.5);
      mode = m.key === "fallPool" && actions.fallPool ? "fallPool" : "fallLoop";
      if (hero.y > H + 420) {
        hero.phase = "gone";
        hero.move = { t: 0 };
      }
      break;
    }
    case "flat": {
      // Hits the surface and goes down flat on it, lies there a moment, then gets up.
      const s = surfaceOf(hero.on);
      if (!s || s.top < 60 || s.top > H - 10) {
        // What he lies on scrolled away: he drops off it.
        hero.phase = "fall";
        hero.on = null;
        hero.move = { key: "falling", vx: 0, vy: 0 };
        mode = "fallLoop";
        break;
      }
      hero.y = s.top;
      mode = "flat";
      if (hero.clipT < FLAT.end) hero.clipT = Math.min(FLAT.end, hero.clipT + dt * FLAT.speed);
      else hero.move.lie += dt;
      if (hero.move.lie > 0.25 && actions.hardLanding) {
        // Pushes up into a crouch, then stands.
        hero.phase = "getup";
        hero.clipT = GETUP.from;
        mode = "getup";
      } else if (hero.move.lie > 0.25) {
        hero.intro = false;
        hero.phase = "rest";
        hero.restSince = now;
        hero.lastManual = now;
        hero.goal = null;
        mode = "idle"; // stands back up (a slow blend out of lying flat)
      }
      break;
    }
    case "getup": {
      const s = surfaceOf(hero.on);
      if (!s || s.top < 60 || s.top > H - 10) {
        hero.phase = "fall";
        hero.on = null;
        hero.move = { key: "falling", vx: 0, vy: 0 };
        mode = "fallLoop";
        break;
      }
      hero.y = s.top;
      mode = "getup";
      hero.clipT = Math.min(GETUP.end, hero.clipT + dt);
      if (hero.clipT >= GETUP.end) {
        hero.phase = "rest";
        hero.restSince = now;
        hero.lastManual = now;
        // Dropped in onto a heading: he sits down on it.
        hero.goal = hero.move.sitAfter && hero.on ? { on: hero.on, el: hero.on, act: hero.dropAct || "sit", bowed: true } : null;
        if (hero.intro) firstHint(now);
        hero.intro = false;
        mode = "idle";
      }
      break;
    }
    case "gone": {
      // A moment out of sight, then he climbs back up from the bottom of the screen.
      mode = "idle";
      hero.move.t += dt;
      if (hero.move.t > 0.9) comeBack(now);
      break;
    }
    case "clipmove": {
      // A one-off climb up or down: the page moves him by the same share of the way
      // as the clip has risen or dropped, so the clip and the page stay in step.
      const m = hero.move;
      const ts = surfaceOf(hero.leg && hero.leg.to) || (hero.leg && !hero.leg.to ? surfaceOf(null) : null);
      if (!ts || ts.top < 110) {
        bail(now);
        break;
      }
      m.t = Math.min(m.t1, m.t + dt * CLIMB_RATE * 0.9);
      const f = m.p1 === m.p0 ? 1 : (riseAt(m.key, m.t) - m.p0) / (m.p1 - m.p0);
      hero.y = ts.top + m.off * (1 - f);
      hero.x = m.x0 + (hero.leg.landX - m.x0) * THREE.MathUtils.clamp(f, 0, 1);
      hero.clipT = m.t;
      mode = "clipmove";
      if (m.t >= m.t1) {
        hero.y = ts.top;
        finishLeg(now);
        hero.phase = "rest";
      }
      break;
    }
    case "mantle": {
      const m = hero.move;
      const ts = surfaceOf(hero.leg && hero.leg.to);
      if (!ts || ts.top < HEADROOM - 40) {
        bail(now);
        break;
      }
      m.t += dt;
      const p = Math.min(1, m.t / m.T);
      hero.x = m.x0 + (hero.leg.landX - m.x0) * p;
      hero.y = m.y0 + (ts.top - m.y0) * p;
      mode = "mantle";
      if (p >= 1) {
        finishLeg(now);
        hero.phase = "rest";
      }
      break;
    }
  }
  // On the tour, with the optional clips: he waves hello, and talks at each stop once
  // he has tapped it.
  const tt = hero.tour;
  if (tt && hero.phase === "rest") {
    if (tt.stage === "intro" && actions.wave) mode = "wave";
    else if (tt.stage === "show" && tt.t > 1.2 && actions.talk) mode = "talk";
  }
  const prevMode = hero.mode;
  hero.mode = mode;
  hero.seated = mode === "sit" || mode === "sitRub";

  // Clip for the mode, with playback speed matched to how fast he moves.
  const climbing = mode === "climb" || mode === "descend" || mode === "clipmove";
  playAction(climbing ? hero.clipKey || "climb" : ACTION_FOR[mode], prevMode === "flat" && mode === "getup" ? 0.4 : prevMode === "flat" && mode !== "flat" ? 0.7 : prevMode === "getup" && mode !== "getup" ? 0.3 : mode === "flat" ? 0.12 : mode === "land" || mode === "jump" || mode === "jumpDown" || mode === "vault" || mode === "held" || mode === "fallPool" || mode === "fallLoop" ? 0.18 : 0.45);
  if (actions.fallFlat) {
    actions.fallFlat.timeScale = 0;
    if (mode === "flat") actions.fallFlat.time = hero.clipT;
  }
  if (actions.hardLanding) {
    actions.hardLanding.timeScale = 0;
    if (mode === "getup") actions.hardLanding.time = hero.clipT;
  }
  if (mode === "fallPool" && hero.move.fresh && actions.fallPool) {
    actions.fallPool.time = 0.7; // from where he tips over
    hero.move.fresh = false;
  }
  if (actions.bow) actions.bow.timeScale = BOW_SPEED;
  if (actions.walk) actions.walk.timeScale = THREE.MathUtils.clamp(hero.speed / MOVE.walk, 0.6, 1.3);
  if (actions.run) actions.run.timeScale = THREE.MathUtils.clamp(hero.speed / MOVE.run, 0.7, 1.2);
  // Jump and climb clips are played by hand, in step with his path across the page.
  if (actions.jump) {
    actions.jump.timeScale = 0;
    if (mode === "jump" || mode === "land") actions.jump.time = hero.clipT;
  }
  if (actions.jumpDown) {
    actions.jumpDown.timeScale = 0;
    if (mode === "jumpDown" || mode === "landDown") actions.jumpDown.time = hero.clipT;
  }
  for (const key in CLIMB_CLIPS) {
    if (!actions[key]) continue;
    actions[key].timeScale = 0;
    if (climbing && hero.clipKey === key) actions[key].time = hero.clipT;
  }

  // Position the figure (feet at hero.x, hero.y). Seated, his hips rest on the edge
  // and his legs hang over the front.
  const seated = mode === "sit" || mode === "sitRub";
  // Ease the seat offset over the same time the poses crossfade, so standing up
  // does not pop him into the air.
  // On text he sinks a little into the letters; on a box (the photo, a card, a
  // button) his seat rests right on the top edge, legs over the front.
  const onBox = hero.on && hero.on.matches && hero.on.matches(".portrait-frame, .card, .node, .tile, .btn, .stats li, .status, .tool-group, .sidenav");
  const hipPx = mode === "sitRub" && sitRubHipPx ? sitRubHipPx : sitHipPx;
  const seatTarget = seated ? hipPx + (onBox ? -10 : 20) * SIZE : 0;
  seatOff += (seatTarget - seatOff) * Math.min(1, dt * 9);
  if (Math.abs(seatTarget - seatOff) < 0.5) seatOff = seatTarget;
  // Lying flat, his body rests on the edge instead of hovering over it.
  flatOff += ((mode === "flat" ? FLAT.sink * THREE.MathUtils.clamp((hero.clipT - FLAT.from) / 0.3, 0, 1) : 0) - flatOff) * Math.min(1, dt * 12);
  const drawY = hero.y + seatOff + flatOff;
  actor.position.set((hero.x - W / 2) / PX_PER_M, (H / 2 - drawY) / PX_PER_M, 0);

  // Which way he faces.
  let yaw = 0;
  if (mode === "walk" || mode === "run") {
    yaw = (hero.face * Math.PI) / 2;
  } else if (mode === "jump" || mode === "land" || mode === "jumpDown" || mode === "landDown" || mode === "vault") {
    yaw = hero.face * Math.PI * 0.3;
  } else if (mode === "bow" || mode === "held" || mode === "fallLoop") {
    yaw = 0; // facing the visitor
  } else if (mode === "fallPool" || mode === "flat" || mode === "getup") {
    yaw = (hero.face * Math.PI) / 2; // the dive, seen from the side
  } else if (climbing) {
    yaw = Math.PI; // back to the viewer, climbing the page
  } else if (mode === "point2" && hero.pointAt) {
    const r = hero.pointAt.getBoundingClientRect();
    yaw = (r.left + r.width / 2 > hero.x ? 1 : -1) * Math.PI * 0.32;
  }
  actor.rotation.y = lerpAngle(actor.rotation.y, yaw, 1 - Math.exp(-dt * 5));
  actor.rotation.z = 0;

  // Arm aim: at the sidebar link during the nudge, or at the card or button he kneels on.
  const playing = hero.phase === "play" && hero.play && mode === "kneel";
  const target = hero.nudge && hero.nudge.phase === "point" ? hero.pointAt : playing ? hero.play.el : mode === "kneel" && hero.goal ? hero.goal.el : null;
  aimWanted = target && (mode === "kneel" || mode === "point2") ? 0.95 : 0;
  if (aimWanted > 0) {
    const r = target.getBoundingClientRect();
    // Playing, the hand goes to the top edge of the thing right below him.
    const tx = playing ? THREE.MathUtils.clamp(hero.x, r.left + 10, r.right - 10) : r.left + r.width / 2;
    aimTarget.copy(toStage(tx, playing ? r.top + 4 : r.top + r.height / 2));
    // The arm on the viewer's side: turned toward it, the near arm; facing the page,
    // the arm on that side of the screen.
    const toRight = tx > hero.x;
    aimArm = armFor(mode === "point2" ? toRight : !toRight);
  }

  // Speech bubble to the left of his head while the nudge runs.
  if (hero.nudge && hero.nudge.phase === "point") {
    const headY = hero.y - (mode === "kneel" ? 210 : 270) * SIZE;
    bubble.style.left = `${Math.max(bubble.offsetWidth / 2 + 12, hero.x - bubble.offsetWidth / 2 - 36)}px`;
    bubble.style.top = `${headY}px`;
  } else if (hero.tour && bubble.classList.contains("show")) {
    // Over his head while he shows you around.
    const half = bubble.offsetWidth / 2 + 12;
    bubble.style.left = `${THREE.MathUtils.clamp(hero.x, half, window.innerWidth - half)}px`;
    bubble.style.top = `${Math.max(96, hero.y - (mode === "kneel" ? 190 : 295) * SIZE)}px`;
  } else if (hero.hintUntil) {
    // The first-visit hint, over his head until it times out or he gets moving.
    if (performance.now() > hero.hintUntil || (hero.phase !== "rest" && hero.phase !== "walk") || hero.nudge) {
      hero.hintUntil = 0;
      if (!hero.nudge) hush();
    } else {
      const half = bubble.offsetWidth / 2 + 12;
      bubble.style.left = `${THREE.MathUtils.clamp(hero.x, half, window.innerWidth - half)}px`;
      const seated = currentAction && (currentAction === actions.sit || currentAction === actions.sitRub);
      bubble.style.top = `${Math.max(96, hero.y - (seated ? 125 : 300) * SIZE)}px`;
    }
  }
}

function lerpAngle(from, to, t) {
  const d = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return from + d * t;
}

// Keeps his feet on the surface while he crouches to jump and while he lands: the
// jump clip is recorded on a ledge, so its feet are not where the page puts them.
// In the air the correction fades out.
const ANKLE_PX = 22; // foot bone height above the sole
let footFix = 0;
let takeoffFix = 0;
const footPos = new THREE.Vector3();
function groundFeet(dt) {
  const j = hero.move;
  const crouching = hero.phase === "jump" && j && j.t < j.windup;
  const flying = hero.phase === "jump" && j && j.t >= j.windup;
  const landing = hero.phase === "land" || hero.mode === "bow"; // bow clip stands higher than his stance
  if ((crouching || landing) && bones.LeftFoot && bones.RightFoot) {
    actor.updateMatrixWorld(true);
    const lowest = Math.max(
      window.innerHeight / 2 - bones.LeftFoot.getWorldPosition(footPos).y * PX_PER_M,
      window.innerHeight / 2 - bones.RightFoot.getWorldPosition(footPos).y * PX_PER_M,
    );
    const target = THREE.MathUtils.clamp(hero.y - ANKLE_PX - lowest, -60, 220);
    footFix += (target - footFix) * Math.min(1, dt * 22);
    takeoffFix = footFix;
  } else if (flying) {
    const p = Math.min(1, (j.t - j.windup) / j.T);
    footFix = takeoffFix * (1 - p) * (1 - p);
  } else {
    footFix += (0 - footFix) * Math.min(1, dt * 10);
  }
  if (Math.abs(footFix) > 0.1) {
    actor.position.y -= footFix / PX_PER_M;
    actor.updateMatrixWorld(true);
  }
}

// Runs after the animation mixer: aims the arm at the thing he points at.
function applyPose() {
  // The Quick Formal Bow is a small one (about 7 degrees at the hips) and the camera
  // looks straight at him, so the bend is carried on up the spine to read clearly.
  if (hero.mode === "bow" && bones.Hips && bones.Spine && bones.Spine1 && bones.Neck) {
    const bend = Math.max(0, bones.Hips.rotation.x);
    // Facing the visitor, a bend toward the camera shows mostly as the head and
    // shoulders dropping, so it is made deep.
    bones.Spine.rotation.x += bend * 2.6;
    bones.Spine1.rotation.x += bend * 2.1;
    if (bones.Spine2) bones.Spine2.rotation.x += bend * 1.6;
    bones.Neck.rotation.x += bend * 1.4;
  }
  aimWeight += (aimWanted - aimWeight) * 0.12;
  if (aimWeight > 0.01 && aimArm) {
    presenterModel.updateMatrixWorld(true);
    aimBone(aimArm.upper, aimArm.fore, aimTarget, aimWeight);
    presenterModel.updateMatrixWorld(true);
    aimBone(aimArm.fore, aimArm.hand, aimTarget, aimWeight);
  }
}

// ---- The page as a silk sheet ----
// Where he grabs the page, it behaves like silk pinched in a fist and pulled by his
// weight: the cloth is dragged toward his hand and down, and long folds fan out above
// the grip, catching light on one side and falling into shadow on the other. Each
// grip is a slot; a new grip takes the slot that has relaxed the most, so an old grip
// smooths out while the new one pulls. Drawn with an SVG displacement filter on the
// section under his hands, plus a shading layer for the folds.
const SILK_W = 640; // size of one grip's pull field, in pixels
const SILK_H = 700;
const SILK_GX = SILK_W / 2; // where the fist is inside that field
const SILK_GY = SILK_H * 0.7;
const SILK_SCALE = 42; // strongest pull, in pixels (half this is the largest shift)
const SILK_SLOTS = 3;

const silkSvg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
silkSvg.setAttribute("aria-hidden", "true");
silkSvg.style.cssText = "position:absolute;width:0;height:0;overflow:hidden";
{
  let body = "";
  for (let i = 0; i < SILK_SLOTS; i++) {
    body += `
    <feImage id="silk-map-${i}" preserveAspectRatio="none" x="-9999" y="0" width="${SILK_W}" height="${SILK_H}" result="img${i}"/>
    <feComponentTransfer in="img${i}" result="amp${i}">
      <feFuncR id="silk-r-${i}" type="linear" slope="0" intercept="0.5"/>
      <feFuncG id="silk-g-${i}" type="linear" slope="0" intercept="0.5"/>
    </feComponentTransfer>
    <feComposite in="amp${i}" in2="flat" operator="over" result="grip${i}"/>`;
  }
  let sum = "grip0";
  for (let i = 1; i < SILK_SLOTS; i++) {
    body += `<feComposite in="${sum}" in2="grip${i}" operator="arithmetic" k2="1" k3="1" k4="-0.5" result="sum${i}"/>`;
    sum = `sum${i}`;
  }
  silkSvg.innerHTML = `
  <filter id="silk" color-interpolation-filters="sRGB" primitiveUnits="userSpaceOnUse" x="-5%" y="-5%" width="110%" height="110%">
    <feFlood flood-color="rgb(128,128,128)" result="flat"/>
    ${body}
    <feGaussianBlur in="${sum}" stdDeviation="7" result="map"/>
    <feDisplacementMap in="SourceGraphic" in2="map" scale="${SILK_SCALE}" xChannelSelector="R" yChannelSelector="G"/>
  </filter>`;
}
document.body.appendChild(silkSvg);

// The pull field and the fold shading of one grip, built once.
const silkShade = document.createElement("canvas");
(() => {
  const w = 300;
  const h = Math.round((w * SILK_H) / SILK_W);
  const px = SILK_W / w;
  const field = new Float32Array(w * h * 2);
  const shade = new Float32Array(w * h);
  const FOLDS = 5; // folds across the fan above the fist
  const FAN = 1.95; // half-angle of the fan, from straight up (radians)
  let maxD = 0;
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const vx = (i + 0.5) * px - SILK_GX;
      const vy = (j + 0.5) * px - SILK_GY;
      const r = Math.hypot(vx, vy);
      if (r < 1) continue;
      const ux = vx / r;
      const uy = vy / r;
      const theta = Math.atan2(vx, -vy); // 0 straight up, ±π straight down
      const a = Math.abs(theta);
      // Cloth above and beside the fist is pulled in; below it hangs slack.
      const fan = a < FAN ? Math.pow(Math.cos((a / FAN) * (Math.PI / 2)), 1.3) : 0;
      const slack = 0.35 * Math.exp(-r / 90) * (a > FAN ? 1 : 0);
      // Edges of the field fade to nothing.
      const ex = Math.min(i, w - 1 - i) / (w * 0.12);
      const ey = Math.min(j, h - 1 - j) / (h * 0.12);
      const edge = Math.min(1, ex) * Math.min(1, ey);
      const near = 1 - Math.exp(-r / 45); // no tearing right at the fist
      const pull = near * Math.exp(-r / 240) * (fan + slack) * edge;
      const fold = near * Math.exp(-r / 330) * fan * edge * (0.45 + 0.55 * Math.min(1, r / 140));
      const wave = Math.sin(FOLDS * theta + r / 140); // folds sweep slightly as they spread
      // How far the cloth at this point moves: toward the fist, down with his weight,
      // and sideways into the folds.
      const sx = pull * (-ux * 0.7) + fold * wave * -uy * 0.4;
      const sy = pull * (-uy * 0.7 + 0.9) + fold * wave * ux * 0.4;
      // The displacement map reads where to sample from: the opposite of the move.
      const k = (j * w + i) * 2;
      field[k] = -sx;
      field[k + 1] = -sy;
      maxD = Math.max(maxD, Math.abs(sx), Math.abs(sy));
      // Silk sheen: light on one face of each fold, shadow on the other, and a darker
      // gather right around the fist.
      shade[j * w + i] = fold * Math.cos(FOLDS * theta + r / 140) * 0.9 - 0.55 * near * Math.exp(-r / 70) * edge;
    }
  }
  const map = document.createElement("canvas");
  map.width = silkShade.width = w;
  map.height = silkShade.height = h;
  const mctx = map.getContext("2d");
  const mimg = mctx.createImageData(w, h);
  const sctx = silkShade.getContext("2d");
  const simg = sctx.createImageData(w, h);
  for (let p = 0; p < w * h; p++) {
    mimg.data[p * 4] = Math.round((0.5 + (0.5 * field[p * 2]) / maxD) * 255);
    mimg.data[p * 4 + 1] = Math.round((0.5 + (0.5 * field[p * 2 + 1]) / maxD) * 255);
    mimg.data[p * 4 + 2] = 128;
    mimg.data[p * 4 + 3] = 255;
    const s = shade[p];
    const light = s > 0;
    simg.data[p * 4] = simg.data[p * 4 + 1] = light ? 255 : 0;
    simg.data[p * 4 + 2] = light ? 240 : 0;
    simg.data[p * 4 + 3] = Math.round(Math.min(1, Math.abs(s)) * (light ? 16 : 70));
  }
  mctx.putImageData(mimg, 0, 0);
  sctx.putImageData(simg, 0, 0);
  // Soften the folds so they read as cloth, not rays.
  const soft = document.createElement("canvas");
  soft.width = w;
  soft.height = h;
  const softCtx = soft.getContext("2d");
  softCtx.filter = "blur(5px)";
  softCtx.drawImage(silkShade, 0, 0);
  sctx.clearRect(0, 0, w, h);
  sctx.drawImage(soft, 0, 0);
  const href = map.toDataURL();
  for (let i = 0; i < SILK_SLOTS; i++) silkSvg.querySelector(`#silk-map-${i}`).setAttribute("href", href);
})();

// Fold shading drawn over the page, under the presenter.
const silkLayer = document.createElement("canvas");
silkLayer.setAttribute("aria-hidden", "true");
silkLayer.style.cssText = "position:fixed;inset:0;width:100%;height:100%;z-index:5;pointer-events:none";
document.body.appendChild(silkLayer);
const silkCtx = silkLayer.getContext("2d");
let silkLayerDirty = false;

const silk = {
  el: null, // the section being pulled
  slots: Array.from({ length: SILK_SLOTS }, (_, i) => ({
    i,
    pageX: 0,
    pageY: 0,
    amp: 0,
    vel: 0,
    hand: null, // which hand holds it ("LeftHand", "RightHand", or "edge")
  })),
};
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// A new grip at (x, y) in the viewport.
function grabPage(x, y, hand) {
  if (reduceMotion) return;
  const slot = silk.slots.reduce((a, b) => (Math.abs(b.amp) + (b.hand ? 2 : 0) < Math.abs(a.amp) + (a.hand ? 2 : 0) ? b : a));
  slot.pageX = x + window.scrollX;
  slot.pageY = y + window.scrollY;
  slot.hand = hand;
  slot.vel += 1.4; // the tug as the fist closes
}

// Hands: a hand that was moving and stops while he climbs has just grabbed the page;
// it lets go as soon as it moves off that spot.
const handState = { LeftHand: { x: 0, y: 0, moving: false }, RightHand: { x: 0, y: 0, moving: false } };
const handWorld = new THREE.Vector3();

function updateSheet(dt) {
  const hanging = hero.phase === "climb" || hero.phase === "descend" || hero.phase === "clipmove" || hero.phase === "vault";
  const hands = {};
  if (presenterModel && dt > 0) {
    actor.updateMatrixWorld(true);
    for (const name of ["LeftHand", "RightHand"]) {
      const bone = bones[name];
      if (!bone) continue;
      bone.getWorldPosition(handWorld);
      const x = window.innerWidth / 2 + handWorld.x * PX_PER_M;
      const y = window.innerHeight / 2 - handWorld.y * PX_PER_M;
      hands[name] = { x, y };
      const h = handState[name];
      if (hanging) {
        const speed = Math.hypot(x - h.x, y - h.y) / dt;
        if (speed > 140) h.moving = true;
        else if (speed < 45 && h.moving) {
          h.moving = false;
          grabPage(x, y, name);
        }
      }
      h.x = x;
      h.y = y;
    }
  }

  // Each grip is a spring: pulled taut while its hand holds on, wobbling back to
  // flat when it lets go.
  let any = false;
  for (const s of silk.slots) {
    let holding = false;
    if (s.hand === "edge") holding = hero.phase === "mantle" || (hero.phase === "clipmove" && hero.move.t < hero.move.t1 * 0.75);
    else if (s.hand && hanging && hands[s.hand]) {
      holding = Math.hypot(hands[s.hand].x + window.scrollX - s.pageX, hands[s.hand].y + window.scrollY - s.pageY) < 30;
    }
    if (!holding) s.hand = null;
    s.vel += (60 * ((holding ? 1 : 0) - s.amp) - 8 * s.vel) * dt;
    s.amp += s.vel * dt;
    if (Math.abs(s.amp) > 0.01 || Math.abs(s.vel) > 0.05) any = true;
  }

  // The section under the strongest grip carries the filter.
  if (any) {
    const lead = silk.slots.reduce((a, b) => (Math.abs(b.amp) > Math.abs(a.amp) ? b : a));
    const y = lead.pageY - window.scrollY;
    const section = [...document.querySelectorAll("body > section, main > section")].find((e) => {
      const r = e.getBoundingClientRect();
      return y >= r.top && y < r.bottom;
    });
    if (section !== silk.el) {
      if (silk.el) silk.el.style.filter = "";
      silk.el = section || null;
    }
  }
  if (!any) {
    if (silk.el) silk.el.style.filter = "";
    silk.el = null;
  }

  // Shading layer.
  const W = window.innerWidth;
  const H = window.innerHeight;
  if (silkLayer.width !== W || silkLayer.height !== H) {
    silkLayer.width = W;
    silkLayer.height = H;
  }
  if (any || silkLayerDirty) {
    silkCtx.clearRect(0, 0, W, H);
    silkLayerDirty = any;
  }

  if (!silk.el) return;
  const r = silk.el.getBoundingClientRect();
  for (const s of silk.slots) {
    const a = THREE.MathUtils.clamp(s.amp, -0.45, 1.1);
    const vx = s.pageX - window.scrollX;
    const vy = s.pageY - window.scrollY;
    silkSvg.querySelector(`#silk-map-${s.i}`).setAttribute("x", (vx - r.left - SILK_GX).toFixed(1));
    silkSvg.querySelector(`#silk-map-${s.i}`).setAttribute("y", (vy - r.top - SILK_GY).toFixed(1));
    for (const c of ["r", "g"]) {
      const f = silkSvg.querySelector(`#silk-${c}-${s.i}`);
      f.setAttribute("slope", a.toFixed(3));
      f.setAttribute("intercept", (0.5 - 0.5 * a).toFixed(3));
    }
    if (Math.abs(a) > 0.02) {
      silkCtx.globalAlpha = Math.min(1, Math.abs(a));
      silkCtx.drawImage(silkShade, vx - SILK_GX, vy - SILK_GY, SILK_W, SILK_H);
    }
  }
  silkCtx.globalAlpha = 1;
  if (!silk.el.style.filter) silk.el.style.filter = "url(#silk)";
}

// Soft light that follows the pointer across the hero.
const glow = document.getElementById("glow");
window.addEventListener(
  "pointermove",
  (event) => {
    glow.style.transform = `translate(${event.clientX}px, ${event.clientY}px)`;
  },
  { passive: true },
);

// ---- Things he touches give way -------------------------------------------
// Cards, tiles, buttons and lines of text he lands on, kicks, tugs or presses move and
// spring back. They move with the CSS translate property, which adds to any transform
// they already have (hover lifts, reveals), so nothing else about them changes.
const calmPage = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const springs = new Map();
function springOf(el) {
  let sp = springs.get(el);
  if (!sp) springs.set(el, (sp = { x: 0, y: 0, vx: 0, vy: 0, hold: null }));
  return sp;
}
function shove(el, vx, vy) {
  if (!el || !el.isConnected || calmPage || !el.style) return;
  const sp = springOf(el);
  sp.vx += vx;
  sp.vy += vy;
}
function holdAt(el, x, y) {
  if (el && el.isConnected && !calmPage) springOf(el).hold = { x, y };
}
function release(el) {
  const sp = el && springs.get(el);
  if (sp) sp.hold = null;
}
function updateSprings(dt) {
  for (const [el, sp] of springs) {
    if (sp.hold && hero.phase !== "play") sp.hold = null; // he let go (picked up, sent off)
    const tx = sp.hold ? sp.hold.x : 0;
    const ty = sp.hold ? sp.hold.y : 0;
    const k = sp.hold ? 70 : 240; // eased into a hold, snappy and wobbly letting go
    const c = sp.hold ? 13 : 10;
    sp.vx += (k * (tx - sp.x) - c * sp.vx) * dt;
    sp.vy += (k * (ty - sp.y) - c * sp.vy) * dt;
    sp.x = THREE.MathUtils.clamp(sp.x + sp.vx * dt, -40, 40);
    sp.y = THREE.MathUtils.clamp(sp.y + sp.vy * dt, -30, 30);
    if (!sp.hold && Math.abs(sp.x) + Math.abs(sp.y) < 0.08 && Math.abs(sp.vx) + Math.abs(sp.vy) < 1) {
      el.style.translate = "";
      springs.delete(el);
      continue;
    }
    el.style.translate = `${sp.x.toFixed(2)}px ${sp.y.toFixed(2)}px`;
  }
}

// ---- Playing when left alone -----------------------------------------------
// Standing about with nothing to do, every so often he plays with the page: stomps on
// what he stands on, kneels and tugs up (or presses down) the line or tile right below
// him, or, with a kick clip, kicks the tile next to his.
function endPlay(now) {
  if (hero.play && hero.play.el) release(hero.play.el);
  hero.play = null;
  if (hero.phase === "play") hero.phase = "rest";
  hero.restSince = now;
  hero.playAgainAt = now + 7000 + Math.random() * 6000;
}

function stomp(now) {
  hero.leg = { to: hero.on, kind: "jump", baseX: hero.x, landX: hero.x };
  startJump(hero.leg, now);
}

function updatePlay(now) {
  if (hero.play || hero.phase !== "rest" || hero.intro || hero.nudge || hero.tour || !presenterReady) return;
  if (now < (hero.playAgainAt || 0) || now - hero.restSince < 3500 || now - lastUserMove < 2500 || now - lastScrollAt < 2500) return;
  if (hero.goal && (hero.goal.on !== hero.on || hero.goal.act === "nudge")) return; // on his way somewhere
  const support = surfaceOf(hero.on);
  if (!support || (hero.on && support.top < HEADROOM)) return;
  const list = visibleSurfaces();
  const options = [];
  if (hero.on && !hero.on.matches(".sidenav")) options.push({ kind: "stomp" });
  // The line or tile right below him, close enough to reach down to.
  const below = list
    .filter(({ el, s }) => el !== hero.on && !el.matches(".sidenav") && hero.x > s.left + 6 && hero.x < s.right - 6 && s.top - support.top > 30 && s.top - support.top < 200 * SIZE)
    .sort((a, b) => a.s.top - b.s.top)[0];
  if (below && actions.kneel) options.push({ kind: "tug", el: below.el }, { kind: "press", el: below.el });
  // A tile or card right next to the one he stands on, at the same height: a kick.
  if (actions.kick && hero.on) {
    for (const { el, s } of list) {
      if (el === hero.on || el.matches(".sidenav") || Math.abs(s.top - support.top) > 10) continue;
      if (s.left - support.right > -4 && s.left - support.right < 60) options.push({ kind: "kick", el, walkTo: support.right - 26, face: 1 });
      else if (support.left - s.right > -4 && support.left - s.right < 60) options.push({ kind: "kick", el, walkTo: support.left + 26, face: -1 });
    }
  }
  if (!options.length) {
    hero.playAgainAt = now + 8000;
    return;
  }
  const pick = options[Math.floor(Math.random() * options.length)];
  hero.play = { ...pick, t: 0 };
  if (pick.kind === "stomp") {
    hero.play.n = 2;
    stomp(now);
  } else {
    hero.phase = "play";
  }
}

// ---- The tour -------------------------------------------------------------
// Left alone long enough (and after the sidebar nudge), he shows you around: the page
// scrolls to each stop, he drops or climbs to it, kneels, points and says what it is.
// Scrolling, a click, a tap or a key stops it at once.
const TOUR = [
  { sel: "#about .statement", line: "This is how I work: correct under load, with tests behind it" },
  { sel: "#work-grid .card", line: "My projects. Each one links to its code" },
  { sel: "#platform .node", line: "Inside the order platform: how one order moves through it" },
  { sel: "#skills .tile", line: "The tools I use every day" },
  { sel: "#experience .card", line: "Where I work now, on a dialysis care platform" },
  { sel: "#contact .btn", line: "Like what you see? This is how to reach me" },
];
const TOUR_IDLE = 25000; // ms without scrolling or clicking before he offers it

function tourSay(text) {
  bubble.textContent = text;
  const end = document.createElement("button");
  end.type = "button";
  end.className = "bubble-end";
  end.textContent = "End tour";
  bubble.append(" ", end);
  bubble.classList.add("show");
}

function tourFocus(el) {
  document.querySelectorAll(".tour-focus").forEach((e) => e.classList.remove("tour-focus"));
  if (el) el.classList.add("tour-focus");
}

function endTour(now) {
  if (!hero.tour) return;
  hero.tour = null;
  hush();
  tourFocus(null);
  hero.tourAgainAt = now + 180000;
  hero.lastActive = now;
  if (hero.goal && hero.goal.act === "kneel") hero.goal = null;
}

function nextStop(now) {
  const t = hero.tour;
  t.i++;
  t.t = 0;
  tourFocus(null);
  if (t.i >= TOUR.length) {
    t.stage = "outro";
    tourSay("That's the tour. Click anywhere and I'll go there");
    return;
  }
  const el = document.querySelector(TOUR[t.i].sel);
  if (!el) return nextStop(now);
  t.el = el;
  t.stage = "travel";
  hush();
  // Scroll so the stop sits a little above the middle of the screen.
  const H = window.innerHeight;
  const max = document.documentElement.scrollHeight - H;
  const top = THREE.MathUtils.clamp(window.scrollY + el.getBoundingClientRect().top - H * 0.45, 0, max);
  const shift = top - window.scrollY;
  if (Math.abs(shift) < H * 0.4 && !busy()) {
    if (hero.on !== el || !hero.goal || hero.goal.act !== "kneel") goTo(el, "kneel");
  } else {
    dropIn(el, now, "kneel");
  }
  lastScrollAt = now;
  window.scrollTo({ top, behavior: "smooth" });
}

function updateTour(dt, now) {
  if (!hero.tour) {
    if (!hero.started || hero.intro || hero.nudge || hero.play || hero.phase !== "rest" || now - hero.lastActive < TOUR_IDLE || now < (hero.tourAgainAt || 0)) return;
    hero.tour = { i: -1, stage: "intro", t: 0, el: null };
    tourSay("Got a minute? Let me show you around");
    return;
  }
  const t = hero.tour;
  t.t += dt;
  if (t.stage === "intro") {
    if (t.t > 2.6) nextStop(now);
  } else if (t.stage === "travel") {
    // There: kneeling on it, pointing at it.
    if (hero.on === t.el && hero.phase === "rest" && hero.mode === "kneel") {
      t.stage = "show";
      t.t = 0;
      tourFocus(t.el);
      shove(t.el, 0, 70); // a tap on it
      tourSay(TOUR[t.i].line);
    } else if (t.t > 16) {
      nextStop(now); // could not get there: on to the next one
    }
  } else if (t.stage === "show") {
    if (t.t > 5.5) nextStop(now);
  } else if (t.stage === "outro") {
    if (t.t > 4) endTour(now);
  }
}

// Anything you do yourself ends the tour.
for (const type of ["wheel", "touchstart", "keydown", "pointerdown"]) {
  window.addEventListener(type, () => hero.tour && endTour(performance.now()), { passive: true });
}

// ---- Show / hide ----------------------------------------------------------
// He can be put away from the nav. The choice is remembered; with reduced motion
// asked for, he starts put away.
const joeToggle = document.querySelector(".buddy");
let joeOn = (() => {
  try {
    const saved = localStorage.getItem("joe");
    if (saved) return saved === "on";
  } catch {}
  return !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
})();

function setJoe(on, save) {
  joeOn = on;
  document.body.classList.toggle("joe-off", !on);
  if (joeToggle) {
    joeToggle.setAttribute("aria-pressed", String(on));
    joeToggle.dataset.tip = on ? "Send Pratham away" : "Bring Pratham back";
  }
  if (save) {
    try {
      localStorage.setItem("joe", on ? "on" : "off");
    } catch {}
  }
  if (!on) {
    // Let go of everything he was doing.
    grab = null;
    document.body.style.cursor = "";
    hero.hover = false;
    if (hero.nudge) endNudge(performance.now());
    endTour(performance.now());
    if (hero.play) endPlay(performance.now());
    for (const [el] of springs) el.style.translate = "";
    springs.clear();
    for (const s of silk.slots) {
      s.amp = s.vel = 0;
      s.hand = null;
    }
    if (silk.el) silk.el.style.filter = "";
    silk.el = null;
    silkCtx.clearRect(0, 0, silkLayer.width, silkLayer.height);
  } else if (hero.started && hero.phase !== "rest") {
    // Back on: standing on the bottom of the screen, wherever he was put away.
    hero.x = THREE.MathUtils.clamp(hero.x, 40, window.innerWidth - 40);
    hero.on = null;
    hero.y = floorY();
    hero.leg = null;
    hero.goal = null;
    hero.phase = "rest";
    hero.restSince = performance.now();
  }
}
setJoe(joeOn, false);
joeToggle?.addEventListener("click", (event) => {
  event.stopPropagation(); // not a click that sends him somewhere
  setJoe(!joeOn, true);
});

// ---- Loop ----------------------------------------------------------------
const clock = new THREE.Clock();

function animate() {
  const t = clock.getElapsedTime();
  const dt = Math.min(t - lastTime, 0.05);
  lastTime = t;

  // The presenter sits on top of the whole page.
  updateHero(dt, performance.now());
  if (presenterReady) {
    mixer.update(dt);
    groundFeet(dt);
    applyPose();
  }
  updateSheet(dt);
  updateSprings(dt);
  stageRenderer.render(stageScene, stageCamera);
}

window.addEventListener("resize", () => {
  fitStage();
  // The window got narrower and left him past its edge: put him back in view on the
  // bottom, rather than walking in from off-screen.
  const W = window.innerWidth;
  if ((hero.phase === "rest" || hero.phase === "walk") && (hero.x < 30 || hero.x > W - 30)) {
    hero.x = THREE.MathUtils.clamp(hero.x, 40, W - 40);
    hero.on = null;
    hero.y = floorY();
    hero.leg = null;
    hero.goal = null;
    hero.seated = false;
    hero.phase = "rest";
    hero.restSince = performance.now();
  }
});

function loop() {
  if (joeOn) animate();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// ---- Work grid (built from PROJECTS) -------------------------------------
function renderWork() {
  const grid = document.getElementById("work-grid");
  PROJECTS.forEach((project, i) => {
    const el = document.createElement(project.url ? "a" : "article");
    el.className = "card";
    if (project.url) {
      el.href = project.url;
      el.target = "_blank";
      el.rel = "noopener";
    }
    el.innerHTML = `
      <span class="card-top"><span class="tag"></span><span class="num">${String(i + 1).padStart(2, "0")}</span></span>
      <h3></h3>
      <p></p>
      <span class="stack-icons">${(project.stack || []).map((n) => `<span class="ic" title="${n}"><img src="${import.meta.env.BASE_URL}icons/${n}.svg" alt="" width="20" height="20" loading="lazy" /></span>`).join("")}</span>
      ${project.url ? '<span class="go">Source on GitHub <span class="arrow" aria-hidden="true">→</span></span>' : ""}`;
    el.querySelector(".tag").textContent = project.tag;
    el.querySelector("h3").textContent = project.title;
    el.querySelector("p").textContent = project.subtitle;
    grid.appendChild(el);
  });
}
renderWork();
startMotion();
