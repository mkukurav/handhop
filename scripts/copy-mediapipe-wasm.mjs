// Copies MediaPipe's WebAssembly runtime out of node_modules into public/ so
// Vite serves it locally (no CDN needed at runtime). Runs before `dev` and `build`.
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');
const dest = join(root, 'public', 'mediapipe', 'wasm');

if (!existsSync(src)) {
  console.error('[handhop] MediaPipe wasm not found. Did you run `npm install`?');
  process.exit(1);
}
mkdirSync(dest, { recursive: true });
cpSync(src, dest, { recursive: true });
console.log('[handhop] Copied MediaPipe wasm to public/mediapipe/wasm');
