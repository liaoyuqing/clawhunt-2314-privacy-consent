import { getPrivacyService } from "../../../services/privacy-service";
import { PrivacyConsentRejectedError } from "../../../utils/privacy-guard";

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
   * 隐私守卫：调用点显式包装 guardedChooseMedia，先 ensureConsent 再触达原生实现。
   * 这样即使平台完全不派发 wx.onNeedPrivacyAuthorization，授权弹窗也不会缺席。
   */
  async onTrigger() {
    this.setData({ invoked: false, nativeResult: "", resolved: false, result: "尚未调用" });
    try {
      const value = await getPrivacyService().guard.guardedChooseMedia({
        count: 1,
        mediaType: ["image"],
        sourceType: ["album"],
      });
      this.setData({
        result: "chooseMedia 已返回 " + ((value && value.tempFiles) || []).length + " 个临时文件",
        invoked: true,
        nativeResult: "success",
      });
    } catch (err) {
      if (err instanceof PrivacyConsentRejectedError) {
        // 包装器在调用点拦下：用户没同意，原生 chooseMedia 一次也没有执行。
        this.setData({
          result: "未同意隐私授权，未调用原生接口",
          invoked: false,
          nativeResult: "not-called",
        });
        wx.showToast({ title: "未授权，已取消", icon: "none" });
        return;
      }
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
