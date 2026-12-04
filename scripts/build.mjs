import { mkdir, copyFile, rm, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
await rm('dist', { recursive: true, force: true });
await mkdir('dist');
for (const file of ['index.html', 'styles.css', 'app.js', 'config.js', 'icon.svg', '.nojekyll']) await copyFile(file, `dist/${file}`);
let html = await readFile('index.html', 'utf8');
for (const file of ['styles.css', 'app.js', 'config.js', 'icon.svg']) {
  const hash = createHash('sha256').update(await readFile(file)).digest('hex').slice(0, 12);
  html = html.replaceAll(`./${file}`, `./${file}?v=${hash}`);
}
await writeFile('dist/index.html', html);
