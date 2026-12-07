import { getPrivacyService } from "../../services/privacy-service";

Page({
  data: {
    result: "尚未调用",
  },
  /** 隐私守卫：同意后才调用受控隐私接口。 */
  async onTrigger() {
    const service = getPrivacyService();
    try {
      const value = await service.guard.runGuarded("scanCode", async () => {
        return "scanCode-ok";
      });
      this.setData({ result: "已调用：" + value });
    } catch (err) {
      this.setData({ result: "已取消：" + String(err) });
      wx.showToast({ title: "未授权，已取消", icon: "none" });
    }
  },
  onDialogAgree() {
    getPrivacyService().guard.onDialogAgree("on_demand", "agree-privacy-authorization");
  },
  onDialogReject() {
    getPrivacyService().guard.onDialogReject("reject-privacy-authorization");
  },
});