// 배경 제거 모델 파일을 IMG.LY 공식 서버에서 받아 public/bg/ 에 저장한다.
// 앱은 이 파일들을 우리 사이트(strapfit.pages.dev)에서 직접 내려받는다.
// 사용: node scripts/fetch-bg-model.mjs   (이미 받아둔 파일은 건너뛴다)
import { mkdir, writeFile, access, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const VERSION = JSON.parse(
  await readFile(new URL('../node_modules/@imgly/background-removal/package.json', import.meta.url)),
).version;
const BASE = `https://staticimgly.com/@imgly/background-removal-data/${VERSION}/dist/`;
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'bg');

// 휴대폰용 가벼운 모델 + CPU 실행 파일만 받는다
const WANTED = [
  '/models/isnet_quint8',
  '/onnxruntime-web/ort-wasm-simd-threaded.wasm',
  '/onnxruntime-web/ort-wasm-simd-threaded.mjs',
];

const exists = (p) => access(p).then(() => true, () => false);

const res = await fetch(BASE + 'resources.json');
if (!res.ok) throw new Error(`resources.json ${res.status}`);
const all = await res.json();
const subset = {};
let total = 0;

for (const key of WANTED) {
  const entry = all[key];
  if (!entry) throw new Error(`missing resource ${key}`);
  subset[key] = entry;
  total += entry.size;
  for (const chunk of entry.chunks) {
    const dest = join(OUT, chunk.name);

    if (await exists(dest)) continue;
    const r = await fetch(BASE + chunk.name);
    if (!r.ok) throw new Error(`${chunk.name} ${r.status}`);
    const buf = Buffer.from(await r.arrayBuffer());
    // 청크 이름이 내용의 해시값이므로 받은 파일이 맞는지 확인한다
    const hash = createHash('sha256').update(buf).digest('hex');
    if (!chunk.name.includes(hash)) throw new Error(`hash mismatch for ${chunk.name}`);
    await mkdir(dirname(dest), { recursive: true });
    await writeFile(dest, buf);
    process.stdout.write('.');
  }
}

await mkdir(OUT, { recursive: true });
await writeFile(join(OUT, 'resources.json'), JSON.stringify(subset));
console.log(`\nbg model ready (${(total / 1e6).toFixed(1)} MB) in public/bg/`);
