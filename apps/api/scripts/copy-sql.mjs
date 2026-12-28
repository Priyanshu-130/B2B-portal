import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const srcSqlDir = path.join(rootDir, 'sql');
const distSqlDir = path.join(rootDir, 'dist', 'sql');

await fs.mkdir(distSqlDir, { recursive: true });
const entries = await fs.readdir(srcSqlDir);
let copied = 0;

for (const entry of entries) {
  if (!entry.endsWith('.sql')) continue;
  await fs.copyFile(path.join(srcSqlDir, entry), path.join(distSqlDir, entry));
  copied++;
}

console.log(`[build] Copied ${copied} SQL migration files to dist/sql`);
