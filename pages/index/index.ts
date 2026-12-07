import { getPrivacyService, whenBooted } from "../../services/privacy-service";
import { countApiCalls, PRIVACY_API } from "../../api/privacy-transport";
import { getPrivacyUsage } from "../../utils/privacy-usage";
import { resolveAccess } from "../../utils/restricted-routes";
import type { StartupDecision } from "../../utils/privacy-types";


Page({
  data: {
    booting: true,
    privacyStatus: "未授权",
    apiCallCount: 0,
    guardedCalls: 0,
    consentPosts: 0,
    mode: "normal" as "normal" | "restricted",
  },
  /**
   * 首页渲染前先等启动拦截结论：需要授权时先跳授权页，
   * 首页内容在 booting 为真时不渲染，保证「同意前首页不出现」。
   */
  async onLoad() {
    const service = getPrivacyService();
    const decision = await whenBooted(service);
    if (decision && decision.action === "consent-page" && service.guard.requiresConsentPage()) {
      wx.reLaunch({
        url: "/pages/privacy/consent/index?scene=" + (decision.scene || "first_launch"),
      });
      return;
    }
    this.setData({ booting: false });
    this.refreshStatus();
  },
  onShow() {
    this.refreshStatus();
  },
  refreshStatus() {
    const service = getPrivacyService();
    const consented = service.guard.hasValidConsent();
    const usage = getPrivacyUsage();
    this.setData({
      privacyStatus: consented ? "已同意" : "未授权（受限模式）",
      apiCallCount:
        countApiCalls(PRIVACY_API.policyCurrent) +
        countApiCalls(PRIVACY_API.consentStatus) +
        countApiCalls(PRIVACY_API.consents),
      guardedCalls: usage.guardedCalls,
      consentPosts: usage.consentPosts,
    });
  },
  goActivityList() {
    wx.navigateTo({ url: "/pages/activity/list/index" });
  },
  goFaq() {
    wx.navigateTo({ url: "/pages/faq/index" });
  },
  /** 需要授权的入口：受限模式下重新弹出授权弹窗。 */
  async goSignup() {
    await this.enterWithConsent("pages/activity/signup/index");
  },
  async goScan() {
    await this.enterWithConsent("pages/scan/index");
  },
  async goPublish() {
    await this.enterWithConsent("pages/activity/publish/index");
  },
  async goProfile() {
    await this.enterWithConsent("pages/profile/index");
  },
  async enterWithConsent(path: string) {
    const service = getPrivacyService();
    const decision = resolveAccess(path, this.data.mode);
    if (decision.allowed) {
      wx.navigateTo({ url: "/" + path });
      return;
    }
    const agreed = await service.guard.ensureConsent(path, "on_demand");
    if (agreed) {
      wx.navigateTo({ url: "/" + path });
      return;
    }
    wx.showToast({ title: "需要同意隐私授权后使用", icon: "none" });
  },
  onDialogAgree(event?: { detail?: { source?: string } }) {
    const source = event && event.detail && event.detail.source === 'native' ? 'native' : 'js';
    getPrivacyService().guard.onDialogAgree("on_demand", "agree-privacy-authorization", source);
  },
  onDialogReject() {
    getPrivacyService().guard.onDialogReject("reject-privacy-authorization");
    wx.showToast({ title: "已取消授权", icon: "none" });
  },
});