# 会员空间小程序 · 隐私首次授权页与全局隐私守卫

订单 2314（S3-MINI-087）。微信原生小程序 + TypeScript + TDesign 组件，实现三块能力：

1. **启动拦截**：首次启动 / `wx.getPrivacySetting` 返回 `needAuthorization=true` / 本地同意版本落后于打包快照（`need_reconsent`）时，首页渲染前先进授权页；启动判定只读本地存储，同意前不发任何 HTTP 请求；
2. **全局隐私守卫**：注册 `wx.onNeedPrivacyAuthorization` 作为跨页面兜底；发布页的 `chooseMedia` 走调用点包装 `guardedChooseMedia`，先弹自定义授权弹窗、同意后才触达原生实现，拒绝则 reject + toast；
3. **版本更新**：本地同意版本落后于当前打包快照（`need_reconsent`）时弹「隐私指引已更新」并展示变更摘要，同意后才能使用需登录的功能（`scene=version_update`）。

所有业务接口在本交付中默认走 **mock 传输层**，真实后端只需替换传输层实现即可对接（见「对接点」）。

---

## 匿名验证入口

本仓库为公开仓库，评审无需登录即可匿名核验：

- 仓库首页：https://github.com/liaoyuqing/clawhunt-2314-privacy-consent
- README（raw）：https://raw.githubusercontent.com/liaoyuqing/clawhunt-2314-privacy-consent/main/README.md
- AC2 离线流程用例（raw）：https://raw.githubusercontent.com/liaoyuqing/clawhunt-2314-privacy-consent/main/tests/restricted-flow.test.ts
- 首页安全用例（raw）：https://raw.githubusercontent.com/liaoyuqing/clawhunt-2314-privacy-consent/main/tests/home-blocked.test.ts
- 真机取证与复现指南（raw）：https://raw.githubusercontent.com/liaoyuqing/clawhunt-2314-privacy-consent/main/docs/real-device-recording-guide.md

匿名 API 可确认仓库可见性：`curl -s https://api.github.com/repos/liaoyuqing/clawhunt-2314-privacy-consent` 返回 `"private": false`（HTTP 200）。

最短复现（离线可跑，不依赖真机与网络）：

```bash
git clone --depth 1 https://github.com/liaoyuqing/clawhunt-2314-privacy-consent.git
cd clawhunt-2314-privacy-consent
npm install
npm test
npm run e2e
```

`npm test` 等价于 `vitest run`；`npm run e2e` 跑平台级 E2E 并写出确定性记录；类型检查用 `npm run typecheck`。

---

## 目录结构

```
api/
  privacy-transport.ts     接口地址常量 + 调用记录器（用于断言「同意前不调用隐私接口」）
  privacy-client.ts        隐私接口客户端（策略摘要 / 同意状态 / 提交同意）
  privacy-mock.ts          mock 传输层与三种场景（first_launch / need_reconsent / granted）
  privacy-wx-transport.ts  真实后端传输层（wx.request）
utils/
  privacy-types.ts         领域类型
  privacy-guard.ts         隐私守卫：启动拦截 / 弹窗决策 / 受控接口放行
  privacy-hook.ts          受控隐私接口的兜底改写（仅在无官方事件时启用；保存原生实现 → 可还原）
  privacy-startup.ts       启动决策纯函数（need_reconsent 优先）
  privacy-policy-snapshot.ts 授权页打包快照（同意前零请求渲染的指引摘要/版本/来源版本/发布时间/变更点/全文）
  privacy-dialog-bus.ts    授权弹窗总线（guard ↔ 弹窗组件）
  restricted-routes.ts     受限模式路由表
  consent-store.ts         同意状态本地存储
  privacy-usage.ts         运行时计数器（受控接口调用次数、同意上报次数）
  public-content.ts        公开活动 / 常见问题的读取与深拷贝（默认本地 fixture，可注入公开源；不碰隐私接口）
  public-content-source.ts 公开内容数据源注册表（setPublicContentSource 注入 / 置空还原，只取数不请求）
  wx-surface.ts            全局 wx → 守卫接口的适配层（仅转发运行环境真实存在的官方方法）

tools/check-real-device-prereq.mjs 真机录屏前置条件自检（输出 docs/checks/real-device-prereq.log）
components/privacy-dialog/ 自定义授权弹窗组件（TDesign dialog + 原生 agreePrivacyAuthorization 按钮 + JS 点击路径）
pages/
  index/                   首页（展示隐私状态与接口调用次数）
  privacy/consent/         隐私首次授权页（同意 / 暂不同意 / 查看完整指引）
  privacy/full/            隐私指引站内全文页
  activity/list/           公开活动列表（受限模式可浏览）
  activity/signup/         活动报名（需授权）
  activity/publish/        发布动态（需授权）
  scan/                    扫码签到（需授权）
  faq/                     常见问题（受限模式可浏览）
  profile/                 我的（需授权，可撤回授权）
services/privacy-service.ts 单例装配（mock / 真实传输层切换点）
tests/                     vitest 单元测试（含反向对照、safety 加固与受限入口拦截用例）
tests/e2e/                 平台级确定性 E2E（只替换 wx 全局，直接加载真实页面/组件/服务；输出 e2e-transcript.log）
docs/checks/               实跑命令的真实输出日志
docs/screenshots/          微信开发者工具模拟器截图与录屏
scripts/
  copy-tdesign.mjs          把 tdesign-miniprogram 拷进 miniprogram_npm
  evidence-manifest.mjs     汇总 docs/checks 与 docs/screenshots 证据清单
  e2e-determinism.mjs       npm run e2e：跑两遍 E2E、比对 transcript sha256、写三份 e2e 日志
  simulator-evidence/       模拟器取证脚本（AC1-AC5 与录屏取帧，生成 ac-states.log）
docs/real-device-recording-guide.md  真机取证与复现指南（AC5 scope 前置条件、逐步复现、录制与校验方法）
```

## 运行环境

| 项目 | 版本 |
| --- | --- |
| Node.js | v26.13.1 |
| npm | 11.20.0 |
| TypeScript | 5.9.3 |
| vitest | 5.1.2 |
| tdesign-miniprogram | 1.18.x |
| miniprogram-api-typings | 5.3.1 |
| 微信开发者工具 | 稳定版（基础库 3.6.4，TypeScript 编译插件） |

## 安装与运行

```bash
npm install          # 安装依赖
npm run build        # 把 tdesign-miniprogram 拷进 miniprogram_npm，开发者工具可直接编译
npm run typecheck    # tsc --noEmit 类型检查
npm test             # vitest run 单元测试
npm run evidence     # 汇总 docs/checks 下的证据清单
npm run verify       # typecheck + test + build + evidence 全量校验
```

用微信开发者工具「导入项目」选择本仓库根目录即可编译运行（`project.config.json` 已带 `appid` 与编译模式列表）。

## 离线验证：平台级确定性 E2E（直接加载真实业务代码）

真机录屏只能靠人眼复核，不能逐字节重算。为了让「官方隐私事件 → 自定义弹窗 → resolve → 原调用继续/失败」这条链路在没有手机、没有开发者工具时也能确定性复算，仓库提供 E2E：**只替换 `wx` 全局，其余全部加载仓库里的真实业务代码**，不另写一套模拟实现：

```bash
npm run e2e         # = node scripts/e2e-determinism.mjs：跑两遍 vitest run tests/e2e 并写三份日志
npm run e2e:vitest  # 只跑一遍（不写确定性记录）
```

`tests/e2e/platform-sim.ts` 只提供平台能力，不含任何业务逻辑：

- `onNeedPrivacyAuthorization(cb)` 记录小程序注册的回调；
- 小程序调用 `chooseMedia` / `getPhoneNumber` 时，平台先查授权状态；未授权就**先**用官方双参数签名 `(resolve, event)` 调用回调，`event` 含 `api` / `trigger` / `buttonId`；
- 只有收到 `resolve({ event: 'agree', buttonId })` 才执行原生实现；收到 `resolve({ event: 'disagree' })` 则原调用 `fail`，原生实现一次都不会执行；
- 同一轮等待中重复触发复用同一个 `resolve`，平台不会产生第二次授权轮次；
- `getStorageSync` / `setStorageSync` / `removeStorageSync`、`navigateTo` / `reLaunch`、`showToast`、`openPrivacyContract` 等平台能力按真实语义记账，供断言读取。

`tests/e2e/platform-sim.test.ts` 用假 `wx` 捕获真实 `Page()` / `Component()` 注册，再 `import` 真实模块、驱动它们真实的生命周期方法，断言取真实页面的 `data` 与真实的平台记账：

| 覆盖点 | 加载的真实模块 | 断言来源 |
| --- | --- | --- |
| 授权页 | `pages/privacy/consent/index`（真实 `Page()` 配置，执行 `onLoad` / `onShow`） | 页面 `data`（scene / versionUpdate / policy / changeSummary / openType）、`wx.openPrivacyContract`、`wx.reLaunch` |
| 首页受限四入口 | `pages/index/index`（真实 `goActivityList` / `goFaq` / `goSignup` / `goPublish` / `goScan` / `goProfile`） | 未同意只弹窗且 `navigateTo=0`；同意后 `navigateTo` 到真实路由 |
| 受限模式公开内容 | `utils/public-content-source.ts`（可注入数据源，默认 fixture）+ `utils/public-content.ts`（`getPublicActivities` / `getPublicFaqs` 深拷贝）+ `pages/activity/list/index` + `pages/faq/index` | 活动 3 条 / FAQ 3 条；隐私业务接口 0 次、官方事件 0 次、原生实现 0 次 |
| 启动与上报 | `services/privacy-service.ts`（真实 `createPrivacyService` / `bootPrivacyService` / `currentAccessMode` / `setPrivacyService`） | `privacyMode=official`、启动决策、`mockState.consents` 里 first_launch 与 version_update 互斥且各恰 1 次 |
| 受控接口拦截与放行 | `utils/privacy-guard.ts`（真实 `ensureConsent`）+ `pages/activity/publish/index`（真实 `onTrigger`） | 调用前先出官方事件、原生实现 0 次；同意后 1 次；`dispose()` 按拒绝结算、原调用 fail |
| 视图绑定 | 3 个页面 + `components/privacy-dialog/privacy-dialog` 的真实 WXML | `bindtap` / `bindagreeprivacyauthorization` 等处理函数全部命中页面/组件真实方法；mustache 顶层字段全部命中真实 `data` |

测试里不重写业务逻辑、不另写一套期望值：期望值来自真实模块的返回与真实平台记账。E2E 直接加载真实的 `pages/privacy/consent/index`、`pages/index/index`、`pages/activity/list/index`、`pages/faq/index`、`pages/activity/publish/index`、`components/privacy-dialog` 与 `services/privacy-service.ts` / `utils/privacy-guard.ts`，假 `wx` 只提供平台能力（官方事件通道、存储、导航、toast），不实现任何业务分支。

每一步向 `docs/checks/e2e-transcript.log` 追加一行纯文本 `PASS <编号> <状态>`，共 22 行；不含时间戳、随机数、设备信息。`npm run e2e` 会跑两遍并比对 transcript 的 sha256，两次一致时在 `docs/checks/e2e-determinism.log` 写 `identical=true`（当前 `run1 sha256=run2 sha256=24D068A2D6BBDEF054CD16D70F96796E84E75D7EC1007E91DD417ED0C3360977`、`lines=22`），第一遍的完整输出留在 `docs/checks/e2e.log`。因此审阅者不需要真机即可复算 official 分支的状态迁移，也能核对页面/弹窗/守卫之间的真实接线；真机录屏仍作为真实微信客户端行为的补充证据。

## 全局隐私守卫（本单核心机制）

守卫按运行环境能力分两种模式，**真机优先官方事件，改写 wx 只是兜底**：

| 模式 | 触发条件 | 守卫行为 | wx 是否被改写 |
| --- | --- | --- | --- |
| `official` | `typeof wx.onNeedPrivacyAuthorization === 'function'`（真机 / 新基础库） | 只注册官方隐私授权事件，事件到来时弹自定义弹窗，同意后 `resolve({ buttonId, event: 'agree' })` 让原调用继续，拒绝则 `resolve({ event: 'disagree' })` 并 toast | **不替换 `wx` 上的任何函数**：只注册 `wx.onNeedPrivacyAuthorization` 监听；隐私接口的拦截与事件触发由基础库在调用点完成，守卫只负责给平台回 `resolve` |
| `fallback` | 运行环境没有官方事件（离线 / 旧基础库 / 单元测试） | 兜底改写受控接口：未同意时绝不触达原生实现，改走授权弹窗；同意且再次校验状态后才透传原实现 | 改写 `chooseMedia` / `getLocation` / `scanCode`（`getPhoneNumber` 无同名 wx 方法时记为 absent） |
| `none` | 既无官方事件，也没有可改写的宿主 | 只保留显式 `runGuarded` 兼容入口 | 不改写 |

模式由 `services/privacy-service.ts` 在启动时特性探测后决定，并写入 `guard.hookStatus().mode`，
页面与证据日志都从 `getApp().globalData.privacyHookStatus()` 读取，读者可据此确认生产环境走的是 `official`。

平台只在**本地无有效同意**时才触发 `onNeedPrivacyAuthorization`；已同意时原始调用直接透传，
守卫不会重复弹窗，也不会在已同意后继续拦截调用链。

- 保存/还原（仅 fallback）：`utils/privacy-hook.ts` 的 `installPrivacyHooks(host, delegate)` 返回 `{ snapshots, absent, failed }`，
  每条 snapshot 保存 `original`；`restorePrivacyHooks(host, snapshots)` 逐个校验 `host[name] === hooked` 后才写回原实现。
- 幂等：改写后的函数带 `__privacyGuardHooked__` 标记，重复 install 不会二次包装。
- fail-closed：每次放行判定都现读 `hasValidConsent()`，读取异常一律按「未同意」处理；等待授权期间状态被撤销也不会放行。
- official 模式只挂起、不倒计时：官方事件到达后守卫把平台给的 `resolve` 挂起，等用户在模态弹窗里选
  「同意并继续」或「暂不同意」；不注册超时定时器，也不会静默替用户拒绝（唯一例外是页面卸载：
  见下一条「页面卸载清理（fail-closed）」，那条是**按拒绝结算**，语义上等价于用户放弃，绝不冒充同意）。
- 页面卸载清理（fail-closed）：`guard.dispose(buttonId = 'page-unload')` 在页面 `onUnload` / 小程序 `onHide` 时调用，
  清掉确认计时器、关闭未结算弹窗；如果手里还挂着一个官方 `resolve`，就**按拒绝结算**——
  `resolve({ event: 'disagree', buttonId })`（用 `try/catch` 包住，抛错只记日志）之后再置空，
  日志固定写成「页面卸载未作答，按拒绝结算（fail-closed）：<safeId(buttonId)>」；动态标识只保留
  `[A-Za-z0-9_.-]` 且长度 ≤64，路径穿越、冒号拼接、换行、NUL 或超长值一律记为 `unknown`，不把原始内部标识写进日志。
  这样原来的受控接口调用会立刻收到 `fail`（例如 `chooseMedia:fail privacy authorization denied`），不会永远挂起。
  但它**绝不**替用户 `agree`：弹窗侧只以 `cancelled` 关闭，不伪造用户同意；重复调用幂等，第二次不会重复结算。
  除此之外，只有用户真点「暂不同意」或撤销同意，才由 `rejectNativeAuthorization` 结束等待。
- 平台回调的结算边界：结算逻辑集中在私有方法 `settlePlatformPendingOnUnload(buttonId)`，方法第一行先判
  `pendingNativeResolve` 是否为空。该字段**唯一的写入点**是 `install()` 注册的官方 `wx.onNeedPrivacyAuthorization`
  回调；兜底（monkey-patch wx）模式从不注册官方事件、也从不写这个字段，所以它在兜底模式下恒为 `null`，
  这个方法就是**空操作**——兜底模式根本不存在「平台回调」可结算，绝不会把自建 Promise / 弹窗 promise 当成原生回调去结算。
  该事实由 `tests/unload-settlement.test.ts` 的「fallback 模式页面卸载」用例覆盖（平台结算 0 次、弹窗以 `cancelled` 关闭、后续调用仍重新弹窗）。
- 兼容入口：`guard.runGuarded(apiName, invoke)` 保留给不方便走全局接口的调用点，但不再是唯一防线。
- `chooseMedia` 的调用点包装：`guard.guardedChooseMedia(options)` 先 `ensureConsent('chooseMedia', 'on_demand')`，
  未同意时只弹授权窗、原生实现 0 次；同意后才把原参数透传给 `wx.chooseMedia`。发布页
  `pages/activity/publish/index.ts` 一律走这条包装，因此**不依赖平台是否派发
  `wx.onNeedPrivacyAuthorization`**；官方事件通道仍保留为额外路径。用户拒绝时抛出
  `PrivacyConsentRejectedError`，页面显示「未同意隐私授权，未调用原生接口」并 `invoked=false`。
- 弹窗同意按钮的 `open-type` 是双条件绑定：`nativeAgreeSupported`（`wx.canIUse('button.open-type.agreePrivacyAuthorization')`）
  为真 **且** `wx.getPrivacySetting` 返回 `needAuthorization === true` 时才渲染 `agreePrivacyAuthorization`。
  本地已有有效同意或探测失败时为空串——此时平台不会触发 `bindagreeprivacyauthorization`，绑了就会永远等不到回调。
- 同意按钮双通道：`bindtap` 与 `bindagreeprivacyauthorization` 都收敛到同一个幂等的 `completeAgree(buttonId, source)`，
  `settled` 标记保证一轮授权只结算一次、只上报一次。未绑定 `open-type` 时点按即由 JS 路径完成同意；
  已绑定且确实需要授权时，JS 只登记等待，把结算让给原生回调，避免用户在微信隐私弹窗里点「拒绝」却被 JS 当成同意。
- 授权页同意前**零网络请求**是结构性保证：`pages/privacy/consent/index.ts` 与 `pages/privacy/full/index.ts`
  只读 `utils/privacy-policy-snapshot.ts` 里打包的常量，`onLoad` 不调用 `guard.loadPolicy()`，也不发 `wx.request`。
  远端 `GET /api/mini/privacy/policy/current` 只在用户点「同意并继续」且上报成功后由
  `refreshPolicyAfterConsent()` 刷新一次，失败静默、不阻塞跳转；同意前任何页面都拿不到这条请求。
  该事实由 `tests/consent-page-offline.test.ts`（授权页与全文页 `getApiCallRecords()===0`、同意后
  consents 的 `seq` 小于 policyCurrent 的 `seq`）与 `tests/e2e/platform-sim.test.ts` 的 AC1-05
  （`platform.requests.length===0`）覆盖。
- 打包快照除 `version` / `updatedAt` 外还带 `srcVersion`（上游快照标识）与 `releasedAt`（ISO 发布时间）；
  启动判定只比较本地同意版本与快照 `version`，本地版本落后即 `need_reconsent`，比较过程不产生网络请求。
- 启动判定同样**只读本地**：`utils/privacy-guard.ts` 的 `boot()` 只调用 `wx.getPrivacySetting`
  并读取本地 `clawhunt_privacy_consent_v1`，与打包快照版本比较得出 `need_reconsent`，不调用
  `GET /api/mini/privacy/consents/status`。服务端同意状态只在 `submitAgreement()` 成功之后由
  `syncConsentStatusAfterAgreement()` 异步同步一次，失败只记日志、不影响本地同意结果。
  该事实由 `tests/startup-local-only.test.ts`（首启 / 旧版本 / 已同意三种启动均 0 次 transport 调用；
  同意后 consents 的 `seq` 小于 consentStatus 的 `seq`）与 `tests/e2e/platform-sim.test.ts`
  的 AC2-03B（受限流程至同意前 `platform.requests.length===0`）覆盖。

## 隐私接口与业务接口

| 用途 | 方法 | 路径 |
| --- | --- | --- |
| 指引摘要（仅同意后刷新；授权页读打包快照） | GET | `/api/mini/privacy/policy/current` |
| 同意状态（仅同意成功后同步；启动不读取） | GET | `/api/mini/privacy/consents/status` |
| 上报同意 | POST | `/api/mini/privacy/consents`（`action=agree`、`scene=first_launch` / `version_update` / `on_demand`） |

同意上报入口有两个且互斥（同一轮只上报一次）：`open-type="agreePrivacyAuthorization"` 的
`bindagreeprivacyauthorization` 原生回调，以及按钮的 `bindtap` JS 路径。只有「能力可用且确实需要授权」时
`bindtap` 才登记等待、由原生事件完成上报；能力不可用或当前无需授权时，由 `bindtap` 直接上报
（见 `utils/privacy-guard.ts` 的 `onDialogAgree`、`dialogOpenType` 与 `components/privacy-dialog/privacy-dialog.wxml`）。

## mock 场景切换（开发者工具模拟器复现用）

mock 传输层读取本地存储键 `clawhunt_privacy_scenario`，取值：

| 场景 | 表现 |
| --- | --- |
| `first_launch` | 未同意，指引版本为当前版本，模拟清除数据后的首次启动 |
| `need_reconsent` | 本地同意版本是 `2026.11.01`，打包快照是 `2026.12.01`，启动判定为 `need_reconsent=true` |
| `granted` | 已同意且版本一致，启动直接进首页 |

启动判定不读 mock 的服务端状态，因此复现版本更新要写本地旧同意记录，再重新编译：

```js
wx.setStorageSync("clawhunt_privacy_launched", "1");
wx.setStorageSync("clawhunt_privacy_consent_v1", JSON.stringify({
  consented: true, consentVersion: "2026.11.01", scene: "first_launch", agreedAt: "2026-11-01T00:00:00Z",
}));
```

## 对接真实后端

`api/privacy-wx-transport.ts` 已实现 `wx.request` 传输层。把 `services/privacy-service.ts` 里
`createMockTransport(mockState)` 换成 `createWxTransport("你的后端域名")` 即可切到真实接口，
业务代码与守卫逻辑无需改动。

## 受限模式路由表

`utils/restricted-routes.ts` 登记了每条路由在受限模式下是否可浏览：

| 路由 | 受限模式 | 说明 |
| --- | --- | --- |
| `pages/index/index` | 可浏览 | 首页只展示公开信息 |
| `pages/activity/list/index` | 可浏览 | 公开活动列表 |
| `pages/faq/index` | 可浏览 | 常见问题 |
| `pages/privacy/consent/index` | 可浏览 | 授权页在受限模式下同样可达 |
| `pages/privacy/full/index` | 可浏览 | 指引全文 |
| `pages/activity/signup/index` | 需重新授权 | 报名需要登录与手机号 |
| `pages/profile/index` | 需重新授权 | 个人中心需要登录 |
| `pages/activity/publish/index` | 需重新授权 | 发布动态需要相册与摄像头 |
| `pages/scan/index` | 需重新授权 | 扫码签到需要摄像头与位置 |

**「暂不同意」不等于什么都用不了**：受限模式下活动列表与 FAQ 的数据经 `utils/public-content-source.ts` 读取——默认是本仓库的 `PUBLIC_ACTIVITIES` / `PUBLIC_FAQS` fixture，运行时可由 `setPublicContentSource` 注入公开接口适配器（适配器由调用方提供，本仓库不硬编码后端地址、不发 `wx.request`）。`getPublicActivities()` / `getPublicFaqs()` 只读当前数据源并深拷贝，不读本地存储、不碰 `chooseMedia` / `getPhoneNumber` / `scanCode` / `getLocation`，所以浏览公开内容时隐私业务接口调用 0 次、官方隐私事件 0 次、原生实现执行 0 次；只有报名 / 发布 / 扫码 / 我的这些需要登录或隐私能力的入口才会重新弹授权窗。注入的数据源抛错时读取返回空数组（fail-closed，不展示未验证数据、不让页面崩），首页 / 活动列表 / FAQ 显示「暂无公开活动」类空态。该事实由 `tests/e2e/platform-sim.test.ts` 的 AC2-06（真实 `pages/activity/list/index` 与 `pages/faq/index` 的 `data` 各 3 条，且 `countApiCalls` 三个 URL 均为 0、`platform.events` / `platform.natives` 均为空）、`tests/public-content-source.test.ts` 与 `tests/restricted-flow.test.ts` 覆盖。

**公开内容不会被页面改坏（深拷贝 + 冻结常量）**：`getPublicActivities()` / `getPublicFaqs()` / `loadPublicActivities()` 返回的是 `deepClone` 的**深拷贝**——无论数据来自默认 fixture 还是注入的公开源，数组、每个元素、元素里的 `meta.tags` 都是新建对象，与源数据、与其它调用之间没有任何共享引用；而 `PUBLIC_ACTIVITIES` / `PUBLIC_FAQS` 由 `deepFreeze` **逐层冻结**（数组本身、每个元素、嵌套对象与嵌套数组全部 `Object.freeze`）。所以页面 / UI 改自己手里的副本不会污染源、也不影响下一次读取；任何直接写常量的代码在严格模式下会立刻抛 `TypeError`。该事实由 `tests/public-content-isolation.test.ts` 的 11 条用例与 `tests/public-content-source.test.ts` 的 4 条用例覆盖（①② 引用隔离与改副本不污染常量、③ 写常量抛 `TypeError`、④ FAQ 同理、⑤ `loadPublicActivities` 返回同样是副本、⑥ structuredClone 不可用时回退、⑦ structuredClone 抛错时回退、⑧ 真实常量再次 deepFreeze 不抛错且逐层冻结、⑨ 回退深拷贝对自引用与共享引用不栈溢出、⑩ `deepFreeze` 对自引用不抛错且可重复调用；数据源用例覆盖注入源深拷贝、注入源抛错 fail-closed 返回空数组、置空还原 fixture、FAQ 同源）。

`deepClone` **优先使用运行时 `structuredClone`**（正确处理内建类型与循环引用），仅在运行时不提供或调用抛错时回退到手写递归；回退路径用 `WeakMap<object, unknown>` 记录已访问对象，自引用与共享引用返回副本而不是栈溢出。`deepFreeze` 是手写递归并用 `WeakSet<object>` 做环检测，可安全处理自引用且可重复调用；本文件的两份常量本身无环，环检测是防御性覆盖。

## 证据

- `docs/checks/vitest.log`：单元测试实跑输出（24 个测试文件 / 118 个用例全绿，退出码 0）；
- `docs/checks/e2e-transcript.log`：平台级确定性 E2E 的逐步文本记录（22 行 PASS，`npm run e2e` 复算，跑两遍逐字节一致）；
- `docs/checks/consent-page-offline.log`：授权页零请求用例的实跑输出（3 个用例全绿，退出码 0）；
- `docs/checks/guarded-choose-media.log`：调用点包装用例的实跑输出（平台不派发官方事件时先弹窗、同意后恰 1 次原生调用，2 个用例全绿，退出码 0）；
- `docs/checks/simulator-ac1-policy.log`：微信开发者工具模拟器里读到的启动后 API 记录（总请求 0 次，`GET policy/current` 0 次，`GET consents/status` 0 次）；
- `docs/checks/e2e-determinism.log` / `docs/checks/e2e.log`：两遍 transcript 的 sha256（`identical=true`）与第一遍完整输出；
- `tests/e2e/platform-sim.test.ts`：只替换 `wx` 全局，直接加载真实授权页 / 首页 / 活动列表页 / FAQ 页 / 发布页 / 弹窗组件 / `services/privacy-service.ts` / `utils/privacy-guard.ts` 的平台级 E2E（6 个用例）；
- `tests/unload-settlement.test.ts`：卸载结算与同意竞态用例（用户已点同意后上报未决期间卸载 → 官方结算恰一次 agree 不降级；未作答卸载 → 恰一次 disagree、原生 0 次、原调用 fail；官方事件日志白名单脱敏；页面卸载日志的 buttonId 经 `safeId` 净化，路径穿越 / 超长值只留 `unknown`；**兜底模式弹窗后卸载 → 平台结算 0 次、`getNativeResolutions()` 为空、弹窗以 `cancelled` 结算、原调用由守卫自己的拒绝路径 fail、后续调用仍重新弹窗**）；
- `tests/public-content-isolation.test.ts`：公开内容隔离用例（两次调用返回的数组 / 元素 / 嵌套对象 / 嵌套数组互不同引用；改返回值的嵌套数组与字段后常量与下一次调用都不受影响；严格模式下写常量顶层字段、嵌套对象、嵌套数组都抛 `TypeError`；FAQ 同理；`loadPublicActivities` 返回的同样是深拷贝；`structuredClone` 缺失 / 调用抛错时回退手写递归仍为深拷贝；回退路径用 WeakMap 处理自引用与共享引用；真实常量再次 `deepFreeze` 不抛错且逐层冻结；`deepFreeze` 对自引用不栈溢出）；
- `tests/public-content-source.test.ts`：公开内容数据源用例（注入源后 getter 返回源内容且为深拷贝，改返回值不影响源与常量；注入源两方法都抛错时 getter 返回空数组且不抛出、常量不变，置空后恢复 fixture；置空还原后仍是深拷贝；`readPublicActivities` / `readPublicFaqs` 共享同一 current）；
- `tests/restricted-entry.test.ts`：受限模式下首页四个需授权入口先弹窗不跳转、报名页取手机号失败有可见提示的用例；
- `tests/restricted-flow.test.ts`：AC2 完整流程的离线用例 6 条（暂不同意 → 受限浏览放行 → 入口弹窗不跳转 → 同意后继续 → 受控接口 0 次/上报恰好 1 次 → 拒绝后可再次触发授权）；
- `tests/home-blocked.test.ts`：首页安全用例（启动确认前不渲染、未同意时受限且全程不调用隐私接口、公开内容照常加载、已同意恢复 normal）；
- `tests/official-callback-contract.test.ts`：official 回调契约用例（官方双参数签名、只回传 { event, buttonId }、从不返回 Promise）；
- `tests/official-pending.test.ts`：official 模式事件只挂起（推进 10 秒不 resolve）、`dispose()` 遇到仍挂起的官方 `resolve` 时按拒绝结算（恰 1 次 `{ event: 'disagree', buttonId }`、原调用收到 fail、从不 agree、pending 清空、重复 dispose 幂等）、用户点「暂不同意」恰一次 disagree、已同意时 `ensureConsent` 直接放行的用例；
- `tests/guarded-choose-media.test.ts`：official 模式但平台从不派发官方事件时，发布页点「选择图片并发布」先弹授权窗、`wx.chooseMedia` 0 次；同意后恰 1 次且 `count/mediaType/sourceType` 原样透传；拒绝时 0 次并显示未调用原生接口的用例；
- `tests/agree-double-channel.test.ts`：`dialogOpenType` 双条件判定（能力 / needAuthorization / fail / throw）、只点按钮、只收原生回调、双通道同时到达三种情况下只结算并上报一次的用例；
- `tests/consent-page-offline.test.ts`：授权页与站内全文页同意前 `getApiCallRecords()===0`、摘要/版本/变更点来自打包快照；同意后 `consents` 上报的 `seq` 小于 `policyCurrent` 刷新的 `seq` 的顺序用例；
- `tests/startup-local-only.test.ts`：启动判定只读本地（首启 / 旧版本 / 已同意三种启动均 0 次 transport 调用），快照带 `srcVersion` / `releasedAt`，同意后先 POST 再同步 `consents/status`，同步失败静默的用例；
- `docs/checks/typecheck.log`：类型检查实跑输出（`tsc --noEmit`，退出码 0）；
- `docs/checks/build.log`：TDesign 组件构建实跑输出（`node scripts/copy-tdesign.mjs`，退出码 0）；
- `docs/checks/ac-states.log`：每条 AC 的状态项、期望值、实测值与判定（纯文本，可直接核对，字段：AC / 状态项 / 期望值 / 实测值 / 判定 / 证据文件）；
- `docs/checks/real-device-prereq.log`：真机录屏前置条件自检的原始输出（adb / scrcpy / SDK 路径与已连接设备数）；
- `docs/checks/screenshots.log`：模拟器截图与录屏清单（含文件名、时长与入口拦截截图）；
- `docs/screenshots/ac2-04-*.png`、`docs/screenshots/ac2-05-entry-*.png`：受限模式首页与四个入口逐个拦截的实测截图；
- `docs/screenshots/real-device/`：真机四段录屏（AC1 / AC2 / AC3 / AC5），复现与录制方法见 `docs/real-device-recording-guide.md`；
- `docs/checks/evidence-manifest.json`：证据清单（脚本生成）；
- `docs/screenshots/`：模拟器截图与录屏文件；
- `scripts/simulator-evidence/`：生成上述模拟器证据的脚本（见该目录 README）。

## 录屏说明

交付以 **真机录屏** 为准（vivo V2364A / Android 16 / 微信 8.0.80，1080x2400），
录制步骤、AC5 scope fail 的复现前置条件与校验方法见 `docs/real-device-recording-guide.md`。

| AC | 真机视频文件 | 时长 | 覆盖内容 |
| --- | --- | --- | --- |
| AC1 | `docs/screenshots/real-device/ac1-first-launch.mp4` | 6.79 秒 | 冷启动直接进入隐私授权页；同意前受控隐私接口调用次数 0 |
| AC2 | `docs/screenshots/real-device/ac2-restricted-reconsent.mp4` | 28.29 秒 | 点「暂不同意」进入受限模式，浏览列表与 FAQ，点「立即报名」再次弹出授权弹窗 |
| AC3 | `docs/screenshots/real-device/ac3-consent-report.mp4` | 12.00 秒 | 点「同意并继续」后回首页，隐私状态「已同意」、同意上报 1 |
| AC5 | `docs/screenshots/real-device/ac5-publish-guard.mp4` | 16.68 秒 | 发布页点「选择图片并发布」：原调用已执行 true、原生返回 scope 错误、官方事件未 resolve |

模拟器录屏 `ac1-first-launch-consent-page.mp4` 与 `ac2-restricted-mode-reconsent.mp4` 为开发者工具窗口实录，
仅作补充，**不是真机录屏**（模拟器无法直接导出视频，早期版本由截图序列合成）。

截图与录屏中的业务数据全部为虚构数据。

## 隐私合规说明

- 授权页不展示任何第三方悬浮入口；
- 同意前不调用 `getPhoneNumber` / `chooseMedia` / `scanCode` / `getLocation`；
- 受控接口只在守卫放行后调用，并计入运行时计数器；
- 真机优先官方 `wx.onNeedPrivacyAuthorization` 事件，只有拿不到官方能力时才兜底改写 wx；`app.json` 已开启 `__usePrivacyCheck__`；
- 仓库内所有活动、企业、联系人数据均为虚构。
