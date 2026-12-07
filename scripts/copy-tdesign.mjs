import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * 把 tdesign-miniprogram 的发行目录拷进 miniprogram_npm，
 * 这样用微信开发者工具直接打开本仓库就能编译，不依赖「构建 npm」这一步。
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const source = path.join(root, 'node_modules', 'tdesign-miniprogram', 'miniprogram_dist');
const target = path.join(root, 'miniprogram_npm', 'tdesign-miniprogram');

if (!fs.existsSync(source)) {
  console.error('tdesign-miniprogram 未安装，请先 npm install');
  process.exit(1);
}

fs.rmSync(target, { recursive: true, force: true });
fs.mkdirSync(path.dirname(target), { recursive: true });
fs.cpSync(source, target, { recursive: true });

const count = fs.readdirSync(target).length;
console.log('tdesign components copied: ' + count + ' -> ' + path.relative(root, target).replace(/\\/g, '/'));