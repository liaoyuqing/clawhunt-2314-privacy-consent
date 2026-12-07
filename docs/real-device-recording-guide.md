# 真机取证与复现指南（订单 2314）

这份文档解决两个问题：

1. **复现 AC5 那段「原调用已放行、原生返回 fail」的现象**——它由小程序后台的隐私 scope 声明状态决定，不是代码缺陷；
2. **在真机上重新录制 AC1 / AC2 / AC3 / AC5 四段视频**——含设备事实、预览码生成、逐段操作与校验方法。

仓库内 `docs/screenshots/real-device/` 下的四段视频就是按本文步骤录制并校验后入库的。

---

## 一、复现 AC5 的 fail：后台未声明相册 / 摄像头 scope

### 现象

在发布动态页点「选择图片并发布」，页面四行诊断显示：

| 诊断行 | 未声明 scope 时的值 |
| --- | --- |
| 最近一次结果 | 失败：调用原生接口出错 |
| 原调用是否已执行 | true |
| 原生实现返回 | `chooseMedia:fail api scope is not declared in the privacy agreement` |
| 官方事件是否已 resolve | false |

### 原因

该小程序（AppID `wxe31bc806057b0c24`，开发版）在微信公众平台后台的
**设置 → 服务内容声明 → 用户隐私保护指引**里，没有勾选「相册（仅写入）」与「摄像头」。
微信因此拒绝 `wx.chooseMedia`，返回 `api scope is not declared in the privacy agreement`。

这行错误的含义是「当前小程序没有声明这个 scope」，不是「隐私守卫拦住了调用」：
守卫在官方事件模式下只注册 `wx.onNeedPrivacyAuthorization`，同意后把 `resolve({ event: 'agree' })` 交回原生，
原调用确实到达了 `wx.chooseMedia`（所以「原调用是否已执行 = true」），失败发生在微信侧。

**这段 fail 是后台配置态，不是代码缺陷。** 补齐声明后同一条路径即正常调起相册。

### 逐步复现（可照做）

1. 用该 AppID 的管理员微信登录 <https://mp.weixin.qq.com>；
2. 左侧菜单 **设置 → 服务内容声明 → 用户隐私保护指引**，点「编辑」；
3. 查看「相册（仅写入）」「摄像头」两项是否勾选，**记录当前状态**（这是复现的前提）；
4. 回到小程序，进入首页 → 点「发布动态」（未同意时会先弹隐私授权弹窗，同意后进入发布页）；
5. 点「选择图片并发布」，观察页面上的四行诊断；
6. 对照下表判断当前处于哪种状态。

| 后台 scope 声明 | 原调用是否已执行 | 原生实现返回 | 官方事件是否已 resolve | 结论 |
| --- | --- | --- | --- | --- |
| 未声明相册/摄像头 | true | `chooseMedia:fail api scope is not declared in the privacy agreement` | false | 守卫已放行，微信拒绝；属后台配置 |
| 已声明相册/摄像头 | true | `chooseMedia:ok`（用户取消则为 `chooseMedia:fail cancel`） | true | 全链路正常 |

> 补齐声明后保存并重新进入小程序即可看到行为变化，无需重新上传代码；
> 若后台提示需要重新提交隐私指引审核，按平台流程提交后等待生效。

### 交接说明

评审环境若使用同一个测试号，可直接观察上述 fail；若换成新 AppID，请先在小程序后台声明相册/摄像头 scope，
否则 AC5 的这段证据会表现为同样的平台错误，与本仓库代码无关。

---

## 二、真机录制：设备事实与四段视频

### 设备与环境

| 项目 | 值 |
| --- | --- |
| 设备型号 | vivo V2364A |
| 系统 | Android 16 |
| 屏幕（截屏逻辑分辨率） | 1080 x 2400 |
| 系统录屏分辨率 | 720 x 1600 |
| 微信 | 8.0.80 |
| 小程序形态 | 开发版（预览码），AppID `wxe31bc806057b0c24` |
| 业务数据 | 全部虚构 |

### 1. 生成预览码

```bash
# <开发者工具安装目录>/cli.bat 为微信开发者工具命令行入口（需先登录该 AppID 的管理员/开发者账号）
"<开发者工具安装目录>/cli.bat" preview \
  --project "<本仓库绝对路径>" \
  --qr-output "<输出目录>/2314-preview.png" \
  --qr-format image
```

- 命令返回 `preview success` 后，二维码图片写出成功；文件实际为 JPEG 编码，查看时把扩展名改成 `.jpg`；
- 二维码只能由手机微信扫描，无法用脚本代扫。

### 2. 重置隐私状态（复现 AC1 首次启动）

开发版每次上传新的预览版本后，用手机重新扫码进入即可回到首次启动状态；
若页面仍直接进首页，在微信里删除该小程序（发现 → 小程序 → 长按 → 删除）后重新扫码。

### 3. 四段录制动作

启动录屏（建议 8 Mbps，足够看清文字）：

```bash
adb shell screenrecord --time-limit 30 --bit-rate 8000000 /sdcard/ac1.mp4
# 按脚本操作完成后 Ctrl+C 或等 --time-limit 到期，再取回：
adb pull /sdcard/ac1.mp4 docs/screenshots/real-device/ac1-first-launch.mp4
```

| 视频 | 录制动作 | 时长 | 分辨率 |
| --- | --- | --- | --- |
| `ac1-first-launch.mp4` | 冷启动后不做任何点击，停在授权页：标题、指引摘要、指引版本 2026.12.01、「查看完整指引」、「同意并继续」、「暂不同意」 | 6.79 秒 | 1080x2400 |
| `ac2-restricted-reconsent.mp4` | 授权页点「暂不同意」→ 受限模式活动列表 → 点「活动报名」弹出授权弹窗 → 关闭 → 浏览公开活动列表 → 点首条「立即报名」再次弹出授权弹窗（触发接口 `activity_signup:A2`，含 3 条变更摘要） | 28.29 秒 | 720x1600 |
| `ac3-consent-report.mp4` | 授权页点「同意并继续」→ 回首页显示「隐私状态：已同意 / 上报 1」 | 12.00 秒 | 720x1600 |
| `ac5-publish-guard.mp4` | 点「发布动态」→「选择图片并发布」→ 页面四行诊断（原调用已执行 true、原生返回 scope 错误、官方事件未 resolve） | 16.68 秒 | 720x1600 |

> 本机实测：这台设备的 WebView 内容层不接受 `adb shell input tap` 的合成点击（原生胶囊按钮可点，页面内按钮点击无反应），
> 因此页面内操作是在设备上手动完成、同时用 `screenrecord` 录制的。换设备若合成点击可用，可直接用 adb 脚本驱动。

### 4. 校验方法

每段录完先核容器参数，再抽帧确认真的是目标页面：

```bash
ffprobe -v error -show_entries format=duration:stream=codec_name,width,height \
  -of default=noprint_wrappers=1 docs/screenshots/real-device/ac1-first-launch.mp4

# 抽第 10 秒的画面（-ss 放在 -i 前更快；靠近片尾时放到 -i 之后更稳）
ffmpeg -ss 10 -i docs/screenshots/real-device/ac2-restricted-reconsent.mp4 \
  -frames:v 1 -y /tmp/ac2-10s.png
```

| 视频 | 建议抽帧点 | 应看到的画面 |
| --- | --- | --- |
| `ac1-first-launch.mp4` | 1.2 秒 | 授权页完整按钮区 |
| `ac2-restricted-reconsent.mp4` | 9.5 / 10.6 / 11.6 / 18 秒 | 授权页 → 「暂不同意」按下态 → 受限列表 → 报名授权弹窗 |
| `ac3-consent-report.mp4` | 0.5 / 8 秒 | 授权页按钮 → 首页「已同意 / 上报 1」 |
| `ac5-publish-guard.mp4` | 9 / 13 秒 | 发布页按钮 → 四行诊断文本 |

抽帧画面与上表不符就重录，不要剪辑拼接。

---

## 三、与模拟器证据的关系

- 真机四段：`docs/screenshots/real-device/*.mp4`，即本指南录制的产物，是 AC1 / AC2 / AC3 / AC5 的交付证据；
- 模拟器补充：`docs/screenshots/ac1-first-launch-consent-page.mp4`、`ac2-restricted-mode-reconsent.mp4`
  为开发者工具窗口实录，仅作补充，**不是真机录屏**；
- 模拟器截图与状态项：`docs/checks/ac-states.log`（每行给出期望值、实测值、判定与证据路径）。

真机与模拟器的差异：模拟器基础库 3.18.2 同样提供官方 `wx.onNeedPrivacyAuthorization`，
所以两边都走 `official` 模式、都不改写 `wx`；差别只在系统相册/摄像头与录屏画面。
