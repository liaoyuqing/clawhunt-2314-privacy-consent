import { getPrivacyService } from "../../../services/privacy-service";

Page({
  data: {
    result: "尚未调用",
    invoked: false,
  },
  onLoad() {
    // 监听全局守卫的「原生实现被触达」事件：
    // 同意后放行到原生 wx.chooseMedia 时，这里把 invoked 置为 true。
    const service = getPrivacyService();
    service.guard.onNativePassthrough((apiName) => {
      if (apiName === "chooseMedia") {
        this.setData({ invoked: true });
      }
    });
  },
  /**
   * 隐私守卫：全局 hook 会在同意前拦住 wx.chooseMedia，
   * 这里直接调用受控接口，不再手动包裹，用来验证「业务侧无需 runGuarded」。
   */
  async onTrigger() {
    this.setData({ invoked: false, result: "尚未调用" });
    try {
      const value = await new Promise<string>((resolve, reject) => {
        wx.chooseMedia({
          count: 1,
          mediaType: ["image"],
          success: (res: { tempFiles?: unknown[] }) =>
            resolve("chooseMedia 已返回 " + ((res && res.tempFiles) || []).length + " 个临时文件"),
          fail: (err: { errMsg?: string }) =>
            reject(new Error((err && err.errMsg) || "chooseMedia fail")),
        });
      });
      this.setData({ result: value, invoked: true });
    } catch (err) {
      this.setData({ result: "已取消：" + String(err), invoked: false });
      wx.showToast({ title: "未授权，已取消", icon: "none" });
    }
  },
  onDialogAgree(event?: { detail?: { source?: string } }) {
    const source = event && event.detail && event.detail.source === 'native' ? 'native' : 'js';
    getPrivacyService().guard.onDialogAgree("on_demand", "agree-privacy-authorization", source);
  },
  onDialogReject() {
    getPrivacyService().guard.onDialogReject("reject-privacy-authorization");
  },
});
