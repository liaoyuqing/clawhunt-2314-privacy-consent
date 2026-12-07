import {
  PUBLIC_ACTIVITIES,
  PUBLIC_FAQS,
  type PublicActivity,
  type PublicFaq,
} from './public-content';

/**
 * 公开内容的数据源边界：受限模式下要能真实取数，但绝不碰隐私接口。
 *
 * 默认不注入时用仓库内的本地 fixture（全仓库都是 mock 数据）；生产接入时由调用方
 * 把它换成公开接口适配器（例如 GET /api/mini/public/activities），本仓库不硬编码
 * 任何后端地址，也不在这里发 wx.request。
 */
export interface PublicContentSource {
  activities(): PublicActivity[];
  faqs(): PublicFaq[];
}

let current: PublicContentSource | null = null;

/** 注入 / 替换 / 置空（传 null 还原本地 fixture）。 */
export function setPublicContentSource(next: PublicContentSource | null): void {
  current = next;
}

/**
 * 读取公开活动：有注入源就用注入源，否则用本地 fixture。
 * 注入源抛错时 fail-closed 返回空数组：不展示未经验证的数据，也不让异常冒到页面。
 */
export function readPublicActivities(): PublicActivity[] {
  if (!current) return PUBLIC_ACTIVITIES;
  try {
    return current.activities();
  } catch (e) {
    return [];
  }
}

/** 读取常见问题：规则同上，注入源抛错返回空数组。 */
export function readPublicFaqs(): PublicFaq[] {
  if (!current) return PUBLIC_FAQS;
  try {
    return current.faqs();
  } catch (e) {
    return [];
  }
}
