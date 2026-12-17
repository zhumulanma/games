import { build } from 'esbuild';
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
// 开发者工具会忽略大于 500kb 文件的 es6->es5 转换，未压缩包体过大时甚至无法加载，默认压缩
const minify = !args.includes('--no-minify');

if (existsSync(join(root, 'game.js'))) rmSync(join(root, 'game.js'));

await build({
  entryPoints: [join(root, 'src/main.ts')],
  outfile: join(root, 'game.js'),
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['es2020'],
  charset: 'utf8',
  minify,
  legalComments: 'none',
  logLevel: 'info',
});

// 音源资源与代码包一起放在工程根目录
if (!existsSync(join(root, 'audio'))) mkdirSync(join(root, 'audio'), { recursive: true });
console.log('构建完成: game.js');
