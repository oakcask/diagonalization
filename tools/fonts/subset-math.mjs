import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import subsetFont from 'subset-font';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../..');
const config = JSON.parse(await readFile(join(here, 'math-font.json'), 'utf8'));
const { repository, commit } = config.upstream;
const cacheDir = join(root, 'node_modules/.cache/math-font');
const DOWNLOAD_ATTEMPTS = 8;

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const rawUrl = (path) =>
  `${repository.replace('https://github.com/', 'https://raw.githubusercontent.com/')}/${commit}/${path}`;

async function download(url) {
  const chunks = [];
  let received = 0;
  for (let attempt = 1; attempt <= DOWNLOAD_ATTEMPTS; attempt++) {
    try {
      const res = await fetch(url, { headers: received ? { Range: `bytes=${received}-` } : {} });
      if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
      if (received && res.status !== 206) {
        chunks.length = 0;
        received = 0;
      }
      for await (const chunk of res.body) {
        chunks.push(chunk);
        received += chunk.length;
      }
      return Buffer.concat(chunks);
    } catch (error) {
      if (attempt === DOWNLOAD_ATTEMPTS) throw error;
      console.warn(`retrying ${url} after ${received} bytes: ${error.message}`);
    }
  }
}

async function upstream({ path, sha256: expected }) {
  const cached = join(cacheDir, expected);
  const bytes = await readFile(cached).catch(() => download(rawUrl(path)));
  const actual = sha256(bytes);
  if (actual !== expected) throw new Error(`${path}: sha256 ${actual}, expected ${expected}`);
  await mkdir(cacheDir, { recursive: true });
  await writeFile(cached, bytes);
  return bytes;
}

function charactersIn(ranges) {
  let text = '';
  for (const [from, to] of ranges)
    for (let cp = Number.parseInt(from, 16); cp <= Number.parseInt(to, 16); cp++)
      text += String.fromCodePoint(cp);
  return text;
}

const LICENSE_NAME_IDS = [13, 14];

const font = await upstream(config.upstream.font);
const license = await upstream(config.upstream.license);
const subset = await subsetFont(font, charactersIn(config.ranges), {
  targetFormat: 'woff2',
  preserveNameIds: LICENSE_NAME_IDS,
});

const out = join(root, config.output);
await mkdir(out, { recursive: true });
await writeFile(join(out, config.file), subset);
await writeFile(join(out, 'OFL.txt'), license);
await writeFile(
  join(out, 'SOURCE.txt'),
  [
    `${config.family}, subset of ${config.upstream.font.path}`,
    `from ${repository} at ${commit}`,
    `upstream sha256 ${config.upstream.font.sha256}`,
    'Licensed under the SIL Open Font License 1.1 (OFL.txt). No Reserved Font Name.',
    '',
  ].join('\n'),
);
console.log(`${config.file}: ${subset.length} bytes`);
