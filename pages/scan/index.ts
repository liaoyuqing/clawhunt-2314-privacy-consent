import { getPrivacyService } from "../../services/privacy-service";

Page({
  data: {
    result: "尚未调用",
    invoked: false,
  },
  /**
   * 隐私守卫：全局 hook 会在同意前拦住 wx.scanCode，
   * 这里直接调用受控接口，不再手动包裹。
   */
  async onTrigger() {
    this.setData({ invoked: false, result: "尚未调用" });
    try {
      const value = await new Promise<string>((resolve, reject) => {
        wx.scanCode({
          success: (res: { result?: string }) => resolve("scanCode 已返回：" + (res && res.result)),
          fail: (err: { errMsg?: string }) => reject(new Error((err && err.errMsg) || "scanCode fail")),
        });
      });
      this.setData({ result: "已调用：" + value, invoked: true });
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
