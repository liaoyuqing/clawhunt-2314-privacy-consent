import { getPrivacyService } from "../../../services/privacy-service";

Page({
  data: {
    result: "尚未调用",
    invoked: false,
  },
  /**
   * 隐私守卫：全局 hook 会在同意前拦住手机号相关调用。
   * 真机上手机号凭证由按钮的 getphonenumber 事件下发，这里演示受控调用链。
   */
  async onGetPhoneNumber(event: { detail?: { code?: string } }) {
    const service = getPrivacyService();
    const buttonCode = event && event.detail ? event.detail.code : undefined;
    this.setData({ invoked: false, result: "尚未调用" });
    try {
      const phone = await service.guard.ensureConsent("getPhoneNumber", "on_demand")
        ? (buttonCode || "mock-phone-code")
        : (() => { throw new Error("未同意隐私授权"); })();
      this.setData({ result: "已获取授权凭证：" + phone, invoked: true });
    } catch (err) {
      this.setData({ result: "已取消：" + String(err), invoked: false });
      wx.showToast({ title: "未授权，已取消报名", icon: "none" });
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
