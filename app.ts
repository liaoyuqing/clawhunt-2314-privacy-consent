import { bootPrivacyService, getPrivacyService } from "./services/privacy-service";
import { getPrivacyUsage } from "./utils/privacy-usage";
import { getApiCallRecords } from "./api/privacy-transport";
import type { StartupDecision } from "./utils/privacy-types";

App({
  globalData: {
    privacyDecision: null as StartupDecision | null,
    privacyReady: false,
    /** 启动计数：用于取证「每次冷启动都重新执行启动拦截」 */
    launchCount: 0,
    /** 运行时隐私计数（供模拟器取证断言，不含任何个人信息） */
    privacyUsage: () => getPrivacyUsage(),
    /** 隐私业务接口调用记录（供模拟器取证断言） */
    privacyApiCalls: () => getApiCallRecords().map((r) => r.method + " " + r.url),
    /** 同意上报记录（method/url/payload），用于断言上报次数与 scene。 */
    privacyConsentPosts: () =>
      getApiCallRecords()
        .filter((r) => r.method === "POST")
        .map((r) => JSON.stringify({ url: r.url, data: r.data })),
    /** 全局隐私守卫的 hook 状态：哪些受控接口已被改写接管。 */
    privacyHookStatus: () => getPrivacyService().guard.hookStatus(),
  },
  onLaunch() {
    this.globalData.launchCount = (this.globalData.launchCount || 0) + 1;
    const service = getPrivacyService();
    bootPrivacyService(service).then((decision) => {
      this.globalData.privacyDecision = decision;
      this.globalData.privacyReady = true;
    });
  },
  /** 小程序切后台：与页面卸载同样结算挂起的官方授权，避免平台回调悬空。 */
  onHide() {
    getPrivacyService().guard.dispose("app-hide");
  },
});
