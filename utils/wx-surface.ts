import type { WxPrivacySurface } from "./privacy-guard";
import type { ControlledApiHost } from "./privacy-hook";

/**
 * 把小程序全局 wx 适配成隐私守卫需要的最小接口集合，
 * 避免业务代码到处写类型断言，单元测试可直接注入 mock 表面。
 *
 * 注意 onNeedPrivacyAuthorization 只在运行环境真的提供时才挂上去：
 * 守卫用「该函数是否存在」做官方能力特性探测，若这里无条件给一个
 * 转发器，旧基础库会被误判成官方能力，兜底逻辑就永远不会启用。
 */
export function wxSurface(): WxPrivacySurface {
  const api = wx as unknown as WxPrivacySurface;
  const surface: WxPrivacySurface = {
    getPrivacySetting: (opts) => api.getPrivacySetting(opts),
    showToast: (opts) => api.showToast(opts),
    openPrivacyContract: (opts) => api.openPrivacyContract(opts),
  };
  // 调用点包装（guardedChooseMedia）需要触达原生实现；只在运行环境真的提供时转发。
  if (typeof api.chooseMedia === "function") {
    surface.chooseMedia = (opts) => api.chooseMedia!(opts);
  }
  if (typeof api.onNeedPrivacyAuthorization === "function") {
    surface.onNeedPrivacyAuthorization = (cb) => api.onNeedPrivacyAuthorization!(cb);
  }
  if (typeof api.offNeedPrivacyAuthorization === "function") {
    surface.offNeedPrivacyAuthorization = (cb) => api.offNeedPrivacyAuthorization!(cb);
  }
  return surface;
}

/**
 * 全局 wx 宿主对象：兜底模式在这里改写受控隐私接口。
 * 返回的就是运行时同一个全局 wx 引用，改写对所有页面生效。
 */
export function wxHookHost(): ControlledApiHost {
  return wx as unknown as ControlledApiHost;
}
