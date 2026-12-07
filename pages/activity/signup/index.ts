import { getPrivacyService } from "../../../services/privacy-service";

/** 手机号按钮的兜底计时器：测试号没有手机号快速验证能力时，bindgetphonenumber 可能一次都不回调。 */
let phoneCallbackTimer: ReturnType<typeof setTimeout> | null = null;
let phoneCallbackArrived = false;
const NO_CALLBACK_MS = 1200;

Page({
  data: {
    result: "尚未调用",
    invoked: false,
    failed: false,
    openTypeSupported: true,
  },
  onLoad() {
    this.refreshCapability();
  },
  /** 页面卸载：把仍挂起的官方授权 resolve 结算掉，不残留 pending 回调。 */
  onUnload() {
    getPrivacyService().guard.dispose("page-unload");
  },
  /** 探测当前基础库是否支持 button open-type=getPhoneNumber，用于页面提示。 */
  refreshCapability() {
    let supported = false;
    try {
      supported = typeof wx.canIUse === "function" ? wx.canIUse("button.open-type.getPhoneNumber") : false;
    } catch (e) {
      supported = false;
    }
    this.setData({ openTypeSupported: supported });
    return supported;
  },
  /** 失败一律可见：页面文案 + toast，绝不静默无反应。 */
  markFailure(detail: string) {
    this.setData({ result: "失败：" + detail, invoked: false, failed: true });
    wx.showToast({ title: "获取手机号失败，请稍后重试", icon: "none" });
  },
  /** 点击即起兜底计时器：若原生回调始终不来，也要在 1.2 秒后给出可见失败提示。 */
  onPhoneButtonTap() {
    phoneCallbackArrived = false;
    if (phoneCallbackTimer) clearTimeout(phoneCallbackTimer);
    phoneCallbackTimer = setTimeout(() => {
      phoneCallbackTimer = null;
      if (!phoneCallbackArrived) {
        this.markFailure("未收到手机号回调，当前账号可能缺少手机号快速验证能力");
      }
    }, NO_CALLBACK_MS);
  },
  /**
   * 隐私守卫：先确认隐私授权，再确认手机号凭证。
   * 凭证缺失（测试号无快速验证能力）或原生返回 fail 时，必须落成可见失败态。
   */
  async onGetPhoneNumber(event: { detail?: { code?: string; errMsg?: string } }) {
    phoneCallbackArrived = true;
    if (phoneCallbackTimer) {
      clearTimeout(phoneCallbackTimer);
      phoneCallbackTimer = null;
    }
    const detail = event && event.detail ? event.detail : {};
    const errMsg = detail.errMsg || "";
    if (errMsg && /fail|deny|denied|cancel/i.test(errMsg)) {
      this.markFailure(errMsg);
      return;
    }
    if (!detail.code) {
      this.markFailure("未返回手机号凭证（code 为空）");
      return;
    }
    const service = getPrivacyService();
    this.setData({ invoked: false });
    try {
      const agreed = await service.guard.ensureConsent("getPhoneNumber", "on_demand");
      if (!agreed) {
        this.markFailure("用户未同意隐私授权");
        return;
      }
      this.setData({ result: "已获取授权凭证：" + detail.code, invoked: true, failed: false });
    } catch (err) {
      this.markFailure(String(err));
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
