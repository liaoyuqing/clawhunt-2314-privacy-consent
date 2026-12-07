import type { WxPrivacySurface } from "./privacy-guard";

/**
 * 把小程序全局 wx 适配成隐私守卫需要的最小接口集合，
 * 避免业务代码到处写类型断言，单元测试可直接注入 mock 表面。
 */
export function wxSurface(): WxPrivacySurface {
  const api = wx as unknown as WxPrivacySurface;
  return {
    getPrivacySetting: (opts) => api.getPrivacySetting(opts),
    onNeedPrivacyAuthorization: (cb) => api.onNeedPrivacyAuthorization(cb),
    offNeedPrivacyAuthorization: (cb) => {
      if (api.offNeedPrivacyAuthorization) api.offNeedPrivacyAuthorization(cb);
    },
    showToast: (opts) => api.showToast(opts),
    openPrivacyContract: (opts) => api.openPrivacyContract(opts),
  };
}