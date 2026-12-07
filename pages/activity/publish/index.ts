import { getPrivacyService } from "../../../services/privacy-service";

Page({
  data: {
    result: "尚未调用",
    invoked: false,
    nativeResult: "",
    resolved: false,
  },
  onLoad() {
    const service = getPrivacyService();
    // 兜底模式：守卫把受控接口透传给原生实现时回调一次。
    service.guard.onNativePassthrough((apiName) => {
      if (apiName === "chooseMedia") {
        this.setData({ invoked: true });
      }
    });
    // 官方事件模式：resolve 之后原调用才会继续。
    service.guard.onNativeResolve(() => {
      this.setData({ resolved: true });
    });
  },
  /** 页面卸载：结算仍挂起的官方授权，保证发起 chooseMedia 的 Promise 不会挂死。 */
  onUnload() {
    getPrivacyService().guard.dispose("page-unload");
  },
  /**
   * 隐私守卫：官方事件模式下由 wx.onNeedPrivacyAuthorization 接管；
   * 兜底模式下由守卫改写后的受控接口接管。
   * 这里直接调用受控接口，不再手动 runGuarded，验证「业务侧无需包裹」。
   */
  async onTrigger() {
    this.setData({ invoked: false, nativeResult: "", resolved: false, result: "尚未调用" });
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
      this.setData({ result: value, invoked: true, nativeResult: "success" });
    } catch (err) {
      // 原生实现已经执行并返回失败：说明原调用确实被放行到了原生实现。
      this.setData({
        result: "原调用已到达原生实现：" + String(err),
        invoked: true,
        nativeResult: "fail",
      });
      if (String(err).indexOf("已取消（用户未同意隐私授权）") >= 0) {
        wx.showToast({ title: "未授权，已取消", icon: "none" });
      }
    }
  },
  onDialogAgree(event?: { detail?: { source?: string } }) {
    const source = event && event.detail && event.detail.source === "native" ? "native" : "js";
    getPrivacyService().guard.onDialogAgree("on_demand", "agree-privacy-authorization", source);
  },
  onDialogReject() {
    getPrivacyService().guard.onDialogReject("reject-privacy-authorization");
  },
});
