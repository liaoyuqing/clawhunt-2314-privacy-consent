import { getPrivacyService } from "../../services/privacy-service";
import { getPrivacyUsage } from "../../utils/privacy-usage";

Page({
  data: {
    privacyStatus: "未授权",
    usage: "受控隐私接口调用次数：0",
  },
  onShow() {
    const service = getPrivacyService();
    const usage = getPrivacyUsage();
    this.setData({
      privacyStatus: service.guard.hasValidConsent() ? "已同意" : "未授权",
      usage: "受控隐私接口调用次数：" + usage.guardedCalls,
    });
  },
  async onEnter() {
    const service = getPrivacyService();
    const agreed = await service.guard.ensureConsent("profile", "on_demand");
    if (!agreed) {
      wx.showToast({ title: "需要同意隐私授权后进入", icon: "none" });
      return;
    }
    wx.showToast({ title: "已进入个人中心（示例）", icon: "none" });
  },
  /** 撤回授权：撤回后需重新同意才能使用需登录的功能。 */
  onRevoke() {
    getPrivacyService().guard.revoke();
    this.setData({ privacyStatus: "未授权", usage: "受控隐私接口调用次数：0" });
    wx.showToast({ title: "已撤回隐私授权", icon: "none" });
  },
  onDialogAgree(event?: { detail?: { source?: string } }) {
    const source = event && event.detail && event.detail.source === 'native' ? 'native' : 'js';
    getPrivacyService().guard.onDialogAgree("on_demand", "agree-privacy-authorization", source);
  },
  onDialogReject() {
    getPrivacyService().guard.onDialogReject("reject-privacy-authorization");
  },
});