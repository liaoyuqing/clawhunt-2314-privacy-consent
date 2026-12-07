export const PRIVACY_API = {
  policyCurrent: '/api/mini/privacy/policy/current',
  /** 仅允许在用户同意成功后同步读取；启动拦截只读本地存储，绝不调用本接口。 */
  consentStatus: '/api/mini/privacy/consents/status',
  consents: '/api/mini/privacy/consents',
} as const;

export interface TransportRequest {
  url: string;
  method: 'GET' | 'POST';
  data?: Record<string, unknown>;
}

export interface PrivacyTransport {
  request<T>(req: TransportRequest): Promise<T>;
}

export interface ApiCallRecord extends TransportRequest {
  seq: number;
}

const records: ApiCallRecord[] = [];
let seq = 0;

/** 记录每一次隐私业务接口调用，供「同意前不调用隐私接口」的断言使用。 */
export function recordApiCall(req: TransportRequest): ApiCallRecord {
  const rec: ApiCallRecord = { url: req.url, method: req.method, data: req.data, seq: ++seq };
  records.push(rec);
  return rec;
}

export function getApiCallRecords(): ApiCallRecord[] {
  return records.slice();
}

export function clearApiCallRecords(): void {
  records.length = 0;
}

export function countApiCalls(url: string): number {
  return records.filter((r) => r.url === url).length;
}

export function getCallsByUrl(url: string): ApiCallRecord[] {
  return records.filter((r) => r.url === url);
}

export interface ApiEnvelope<T> {
  code: number;
  message: string;
  data: T;
}
