import type { GuardedApiName } from "./privacy-types";

/**
 * 运行时计数器：用来在界面上直观证明「同意前没有调用任何受控隐私接口」。
 * - guardedCalls：被隐私守卫放行的微信隐私接口调用次数（同意前恒为 0）
 * - consentPosts：向 /api/mini/privacy/consents 上报同意的次数
 * - metadataReads：读取指引摘要与同意状态的元数据请求次数（不含任何个人信息）
 */
export interface PrivacyUsageSnapshot {
  guardedCalls: number;
  consentPosts: number;
  metadataReads: number;
  guardedBreakdown: Record<string, number>;
}

let guardedCalls = 0;
let consentPosts = 0;
let metadataReads = 0;
const guardedBreakdown: Record<string, number> = {};

export function recordGuardedCall(apiName: GuardedApiName | string): void {
  guardedCalls++;
  const key = String(apiName);
  guardedBreakdown[key] = (guardedBreakdown[key] || 0) + 1;
}

export function recordConsentPost(): void {
  consentPosts++;
}

export function recordMetadataRead(): void {
  metadataReads++;
}

export function getPrivacyUsage(): PrivacyUsageSnapshot {
  return {
    guardedCalls,
    consentPosts,
    metadataReads,
    guardedBreakdown: { ...guardedBreakdown },
  };
}

export function resetPrivacyUsage(): void {
  guardedCalls = 0;
  consentPosts = 0;
  metadataReads = 0;
  Object.keys(guardedBreakdown).forEach((k) => delete guardedBreakdown[k]);
}