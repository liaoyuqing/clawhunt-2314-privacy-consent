import { getPrivacyService } from "../../../services/privacy-service";

Page({
  data: {
    result: "尚未调用",
  },
  /**
   * 隐私守卫：弹窗同意后才真正调用 getPhoneNumber。
   * getPhoneNumber 需要 button open-type="getPhoneNumber"，这里用受控方式演示调用链，
   * 真机由按钮的 getphonenumber 事件把 code 传进来。
   */
  async onGetPhoneNumber(event: { detail?: { code?: string } }) {
    const service = getPrivacyService();
    const buttonCode = event && event.detail ? event.detail.code : undefined;
    try {
      const phone = await service.guard.runGuarded("getPhoneNumber", () => {
        return Promise.resolve(buttonCode || "mock-phone-code");
      });
      this.setData({ result: "已获取授权凭证：" + phone });
    } catch (err) {
      this.setData({ result: "已取消：" + String(err) });
      wx.showToast({ title: "未授权，已取消报名", icon: "none" });
    }
  },
  onDialogAgree() {
    getPrivacyService().guard.onDialogAgree("on_demand", "agree-privacy-authorization");
  },
  onDialogReject() {
    getPrivacyService().guard.onDialogReject("reject-privacy-authorization");
  },
});