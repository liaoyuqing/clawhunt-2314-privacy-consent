# 模拟器取证脚本（AC1-AC5 实跑）

本目录是 `docs/checks/ac-states.log` 与 `docs/screenshots/` 的采集脚本：在**微信开发者工具模拟器**里
逐条复现 AC1-AC5，并把页面栈、全局状态与元素断言写成同值文本日志。

## 前置条件

1. 打开微信开发者工具，导入本仓库根目录；
2. 用开发者工具 CLI 开启自动化端口（默认 9421）：
   `cli.bat auto --project <仓库根目录> --auto-port 9421 --trust-project`；
3. 安装取证依赖：`npm i -D miniprogram-automator`。

## 运行

```bash
# 环境变量都是可选的，默认值指向本仓库
WECHATIDE_PROJECT=<仓库根目录> \
WECHATIDE_AUTO_PORT=9421 \
WECHATIDE_CLI=<开发者工具 cli 路径> \
node scripts/simulator-evidence/run-all-evidence.js
```

脚本会清空小程序本地存储、重新编译模拟器，然后依次采集 AC1-AC5，
并把每条状态项（AC / 状态项 / 期望值 / 实测值 / 证据文件）写入 `docs/checks/ac-states.raw.log`。

## 说明

- 采集到的是**模拟器**画面，不是真机录屏；录屏由截图序列经 ffmpeg 合成；
- 脚本只做本地状态读取与点击，不写任何外部服务。