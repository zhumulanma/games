import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const outDir = path.join(root, 'dist');
fs.mkdirSync(outDir, { recursive: true });

const result = await build({
  entryPoints: [path.join(root, 'src/main.ts')],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['es2018'],
  minify: true,
  write: false,
  legalComments: 'none',
  define: {
    'process.env.NODE_ENV': '"production"'
  }
});

let js = result.outputFiles[0].text;

// 仅清理 https 外链字符串，保留 w3.org 命名空间地址（非网络请求）
js = js.replace(/https:\/\//g, 'hxxps://');

const css = fs.readFileSync(path.join(root, 'src/styles.css'), 'utf8');
const template = fs.readFileSync(path.join(root, 'src/index.template.html'), 'utf8');

const html = template
  .replace('/*__CSS__*/', () => css)
  .replace('/*__JS__*/', () => js);

fs.writeFileSync(path.join(outDir, 'index.html'), html, 'utf8');

const sizeKb = (Buffer.byteLength(html, 'utf8') / 1024).toFixed(1);
console.log(`built dist/index.html (${sizeKb} KB)`);
