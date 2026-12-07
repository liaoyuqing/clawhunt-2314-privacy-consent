const { connect, state, stack, refresh, sleep, OUTPUT } = require('./ev-lib');
const { findByClass } = require('./elements');
const fs = require('fs');
const path = require('path');

const OUT = require('path').join(OUTPUT, 'ac-states.raw.log');
const lines = [];
function row(ac, item, expected, actual, evidence) {
  lines.push([ac, item, expected, actual, evidence].join(' | '));
}

async function tapByClass(mp, cls) {
  const page = await mp.currentPage();
  const el = await findByClass(await page.$$('*'), cls);
  if (!el) throw new Error('element not found: ' + cls);
  await el.tap();
  return true;
}

async function resetStorage(mp, scenario) {
  await mp.callWxMethod('clearStorageSync');
  await mp.callWxMethod('setStorageSync', 'clawhunt_privacy_scenario', scenario);
}

(async () => {
  // ============ AC1 ============
  let mp = await connect();
  await resetStorage(mp, 'first_launch');
  await mp.disconnect();
  await refresh();
  mp = await connect();
  await sleep(2500);
  const ac1Stack = await stack(mp);
  const ac1State = await state(mp);
  row('AC1', '首次启动落地页', 'pages/privacy/consent/index', ac1Stack.join(','), 'docs/screenshots/ac1-01-first-launch-consent-page.png');
  row('AC1', '启动决策', 'action=consent-page, scene=first_launch', 'action=' + ac1State.decision.action + ', scene=' + ac1State.decision.scene, 'docs/screenshots/ac1-01-first-launch-consent-page.png');
  row('AC1', '同意前受控隐私接口调用次数', '0', String(ac1State.usage.guardedCalls), 'docs/checks/ac-states.log');
  row('AC1', '同意前同意上报次数', '0', String(ac1State.usage.consentPosts), 'docs/checks/ac-states.log');
  row('AC1', '同意前已调用的隐私元数据接口', '仅 GET policy/current 与 GET consents/status', ac1State.apiCalls.join(' ; '), 'docs/checks/ac-states.log');

  // ============ AC2 ============
  await tapByClass(mp, 'btn-ghost');
  await sleep(3200);
  const ac2Stack = await stack(mp);
  const ac2List = await (await mp.currentPage()).data();
  row('AC2', '暂不同意后落地页', 'pages/activity/list/index', ac2Stack.join(','), 'docs/screenshots/ac2-01-restricted-activity-list.png');
  row('AC2', '受限模式标识', 'restricted=true', 'restricted=' + ac2List.restricted, 'docs/screenshots/ac2-01-restricted-activity-list.png');
  row('AC2', '受限模式可浏览的活动条数', '3', String((ac2List.activities || []).length), 'docs/screenshots/ac2-01-restricted-activity-list.png');
  await mp.callWxMethod('navigateTo', { url: '/pages/faq/index' });
  await sleep(2600);
  const ac2FaqStack = await stack(mp);
  row('AC2', '受限模式可浏览常见问题', 'pages/faq/index 在页面栈中', ac2FaqStack.join(','), 'docs/screenshots/ac2-02-restricted-faq.png');
  await mp.callWxMethod('navigateBack');
  await sleep(2400);
  await tapByClass(mp, 'signup-btn');
  await sleep(3200);
  const ac2DialogStack = await stack(mp);
  const cur = await mp.currentPage();
  const all = await cur.$$('*');
  const comp = all[all.length - 1];
  const inner = await comp.$$('*');
  const texts = [];
  for (const el of inner) {
    const c = (await el.attribute('class')) || '';
    const t = (await el.text && (await el.text())) || '';
    if (c.split(/\s+/).indexOf('dialog-agree') >= 0) texts.push('同意并继续');
    if (c.split(/\s+/).indexOf('dialog-cancel') >= 0) texts.push('暂不同意');
    if (c.split(/\s+/).indexOf('dialog-api') >= 0) texts.push('触发接口:' + t);
    if (c.split(/\s+/).indexOf('dialog-version') >= 0) texts.push('指引版本:' + t);
  }
  row('AC2', '报名时再次弹出授权弹窗', 'pages/activity/list/index 停留在受限列表且弹出授权弹窗', ac2DialogStack.join(','), 'docs/screenshots/ac2-03-reconsent-dialog-on-signup.png');
  row('AC2', '授权弹窗按钮与触发接口', '同意并继续 / 暂不同意 / 触发接口:activity_signup:A1', texts.join(' ; '), 'docs/screenshots/ac2-03-reconsent-dialog-on-signup.png');
  await mp.disconnect();

  // ============ AC3 ============
  mp = await connect();
  await resetStorage(mp, 'first_launch');
  await mp.disconnect();
  await refresh();
  mp = await connect();
  await sleep(2500);
  const ac3Agree = await findByClass(await (await mp.currentPage()).$$('*'), 'agree-btn');
  console.log('AC3_AGREE_BTN_FOUND', !!ac3Agree);
  // 原生 open-type="agreePrivacyAuthorization" 按钮：触发原生授权回调
  await ac3Agree.trigger('agreeprivacyauthorization', { errMsg: 'agreePrivacyAuthorization:ok' });
  await sleep(3400);
  const ac3Stack = await stack(mp);
  const ac3State = await state(mp);
  const ac3Home = await (await mp.currentPage()).data();
  row('AC3', '同意后落地页', 'pages/index/index', ac3Stack.join(','), 'docs/screenshots/ac3-02-after-agree-home.png');
  row('AC3', '同意上报次数', '1', String(ac3State.usage.consentPosts), 'docs/checks/ac-states.log');
  row('AC3', '同意上报接口', 'POST /api/mini/privacy/consents', ac3State.apiCalls.filter(function (u) { return u.indexOf('POST') === 0; }).join(' ; '), 'docs/checks/ac-states.log');
  row('AC3', '同意上报 scene', 'first_launch', (JSON.parse(ac3State.posts[0] || '{}').data || {}).scene, 'docs/checks/ac-states.log');
  row('AC3', '同意上报 action', 'agree', (JSON.parse(ac3State.posts[0] || '{}').data || {}).action, 'docs/checks/ac-states.log');
  row('AC3', '首页隐私状态', '已同意', ac3Home.privacyStatus, 'docs/screenshots/ac3-02-after-agree-home.png');

  // ============ AC4 ============
  await mp.callWxMethod('clearStorageSync');
  await mp.callWxMethod('setStorageSync', 'clawhunt_privacy_scenario', 'need_reconsent');
  await mp.callWxMethod('setStorageSync', 'clawhunt_privacy_launched', '1');
  await mp.callWxMethod('setStorageSync', 'clawhunt_privacy_consent_v1', JSON.stringify({ consented: true, consentVersion: '2026.11.01', scene: 'first_launch', agreedAt: '2026-11-01T00:00:00Z' }));
  await mp.disconnect();
  await refresh();
  mp = await connect();
  await sleep(2500);
  const ac4Stack = await stack(mp);
  const ac4State = await state(mp);
  const ac4Page = await (await mp.currentPage()).data();
  row('AC4', '版本更新落地页', 'pages/privacy/consent/index', ac4Stack.join(','), 'docs/screenshots/ac4-01-version-update-consent-page.png');
  row('AC4', '启动决策', 'action=consent-page, scene=version_update, reason=need_reconsent', 'action=' + ac4State.decision.action + ', scene=' + ac4State.decision.scene + ', reason=' + ac4State.decision.reason, 'docs/screenshots/ac4-01-version-update-consent-page.png');
  row('AC4', '页面标记为指引已更新', 'versionUpdate=true', String(ac4Page.versionUpdate), 'docs/screenshots/ac4-01-version-update-consent-page.png');
  row('AC4', '变更摘要条数', '3', String((ac4Page.changeSummary || []).length), 'docs/screenshots/ac4-01-version-update-consent-page.png');
  row('AC4', '当前指引版本', '2026.12.01', String((ac4Page.policy || {}).version), 'docs/screenshots/ac4-01-version-update-consent-page.png');
  row('AC4', '更新前同意上报次数', '0', String(ac4State.usage.consentPosts), 'docs/checks/ac-states.log');
  await mp.disconnect();

  // ============ AC5 ============
  mp = await connect();
  await resetStorage(mp, 'first_launch');
  await mp.disconnect();
  await refresh();
  mp = await connect();
  await sleep(2500);
  await tapByClass(mp, 'btn-ghost');
  await sleep(3200);
  await mp.callWxMethod('navigateTo', { url: '/pages/activity/publish/index' });
  await sleep(2800);
  const ac5Before = await (await mp.currentPage()).data();
  await tapByClass(mp, 'btn-primary');
  await sleep(3000);
  const ac5Blocked = await (await mp.currentPage()).data();
  const ac5State1 = await state(mp);
  const cur5 = await mp.currentPage();
  const all5 = await cur5.$$('*');
  const comp5 = all5[all5.length - 1];
  const inner5 = await comp5.$$('*');
  let apiLabel = '';
  let agreeLabel = '';
  for (const el of inner5) {
    const c = (await el.attribute('class')) || '';
    const t = (await el.text && (await el.text())) || '';
    if (c.split(/\s+/).indexOf('dialog-api') >= 0) apiLabel = t;
    if (c.split(/\s+/).indexOf('dialog-agree') >= 0) agreeLabel = t;
  }
  row('AC5', '守卫触发前原调用是否已执行', 'invoked=false', 'invoked=' + String(ac5Blocked.invoked), 'docs/screenshots/ac5-01-guard-blocks-chooseMedia.png');
  row('AC5', '守卫触发前受控接口调用次数', '0', String(ac5State1.usage.guardedCalls), 'docs/checks/ac-states.log');
  row('AC5', '弹窗触发接口标识', '触发接口:chooseMedia', apiLabel, 'docs/screenshots/ac5-01-guard-blocks-chooseMedia.png');
  row('AC5', '弹窗同意按钮', '同意并继续', agreeLabel, 'docs/screenshots/ac5-01-guard-blocks-chooseMedia.png');
  let agreeEl = null;
  for (const el of inner5) {
    const c = (await el.attribute('class')) || '';
    if (c.split(/\s+/).indexOf('dialog-agree') >= 0) { agreeEl = el; break; }
  }
  await agreeEl.trigger('agreeprivacyauthorization', { errMsg: 'agreePrivacyAuthorization:ok' });
  await sleep(3400);
  const ac5After = await (await mp.currentPage()).data();
  const ac5State2 = await state(mp);
  row('AC5', '同意后原调用是否继续执行', 'invoked=true', 'invoked=' + String(ac5After.invoked), 'docs/screenshots/ac5-02-guard-allowed-chooseMedia-executed.png');
  row('AC5', '同意后受控接口调用次数', '1', String(ac5State2.usage.guardedCalls), 'docs/checks/ac-states.log');
  row('AC5', '受控接口明细', 'chooseMedia:1', JSON.stringify(ac5State2.usage.guardedBreakdown), 'docs/checks/ac-states.log');
  await mp.disconnect();

  fs.writeFileSync(OUT, lines.join('\n') + '\n', 'utf8');
  console.log(lines.join('\n'));
})().catch(e => { console.error('ERR', e && e.stack); process.exit(1); });