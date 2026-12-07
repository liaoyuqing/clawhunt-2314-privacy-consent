/**
 * 页面单测夹具：把小程序 Page({...}) 配置抓成可调用的实例。
 * 用法：installPageRecorder() → await import("../pages/xxx") → instantiate(captured[0])。
 */
export interface PageConfig {
  data?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface PageInstance {
  data: Record<string, unknown>;
  setData(patch: Record<string, unknown>): void;
  /* 页面方法在 instantiatePage 里按配置动态挂载，类型只能是动态的 */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  [key: string]: any;
}

const captured: PageConfig[] = [];

/** 安装全局 Page 记录器，返回被捕获的配置数组（下一个 import 的页面会 push 进来）。 */
export function installPageRecorder(): PageConfig[] {
  captured.length = 0;
  const g = globalThis as unknown as Record<string, unknown>;
  g.Page = (config: PageConfig) => {
    captured.push(config);
  };
  return captured;
}

export function uninstallPageRecorder(): void {
  const g = globalThis as unknown as Record<string, unknown>;
  delete g.Page;
  captured.length = 0;
}

/** 用页面配置造一个实例：data 深拷贝，方法绑定到实例上，setData 直接合入 data。 */
export function instantiatePage(config: PageConfig): PageInstance {
  const instance = { data: JSON.parse(JSON.stringify(config.data || {})) } as PageInstance;
  instance.setData = (patch: Record<string, unknown>) => {
    Object.assign(instance.data, patch);
  };
  for (const key of Object.keys(config)) {
    const value = config[key];
    if (typeof value === "function") {
      instance[key] = (value as (...args: unknown[]) => unknown).bind(instance);
    }
  }
  return instance;
}

/** 取最近一次被捕获的页面配置。 */
export function lastPageConfig(): PageConfig | undefined {
  return captured[captured.length - 1];
}
