// 微信开发者工具模拟器取证脚本（AC1-AC5）。
// 依赖: npm i -D miniprogram-automator；先在开发者工具 CLI 打开自动化端口。
// 用法: node scripts/simulator-evidence/run-all-evidence.js
// 环境变量: WECHATIDE_PROJECT（工程目录，默认仓库根）、WECHATIDE_AUTO_PORT（默认 9421）、
//           WECHATIDE_CLI（开发者工具 cli 路径）、WECHATIDE_OUTPUT（证据输出目录，默认 仓库根/docs/checks）。
const path = require('path');
const { spawnSync } = require('child_process');

const WS_PORT = process.env.WECHATIDE_AUTO_PORT || '9421';
const WS = 'ws://127.0.0.1:' + WS_PORT;
const ROOT = process.env.WECHATIDE_PROJECT
  ? path.resolve(process.env.WECHATIDE_PROJECT)
  : path.resolve(__dirname, '..', '..');
const OUTPUT = process.env.WECHATIDE_OUTPUT
  ? path.resolve(process.env.WECHATIDE_OUTPUT)
  : path.join(ROOT, 'docs', 'checks');
const CLI = process.env.WECHATIDE_CLI || 'wechatide.cmd';

function cli(args) {
  const r = spawnSync('cmd.exe', ['/d', '/c', CLI].concat(args), {
    encoding: 'utf8',
    env: Object.assign({}, process.env, { USERPROFILE: process.env.USERPROFILE || 'C:\\Users\\Administrator' }),
  });
  return (r.stdout || '') + (r.stderr || '');
}

async function connect() {
  const automator = require('miniprogram-automator');
  return await automator.connect({ wsEndpoint: WS });
}

async function state(mp) {
  return await mp.evaluate(function () {
    var g = getApp().globalData;
    return {
      decision: g.privacyDecision,
      launchCount: g.launchCount,
      usage: g.privacyUsage(),
      posts: g.privacyConsentPosts(),
      apiCalls: g.privacyApiCalls(),
      hook: g.privacyHookStatus(),
    };
  });
}

async function stack(mp) {
  const st = await mp.pageStack();
  return st.map(function (p) { return p.path; });
}

async function refresh() {
  // 开发者工具 CLI 的 skill-cli 形式需要带 client name，并且返回异步任务 id，
  // 必须轮询任务结果确认刷新真正完成，再等编译结束。
  const out = cli(['-c', 'wechatide', 'simulator_refresh', '--project', ROOT]);
  const m = /"taskId"\s*:\s*"([^"]+)"/.exec(out);
  if (m) {
    for (let i = 0; i < 40; i++) {
      const res = cli(['-c', 'wechatide', 'polling_task_result', '--task-id', m[1]]);
      if (/"status"\s*:\s*"success"/.test(res)) break;
      if (/"status"\s*:\s*"failed"/.test(res)) break;
      await sleep(1500);
    }
  }
  await sleep(22000);
}

function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

module.exports = { connect, state, stack, refresh, cli, sleep, ROOT, OUTPUT };