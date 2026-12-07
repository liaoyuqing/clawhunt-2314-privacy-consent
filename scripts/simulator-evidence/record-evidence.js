// AC1 / AC2 模拟器录屏取证：连续截帧 → 由 ffmpeg 合成 mp4（微信开发者工具模拟器，不是真机）。
// 用法: node scripts/simulator-evidence/record-evidence.js [输出目录]
const path = require('path');
const fs = require('fs');
const { connect, stack, refresh, sleep, ROOT } = require('./ev-lib');
const { findByClass } = require('./elements');

const WORK = path.resolve(ROOT, '..');
const FRAMES = process.argv[2] ? path.resolve(process.argv[2]) : path.join(WORK, 'frames');

async function tapByClass(mp, cls) {
  const page = await mp.currentPage();
  const el = await findByClass(await page.$$('*'), cls);
  if (!el) throw new Error('element not found: ' + cls);
  await el.tap();
}

function startRecorder(mp, dirName) {
  const d = path.join(FRAMES, dirName);
  if (fs.existsSync(d)) fs.rmSync(d, { recursive: true, force: true });
  fs.mkdirSync(d, { recursive: true });
  const t0 = Date.now();
  const stamps = [];
  let n = 0;
  let running = true;
  const loop = (async () => {
    while (running) {
      const t = Date.now();
      try {
        const f = path.join(d, String(n).padStart(4, '0') + '.png');
        await mp.screenshot({ path: f });
        stamps.push({ file: path.basename(f), ms: t - t0 });
        n += 1;
      } catch (e) { /* 单帧失败不影响整体录屏 */ }
    }
  })();
  return {
    stop: async () => {
      running = false;
      await loop;
      fs.writeFileSync(path.join(d, 'frames.json'), JSON.stringify(stamps, null, 2));
      const last = stamps.length ? stamps[stamps.length - 1].ms : 0;
      return { dir: d, frames: stamps.length, elapsedMs: last };
    },
  };
}

(async () => {
  let mp = await connect();
  await mp.callWxMethod('clearStorageSync');
  await mp.callWxMethod('setStorageSync', 'clawhunt_privacy_scenario', 'first_launch');
  await mp.disconnect();
  await refresh();
  mp = await connect();
  await sleep(3000);

  // ---- AC1：首次启动直接落在授权页，同意前不触碰受控隐私接口 ----
  let rec = startRecorder(mp, 'rec-ac1');
  await sleep(6000);
  console.log('AC1_STACK ' + JSON.stringify(await stack(mp)));
  await mp.pageScrollTo(300);
  await sleep(2500);
  await mp.pageScrollTo(0);
  await sleep(2500);
  const r1 = await rec.stop();
  console.log('AC1_REC ' + JSON.stringify(r1));

  // ---- AC2：暂不同意 → 受限模式浏览活动列表与 FAQ → 点报名再次弹授权 ----
  rec = startRecorder(mp, 'rec-ac2');
  await sleep(1500);
  await tapByClass(mp, 'btn-ghost');
  await sleep(5000);
  console.log('AC2_LIST_STACK ' + JSON.stringify(await stack(mp)));
  await mp.callWxMethod('navigateTo', { url: '/pages/faq/index' });
  await sleep(4000);
  console.log('AC2_FAQ_STACK ' + JSON.stringify(await stack(mp)));
  await mp.callWxMethod('navigateBack');
  await sleep(3000);
  await tapByClass(mp, 'signup-btn');
  await sleep(5000);
  console.log('AC2_DIALOG_STACK ' + JSON.stringify(await stack(mp)));
  const r2 = await rec.stop();
  console.log('AC2_REC ' + JSON.stringify(r2));
  await mp.disconnect();
})().catch((e) => { console.error('ERR ' + (e && e.stack)); process.exit(1); });