#!/usr/bin/env node
// 真机录屏前置条件自检（纯 Node，无第三方依赖）。
// 目的：如实记录本机是否存在可用于真机调试/录屏的安卓通道，
// 避免在交付材料里声称已经具备真机录制条件。
// 用法: node tools/check-real-device-prereq.mjs
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');

const lines = [];
function out(s = '') {
  lines.push(s);
}

function which(bin) {
  const cmd = process.platform === 'win32' ? 'where' : 'which';
  const r = spawnSync(cmd, [bin], { encoding: 'utf8' });
  const found = (r.stdout || '')
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean);
  return { ok: r.status === 0 && found.length > 0, paths: found };
}

function adbDevices(adbPath) {
  const r = spawnSync(adbPath, ['devices'], { encoding: 'utf8', timeout: 20000 });
  const text = (r.stdout || '') + (r.stderr || '');
  const rows = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => /\sdevice$/.test(l));
  return { ok: r.status === 0, rows };
}

out('# 真机录屏前置条件自检（真机调试通道 / 安卓设备枚举）');
out('# 采集方式: node tools/check-real-device-prereq.mjs（纯 Node，无第三方依赖）');
out('# 采集时间: ' + new Date().toISOString());
out('# 主机: ' + os.platform() + ' ' + os.arch() + ' / node ' + process.version);
out('');

out('## 1. 调试工具是否在 PATH');
const adb = which('adb');
out('adb 可执行文件: ' + (adb.ok ? adb.paths.join(' ; ') : '未找到（which/where 无输出）'));
const scrcpy = which('scrcpy');
out('scrcpy 可执行文件: ' + (scrcpy.ok ? scrcpy.paths.join(' ; ') : '未找到（which/where 无输出）'));
out('');

out('## 2. 常见安卓 SDK / platform-tools 安装路径探测');
const home = os.homedir();
const candidates = [
  path.join(home, 'AppData', 'Local', 'Android', 'Sdk', 'platform-tools', 'adb.exe'),
  path.join(home, 'AppData', 'Local', 'Android', 'Sdk', 'platform-tools', 'adb'),
  'C:\\Android\\platform-tools\\adb.exe',
  'C:\\Android\\platform-tools\\adb',
  'C:\\Program Files\\Android\\android-sdk\\platform-tools\\adb.exe',
  path.join(home, 'Library', 'Android', 'sdk', 'platform-tools', 'adb'),
];
let sdkHit = null;
for (const c of candidates) {
  const hit = existsSync(c);
  out((hit ? '存在   ' : '不存在 ') + c);
  if (hit && !sdkHit) sdkHit = c;
}
out('');

out('## 3. 开发者工具 CLI（用于构建与上传，不等于真机通道）');
const cliCandidates = [
  'E:\\微信web开发者工具\\cli.bat',
  'E:\\微信web开发者工具\\cli.exe',
  path.join(home, 'AppData', 'Local', '微信开发者工具', 'cli.bat'),
];
let cliHit = null;
for (const c of cliCandidates) {
  const hit = existsSync(c);
  out((hit ? '存在   ' : '不存在 ') + c);
  if (hit && !cliHit) cliHit = c;
}
out('');

out('## 4. 已连接安卓设备枚举');
const adbPath = (adb.ok && adb.paths[0]) || sdkHit;
let deviceCount = 0;
if (!adbPath) {
  out('未找到可执行的 adb，无法枚举设备。');
} else {
  const devs = adbDevices(adbPath);
  deviceCount = devs.rows.length;
  out('adb 路径: ' + adbPath);
  out('adb devices 执行状态: ' + (devs.ok ? '成功' : '失败'));
  out('设备列表:');
  for (const row of devs.rows) out('  ' + row);
  if (devs.rows.length === 0) out('  （无设备）');
}
out('');

out('## 5. 汇总结论');
out('可执行 adb: ' + (adbPath ? '有' : '无'));
out('可执行 scrcpy: ' + (scrcpy.ok ? '有' : '无'));
out('开发者工具 CLI: ' + (cliHit ? '有（' + cliHit + '）' : '无'));
out('已连接安卓设备数: ' + deviceCount);
out('本机真机录屏前置条件是否齐备: ' + (adbPath && deviceCount > 0 ? '是' : '否'));
out('');
out('# 说明：本文件由脚本生成，内容为原始输出，未经手工编辑；结论以第 5 节「汇总结论」为准。');

const outFile = path.join(ROOT, 'docs', 'checks', 'real-device-prereq.log');
mkdirSync(path.dirname(outFile), { recursive: true });
writeFileSync(outFile, lines.join('\n') + '\n', 'utf8');
process.stdout.write(lines.join('\n') + '\n');
process.stdout.write('\n已写入: ' + path.relative(ROOT, outFile).replace(/\\/g, '/') + '\n');
