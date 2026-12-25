import { mkdir, rm, copyFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const source = resolve(root, 'client');
const output = resolve(root, 'dist');
const files = ['index.html', 'app.js', 'styles.css'];

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
for (const file of files) await copyFile(resolve(source, file), resolve(output, file));
console.log(`Bundled ${files.length} live app files into ${output}`);
