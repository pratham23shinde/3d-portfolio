// Packs the Mixamo FBX clips into small .clip files for the site.
// Mixamo's FBX files carry a whole character mesh in every clip; the site only needs
// the animation. Each .clip holds one clip's keyframes as raw Float32 data, and a
// track that never changes is stored as a single key (three.js holds it the same).
//
//   node scripts/pack-clips.mjs            reads model-source/clips/*.fbx
//                                          writes public/models/presenter/clips/*.clip
//
// File layout: uint32 header length, the JSON header (padded to 4 bytes), then for
// each track its times and then its values, all Float32.
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from "node:fs";
import { join, basename } from "node:path";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";

const SRC = "model-source/clips";
const OUT = "public/models/presenter/clips";
mkdirSync(OUT, { recursive: true });

// FBXLoader only touches the DOM for textures; these clips use none it needs.
globalThis.self ??= globalThis;
globalThis.window ??= globalThis;
globalThis.document ??= { createElementNS: () => ({ style: {}, addEventListener() {}, removeEventListener() {} }) };

const loader = new FBXLoader();
const near = (a, b) => Math.abs(a - b) < 1e-5;
let before = 0;
let after = 0;

for (const file of readdirSync(SRC).filter((f) => f.endsWith(".fbx"))) {
  const buf = readFileSync(join(SRC, file));
  const fbx = loader.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), "");
  const clip = fbx.animations[0];
  if (!clip) {
    console.warn(`${file}: no animation, skipped`);
    continue;
  }
  const tracks = [];
  const chunks = [];
  for (const t of clip.tracks) {
    const size = t.getValueSize();
    let { times, values } = t;
    // Constant track: keep one key.
    let constant = true;
    for (let k = size; k < values.length && constant; k++) if (!near(values[k], values[k % size])) constant = false;
    if (constant) {
      times = times.slice(0, 1);
      values = values.slice(0, size);
    }
    tracks.push({ name: t.name, type: t.ValueTypeName, keys: times.length, size });
    chunks.push(Float32Array.from(times), Float32Array.from(values));
  }
  let head = Buffer.from(JSON.stringify({ name: clip.name, duration: clip.duration, tracks }));
  head = Buffer.concat([head, Buffer.alloc((4 - (head.length % 4)) % 4, 0x20)]);
  const len = Buffer.alloc(4);
  len.writeUInt32LE(head.length);
  const out = Buffer.concat([len, head, ...chunks.map((c) => Buffer.from(c.buffer))]);
  const name = basename(file, ".fbx") + ".clip";
  writeFileSync(join(OUT, name), out);
  before += buf.length;
  after += out.length;
  console.log(`${name.padEnd(24)} ${(buf.length / 1024).toFixed(0).padStart(5)} KB -> ${(out.length / 1024).toFixed(0).padStart(4)} KB`);
}
console.log(`total ${(before / 1048576).toFixed(1)} MB -> ${(after / 1048576).toFixed(1)} MB`);
