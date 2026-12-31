import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

// Pin a public snapshot by content. The published site needs no access to the build host.
const { origin, files } = JSON.parse(await readFile('journey.json', 'utf8'));
const pending = Object.entries(files);
if (!files['index.html'] || !files['app.webmanifest']) throw new Error('Incomplete Journey manifest');

async function download(path, digest) {
  // Pages redirects HTML paths to clean URLs. GitHub needs the explicit filename.
  const url = new URL(path === '404.html' ? '/404' : path.replace(/(^|\/)index\.html$/, '$1') || '/', origin);
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(30000) });
      if (!response.ok) throw new Error(path + ' returned ' + response.status);
      const data = Buffer.from(await response.arrayBuffer());
      if (createHash('sha256').update(data).digest('hex') !== digest) throw new Error('Unexpected contents for ' + path);
      return data;
    } catch (error) {
      if (attempt === 2) throw error;
      await delay(500 * (attempt + 1));
    }
  }
}

async function worker() {
  while (pending.length) {
    const [path, digest] = pending.pop();
    if (!/^[\w.-]+(?:\/[\w.-]+)*$/.test(path) || path.includes('..')) throw new Error('Invalid path ' + path);
    let data = await download(path, digest);
    if (path === 'index.html') {
      data = data.toString().replace('<meta name="robots" content="noindex, nofollow">',
        '<meta name="robots" content="index, follow, max-image-preview:large">');
      if (data.includes('noindex') || !data.includes('<link rel="canonical" href="https://www.raymondschweers.nl/">') || !data.includes('max-image-preview:large')) throw new Error('Check indexing settings');
    }
    const target = join('dist', path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, data, { flag: path === 'index.html' ? 'w' : 'wx' });
  }
}

await Promise.all(Array.from({ length: 8 }, worker));
console.log('Verified and staged ' + Object.keys(files).length + ' Journey files.');
