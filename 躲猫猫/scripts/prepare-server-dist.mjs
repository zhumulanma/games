import { mkdirSync, writeFileSync } from 'node:fs';

// tsc 服务端按 CommonJS 输出，而根 package.json 声明了 "type": "module"，
// 需在产物目录写入 CommonJS 标记，避免 Node 把产物当作 ES Module 执行。
mkdirSync('dist-server', { recursive: true });
writeFileSync('dist-server/package.json', `${JSON.stringify({ type: 'commonjs' }, null, 2)}\n`);
