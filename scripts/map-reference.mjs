import { writeFile, mkdir, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
const revision = 'f1aca730d7646dd027421289a11034a2172761b0';
const origin =
  'https://raw.githubusercontent.com/JohnJinHM/BAX/' + revision + '/public/replay-maps/';
const local = process.argv[2] && resolve(process.argv[2], 'public/replay-maps');
const directory = 'apps/web/src/features/timeline/maps';
const source = createHash('sha256');
const images = [];
async function get(path) {
  if (local) return readFile(resolve(local, path));
  const response = await fetch(origin + path, { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(path + ' ' + response.status);
  return Buffer.from(await response.arrayBuffer());
}
const data = {};
for (const { slug, scene } of JSON.parse(await get('index.json'))) {
  if (!/^[a-z-]+$/.test(slug)) throw new Error('Unexpected map name');
  const map = JSON.parse(await get(slug + '/map.json'));
  const image = await get(slug + '/minimap.jpg');
  source.update(JSON.stringify(map)).update(image);
  images.push({ slug, image });
  if (
    map.bounds.xmin !== 0 ||
    map.bounds.zmax !== 0 ||
    map.bounds.xmax !== map.size[0] ||
    -map.bounds.zmin !== map.size[1]
  )
    throw Error('Incompatible map projection');
  const points = map.objectives
    .filter((o) => map.layouts.matchmaking.includes(o.uid))
    .map(({ name, outline }) => {
      const mean = (i) => outline.reduce((sum, p) => sum + p[i], 0) / outline.length;
      return {
        name: name[0].toUpperCase(),
        x: Math.round(mean(0) / 10) * 10,
        z: Math.round(-mean(1) / 10) * 10,
      };
    });
  if (map.scene !== scene || points.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.z)))
    throw new Error('Unexpected map location');
  data[scene] = { slug, width: map.size[0], height: map.size[1], points };
}
if (
  images.length !== 24 ||
  source.digest('hex') !== '6867225e40f3d08643dea31291d73a5b2a05da4d9ada8823d45332e02b3531ec'
)
  throw Error('Unrecognized minimaps for ' + revision);
await mkdir(directory, { recursive: true });
for (const { slug, image } of images) await writeFile(directory + '/' + slug + '.jpg', image);
await writeFile(
  'apps/web/src/features/timeline/map-reference.json',
  JSON.stringify(data, null, 2) + '\n',
);
