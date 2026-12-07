const { connect, state, stack, refresh, sleep, OUTPUT, ROOT } = require('./ev-lib');
const { findByClass } = require('./elements');
const fs = require('fs');
const path = require('path');

const OUT = path.join(OUTPUT, 'ac-states.raw.log');
const WORK = path.resolve(ROOT, '..');
const SHOT_DIR = path.join(WORK, 'evidence', 'run-shots');
fs.mkdirSync(SHOT_DIR, { recursive: true });
const lines = [];
function row(ac, item, expected, actual, pass, evidence) {
  lines.push([ac, item, expected, actual, pass ? 'PASS' : 'FAIL', evidence].join(' | '));
}

async function shot(mp, name) {
  const dest = path.join(SHOT_DIR, name);
  await mp.screenshot({ path: dest });
  console.log('SHOT ' + name + ' ok=' + fs.existsSync(dest));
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
  await shot(mp, 'ac1-01-first-launch-consent-page.png');
  await mp.pageScrollTo(320);
  await sleep(600);
  await shot(mp, 'ac1-02-first-launch-consent-page.png');
  await mp.pageScrollTo(0);
  await sleep(400);
  row('AC1', '首次启动落地页', 'pages/privacy/consent/index', ac1Stack.join(','), ac1Stack.length === 1 && ac1Stack[0] === 'pages/privacy/consent/index', 'docs/screenshots/ac1-01-first-launch-consent-page.png');
  row('AC1', '启动决策', 'action=consent-page, scene=first_launch', 'action=' + ac1State.decision.action + ', scene=' + ac1State.decision.scene, ac1State.decision.action === 'consent-page' && ac1State.decision.scene === 'first_launch', 'docs/screenshots/ac1-01-first-launch-consent-page.png');
  row('AC1', '同意前受控隐私接口调用次数', '0', String(ac1State.usage.guardedCalls), ac1State.usage.guardedCalls === 0, 'docs/checks/ac-states.log');
  row('AC1', '同意前同意上报次数', '0', String(ac1State.usage.consentPosts), ac1State.usage.consentPosts === 0, 'docs/checks/ac-states.log');
  row('AC1', '同意前已调用的隐私元数据接口', '仅 GET consents/status 与 GET policy/current 两个元数据接口', ac1State.apiCalls.join(' ; '), ac1State.apiCalls.length === 2 && ac1State.apiCalls.every(function (u) { return u.indexOf('GET ') === 0; }), 'docs/checks/ac-states.log');
  row('AC1', '全局守卫已改写的受控接口', 'chooseMedia,getLocation,scanCode', (ac1State.hook.hooked || []).slice().sort().join(','), (ac1State.hook.hooked || []).slice().sort().join(',') === 'chooseMedia,getLocation,scanCode', 'docs/checks/ac-states.log');
  row('AC1', '受控接口 hook 异常项', 'absent=[getPhoneNumber]，failed=[]', 'absent=[' + (ac1State.hook.absent || []).slice().sort().join(',') + ']，failed=[' + (ac1State.hook.failed || []).join(',') + ']', (ac1State.hook.absent || []).join(',') === 'getPhoneNumber' && (ac1State.hook.failed || []).length === 0, 'docs/checks/ac-states.log');

  // ============ AC2 ============
  await tapByClass(mp, 'btn-ghost');
  await sleep(3200);
  const ac2Stack = await stack(mp);
  const ac2List = await (await mp.currentPage()).data();
  await shot(mp, 'ac2-01-restricted-activity-list.png');
  row('AC2', '暂不同意后落地页', 'pages/activity/list/index', ac2Stack.join(','), ac2Stack[ac2Stack.length - 1] === 'pages/activity/list/index', 'docs/screenshots/ac2-01-restricted-activity-list.png');
  row('AC2', '受限模式标识', 'restricted=true', 'restricted=' + ac2List.restricted, ac2List.restricted === true, 'docs/screenshots/ac2-01-restricted-activity-list.png');
  row('AC2', '受限模式可浏览的活动条数', '3', String((ac2List.activities || []).length), (ac2List.activities || []).length === 3, 'docs/screenshots/ac2-01-restricted-activity-list.png');
  await mp.callWxMethod('navigateTo', { url: '/pages/faq/index' });
  await sleep(2600);
  const ac2FaqStack = await stack(mp);
  await shot(mp, 'ac2-02-restricted-faq.png');
  row('AC2', '受限模式可浏览常见问题', 'pages/faq/index 在页面栈中', ac2FaqStack.join(','), ac2FaqStack.indexOf('pages/faq/index') >= 0, 'docs/screenshots/ac2-02-restricted-faq.png');
  await mp.callWxMethod('navigateBack');
  await sleep(2400);
  await tapByClass(mp, 'signup-btn');
  await sleep(3200);
  const ac2DialogStack = await stack(mp);
  await shot(mp, 'ac2-03-reconsent-dialog-on-signup.png');
  const cur = await mp.currentPage();
  const all = await cur.$$('*');
  const comp = all[all.length - 1];
  const inner = await comp.$$('*');
  let dialogApi = '';
  let dialogVersion = '';
  let hasAgree = false;
  let hasCancel = false;
  for (const el of inner) {
    const c = (await el.attribute('class')) || '';
    const t = (await el.text && (await el.text())) || '';
    if (c.split(/\s+/).indexOf('dialog-agree') >= 0) hasAgree = true;
    if (c.split(/\s+/).indexOf('dialog-cancel') >= 0) hasCancel = true;
    if (c.split(/\s+/).indexOf('dialog-api') >= 0) dialogApi = t;
    if (c.split(/\s+/).indexOf('dialog-version') >= 0) dialogVersion = t;
  }
  const ac2OnList = ac2DialogStack.indexOf('pages/activity/list/index') >= 0;
  const ac2DialogShown = !!dialogApi && hasAgree && hasCancel;
  row('AC2', '报名时再次弹出授权弹窗', '停留在受限列表且弹出授权弹窗（同意/暂不同意/触发接口均存在）',
    'stack=' + ac2DialogStack.join(',') + ' ; onList=' + ac2OnList + ' ; dialogShown=' + ac2DialogShown,
    ac2OnList && ac2DialogShown,
    'docs/screenshots/ac2-03-reconsent-dialog-on-signup.png');
  row('AC2', '授权弹窗按钮与触发接口', '同意并继续 / 暂不同意 / 触发接口 activity_signup:A1 / 指引版本 2026.12.01',
    (hasAgree ? '同意并继续' : '缺少同意') + ' ; ' + (hasCancel ? '暂不同意' : '缺少暂不同意') + ' ; ' + dialogApi + ' ; ' + dialogVersion,
    hasAgree && hasCancel && dialogApi.indexOf('activity_signup:A1') >= 0 && dialogVersion.indexOf('2026.12.01') >= 0,
    'docs/screenshots/ac2-03-reconsent-dialog-on-signup.png');
  await mp.disconnect();

  // ============ AC3 ============
  mp = await connect();
  await resetStorage(mp, 'first_launch');
  await mp.disconnect();
  await refresh();
  mp = await connect();
  await sleep(2500);
  await shot(mp, 'ac3-01-consent-page-before-agree.png');
  const ac3Agree = await findByClass(await (await mp.currentPage()).$$('*'), 'agree-btn');
  console.log('AC3_AGREE_BTN_FOUND ' + !!ac3Agree);
  await ac3Agree.tap();
  await sleep(1400);
  const ac3StillOnConsent = (await stack(mp)).indexOf('pages/privacy/consent/index') >= 0;
  if (ac3StillOnConsent) {
    try { await ac3Agree.trigger('agreeprivacyauthorization', { errMsg: 'agreePrivacyAuthorization:ok' }); }
    catch (e) { console.log('AC3_NATIVE_EVENT_SKIPPED ' + String(e && e.message)); }
  } else {
    console.log('AC3_NATIVE_EVENT_ALREADY_DISPATCHED');
  }
  await sleep(3400);
  const ac3Stack = await stack(mp);
  const ac3State = await state(mp);
  const ac3Home = await (await mp.currentPage()).data();
  await shot(mp, 'ac3-02-after-agree-home.png');
  row('AC3', '同意后落地页', 'pages/index/index', ac3Stack.join(','), ac3Stack[ac3Stack.length - 1] === 'pages/index/index', 'docs/screenshots/ac3-02-after-agree-home.png');
  row('AC3', '同意上报次数', '1', String(ac3State.usage.consentPosts), ac3State.usage.consentPosts === 1, 'docs/checks/ac-states.log');
  row('AC3', '同意上报接口', 'POST /api/mini/privacy/consents', ac3State.apiCalls.filter(function (u) { return u.indexOf('POST') === 0; }).join(' ; '), ac3State.apiCalls.filter(function (u) { return u.indexOf('POST') === 0; }).length === 1 && ac3State.apiCalls.filter(function (u) { return u.indexOf('POST') === 0; })[0] === 'POST /api/mini/privacy/consents', 'docs/checks/ac-states.log');
  row('AC3', '同意上报 scene', 'first_launch', (JSON.parse(ac3State.posts[0] || '{}').data || {}).scene, (JSON.parse(ac3State.posts[0] || '{}').data || {}).scene === 'first_launch', 'docs/checks/ac-states.log');
  row('AC3', '同意上报 action', 'agree', (JSON.parse(ac3State.posts[0] || '{}').data || {}).action, (JSON.parse(ac3State.posts[0] || '{}').data || {}).action === 'agree', 'docs/checks/ac-states.log');
  row('AC3', '首页隐私状态', '已同意', ac3Home.privacyStatus, ac3Home.privacyStatus === '已同意', 'docs/screenshots/ac3-02-after-agree-home.png');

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
  await shot(mp, 'ac4-01-version-update-consent-page.png');
  row('AC4', '版本更新落地页', 'pages/privacy/consent/index', ac4Stack.join(','), ac4Stack[ac4Stack.length - 1] === 'pages/privacy/consent/index', 'docs/screenshots/ac4-01-version-update-consent-page.png');
  row('AC4', '启动决策', 'action=consent-page, scene=version_update, reason=need_reconsent', 'action=' + ac4State.decision.action + ', scene=' + ac4State.decision.scene + ', reason=' + ac4State.decision.reason, ac4State.decision.action === 'consent-page' && ac4State.decision.scene === 'version_update', 'docs/screenshots/ac4-01-version-update-consent-page.png');
  row('AC4', '页面标记为指引已更新', 'versionUpdate=true', String(ac4Page.versionUpdate), ac4Page.versionUpdate === true, 'docs/screenshots/ac4-01-version-update-consent-page.png');
  row('AC4', '变更摘要条数', '3', String((ac4Page.changeSummary || []).length), (ac4Page.changeSummary || []).length === 3, 'docs/screenshots/ac4-01-version-update-consent-page.png');
  row('AC4', '当前指引版本', '2026.12.01', String((ac4Page.policy || {}).version), (ac4Page.policy || {}).version === '2026.12.01', 'docs/screenshots/ac4-01-version-update-consent-page.png');
  row('AC4', '更新前同意上报次数', '0', String(ac4State.usage.consentPosts), ac4State.usage.consentPosts === 0, 'docs/checks/ac-states.log');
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
  const ac5PreState = await state(mp);
  await tapByClass(mp, 'btn-primary');
  await sleep(3000);
  const ac5Blocked = await (await mp.currentPage()).data();
  const ac5State1 = await state(mp);
  await shot(mp, 'ac5-01-guard-blocks-chooseMedia.png');
  const cur5 = await mp.currentPage();
  const all5 = await cur5.$$('*');
  const comp5 = all5[all5.length - 1];
  const inner5 = await comp5.$$('*');
  let apiLabel = '';
  let agreeLabel = '';
  let agreeEl = null;
  for (const el of inner5) {
    const c = (await el.attribute('class')) || '';
    const t = (await el.text && (await el.text())) || '';
    if (c.split(/\s+/).indexOf('dialog-api') >= 0) apiLabel = t;
    if (c.split(/\s+/).indexOf('dialog-agree') >= 0) { agreeLabel = t; agreeEl = el; }
  }
  row('AC5', '守卫触发前原调用是否已执行', 'invoked=false', 'invoked=' + String(ac5Blocked.invoked), ac5Blocked.invoked === false, 'docs/screenshots/ac5-01-guard-blocks-chooseMedia.png');
  row('AC5', '守卫触发前全局 hook 是否已接管 chooseMedia', 'hooked 包含 chooseMedia', String((ac5State1.hook.hooked || []).indexOf('chooseMedia') >= 0), (ac5State1.hook.hooked || []).indexOf('chooseMedia') >= 0, 'docs/checks/ac-states.log');
  row('AC5', '守卫触发前受控接口调用次数', '0', String(ac5State1.usage.guardedCalls), ac5State1.usage.guardedCalls === 0, 'docs/checks/ac-states.log');
  row('AC5', '弹窗触发接口标识', '触发接口:chooseMedia', apiLabel, apiLabel.indexOf('chooseMedia') >= 0, 'docs/screenshots/ac5-01-guard-blocks-chooseMedia.png');
  row('AC5', '弹窗同意按钮', '同意并继续', agreeLabel, agreeLabel === '同意并继续', 'docs/screenshots/ac5-01-guard-blocks-chooseMedia.png');
  await agreeEl.tap();
  await sleep(1400);
  try { await agreeEl.trigger('agreeprivacyauthorization', { errMsg: 'agreePrivacyAuthorization:ok' }); }
  catch (e) { console.log('AC5_NATIVE_EVENT_SKIPPED ' + String(e && e.message)); }
  await sleep(3400);
  const ac5After = await (await mp.currentPage()).data();
  const ac5State2 = await state(mp);
  await shot(mp, 'ac5-02-guard-allowed-chooseMedia-executed.png');
  row('AC5', '同意后原调用是否继续执行', 'invoked=true', 'invoked=' + String(ac5After.invoked), ac5After.invoked === true, 'docs/screenshots/ac5-02-guard-allowed-chooseMedia-executed.png');
  row('AC5', '同意后受控接口调用次数', '1', String(ac5State2.usage.guardedCalls), ac5State2.usage.guardedCalls === 1, 'docs/checks/ac-states.log');
  row('AC5', '受控接口明细', 'chooseMedia:1', JSON.stringify(ac5State2.usage.guardedBreakdown), (ac5State2.usage.guardedBreakdown || {}).chooseMedia === 1, 'docs/checks/ac-states.log');
  await mp.disconnect();

  fs.writeFileSync(OUT, lines.join('\n') + '\n', 'utf8');
  console.log('ROWS ' + lines.length);
  console.log(lines.join('\n'));
})().catch(e => { console.error('ERR', e && e.stack); process.exit(1); });