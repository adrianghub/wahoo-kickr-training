import { readdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

// Only the built application shell is precached. Never cache API/OAuth traffic.
const assets = (await readdir('dist/assets')).filter(name => /\.(js|css)$/.test(name)).map(name => `assets/${name}`);
const files = ['index.html', 'ride-fx.mp3', 'button-sounds-LICENSE.txt', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', ...assets];
const hash = createHash('sha256');
for (const file of files) hash.update(file).update(await readFile(`dist/${file}`));
const version = hash.digest('hex').slice(0, 16);
const template = await readFile(new URL('./sw-template.js', import.meta.url), 'utf8');
await writeFile('dist/sw.js', template.replace('__VERSION__', JSON.stringify(version)).replace('__FILES__', JSON.stringify(files)));
console.log(`Built offline app shell (${files.length} files).`);
