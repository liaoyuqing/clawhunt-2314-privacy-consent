import type { PrivacyTransport, TransportRequest } from './privacy-transport';

/**
 * 真实后端对接点：把 baseUrl 指向后端即可把 mock 换成真实请求。
 * 本单交付阶段默认使用 mock 传输层，README 已写明切换方式。
 */
export function createWxTransport(baseUrl: string): PrivacyTransport {
  return {
    request<T>(req: TransportRequest): Promise<T> {
      return new Promise<T>((resolve, reject) => {
        wx.request({
          url: baseUrl + req.url,
          method: req.method,
          data: req.data,
          header: { 'content-type': 'application/json' },
          success: (res) => resolve(res.data as unknown as T),
          fail: (err) => reject(new Error('隐私接口请求失败：' + String(err.errMsg || ''))),
        });
      });
    },
  };
}