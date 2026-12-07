import { readPublicActivities, readPublicFaqs } from './public-content-source';

/**
 * 公开内容的读取层：数据源与隐私接口完全无关。
 * 默认数据源是本仓库的本地 fixture，运行时可由 setPublicContentSource 换成公开接口适配器；
 * 首页、活动列表页与 FAQ 页共用这一读取层，用来证明「受限模式下被挡住的只是隐私接口，公开内容照常加载」。
 *
 * 隔离约定的两个方向都封死：
 * - 常量侧：PUBLIC_ACTIVITIES / PUBLIC_FAQS 用 deepFreeze 逐层冻结（数组本身、每个元素、
 *   元素里的嵌套对象与嵌套数组），任何改写常量的尝试在严格模式下都会抛 TypeError；
 * - 读取侧：getPublicActivities / getPublicFaqs / loadPublicActivities 一律返回 deepClone 的深拷贝，
 *   调用方（页面 / UI）拿到的每一层都是新对象，改自己手里的返回值既不会污染数据源，
 *   也不会影响下一次读取。
 */

/** 元素内部的嵌套结构：真实存在的第二层数据，用来保证「深拷贝」不是只拷贝顶层。 */
export interface PublicContentMeta {
  /** 展示用标签 */
  tags: string[];
}

export interface PublicActivity {
  id: string;
  title: string;
  date: string;
  city: string;
  /** 嵌套结构（可选）：标签数组，与其它字段一样逐层冻结、逐层深拷贝。 */
  meta?: PublicContentMeta;
}

/** 常见问题：与隐私接口无关，默认 fixture 与注入源都可承载，受限模式下同样可读。 */
export interface PublicFaq {
  q: string;
  a: string;
  /** 嵌套结构（可选）：标签数组，与其它字段一样逐层冻结、逐层深拷贝。 */
  meta?: PublicContentMeta;
}

/**
 * 深拷贝：优先用运行时标准能力 `structuredClone`，不可用或抛错时回退到手写递归。
 *
 * - 首选路径能正确处理 Date / Map / Set / RegExp 等内建类型，也天然支持循环引用；
 * - 回退路径用 WeakMap 记录已访问对象，同样处理自引用与共享引用，不会栈溢出；
 * - structuredClone 抛错（例如传入函数）时静默回退，调用方拿到的仍是独立副本。
 */
export function deepClone<T>(value: T): T {
  const structured = (globalThis as unknown as {
    structuredClone?: <U>(input: U) => U;
  }).structuredClone;
  if (typeof structured === 'function') {
    try {
      return structured(value);
    } catch (e) {
      // 运行时实现了 structuredClone 但无法克隆该值：交给下面的手写递归。
    }
  }
  return cloneWithSeen(value, new WeakMap<object, unknown>()) as T;
}

/**
 * 回退深拷贝：用 WeakMap 记录「原对象 → 已建副本」。
 * 命中已访问对象时直接返回同一个副本，因此自引用（a.self = a）不会无限递归，
 * 共享引用（a.x === a.y）在副本里也保持共享，结构与原对象一致。
 */
function cloneWithSeen(value: unknown, seen: WeakMap<object, unknown>): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (seen.has(value)) return seen.get(value);

  if (Array.isArray(value)) {
    const copy: unknown[] = [];
    seen.set(value, copy);
    value.forEach((item) => {
      copy.push(cloneWithSeen(item, seen));
    });
    return copy;
  }

  const source = value as Record<string, unknown>;
  const copy: Record<string, unknown> = {};
  seen.set(value, copy);
  Object.keys(source).forEach((key) => {
    copy[key] = cloneWithSeen(source[key], seen);
  });
  return copy;
}

/**
 * 逐层冻结：数组的每个元素、普通对象的每个值都先递归冻结，再冻结自身。
 * 只冻结自身是浅冻结——嵌套数组仍可被 push，因此这里必须递归。
 *
 * 内部用 WeakSet 记录已访问对象：自引用与共享引用只处理一次，重复调用也是幂等的。
 * 本文件用于 PUBLIC_ACTIVITIES / PUBLIC_FAQS 两份常量，同时也能安全处理有环结构。
 */
export function deepFreeze<T>(value: T): T {
  return freezeWithSeen(value, new WeakSet<object>()) as T;
}

/**
 * 逐层冻结：用 WeakSet 记录已访问对象，自引用与共享引用只处理一次，
 * 因而不会因 a.self = a 无限递归；重复调用同一对象也是幂等的。
 */
function freezeWithSeen(value: unknown, seen: WeakSet<object>): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (seen.has(value)) return value;
  seen.add(value);

  if (Array.isArray(value)) {
    value.forEach((item) => {
      freezeWithSeen(item, seen);
    });
    return Object.freeze(value);
  }

  const source = value as Record<string, unknown>;
  Object.keys(source).forEach((key) => {
    freezeWithSeen(source[key], seen);
  });
  return Object.freeze(value);
}

/** 全部为虚构活动数据：逐层冻结的编译期常量，只读。 */
export const PUBLIC_ACTIVITIES: PublicActivity[] = deepFreeze<PublicActivity[]>([
  {
    id: 'A1',
    title: '会员空间产业对接沙龙（虚构活动）',
    date: '2026-12-12 14:00',
    city: '上海',
    meta: { tags: ['线下沙龙', '会员专享'] },
  },
  {
    id: 'A2',
    title: '会员企业供需对接会（虚构活动）',
    date: '2026-12-18 10:00',
    city: '杭州',
    meta: { tags: ['供需对接', '企业服务'] },
  },
  {
    id: 'A3',
    title: '产业资源开放日（虚构活动）',
    date: '2026-12-25 09:30',
    city: '深圳',
    meta: { tags: ['开放日', '产业资源'] },
  },
]);

/** 全部为虚构问答：逐层冻结的编译期常量，只读。 */
export const PUBLIC_FAQS: PublicFaq[] = deepFreeze<PublicFaq[]>([
  {
    q: '什么是隐私授权？',
    a: '首次启动时我们会展示隐私指引摘要，你同意后我们才会调用需要隐私信息的接口。',
    meta: { tags: ['授权', '首次启动'] },
  },
  {
    q: '不同意还能使用吗？',
    a: '可以。受限模式下你仍能浏览公开活动列表与常见问题；报名、发布动态、扫码等入口会重新提示你授权。',
    meta: { tags: ['受限模式', '公开内容'] },
  },
  {
    q: '授权后可以撤回吗？',
    a: '可以，在「我的 - 隐私设置」中撤回，撤回后需重新同意才能使用需登录的功能。',
    meta: { tags: ['撤回', '隐私设置'] },
  },
]);

/**
 * 同步读取公开活动列表：先按 `utils/public-content-source.ts` 的数据源取数，
 * 再统一深拷贝。
 *
 * 默认数据源是本仓库的 fixture（全仓库都是 mock 数据）；运行时可由
 * `setPublicContentSource` 换成公开接口适配器。无论哪个源，这里都不读本地存储、
 * 不发 wx.request、不碰任何受控隐私接口（chooseMedia / getPhoneNumber /
 * scanCode / getLocation），也不读隐私状态，因此「暂不同意 → 受限模式」下仍可取数。
 * 注入源抛错时数据源层 fail-closed 返回空数组，页面据此显示空态。
 * 返回值与源、与其它调用之间没有共享引用：页面改自己的副本不会污染源。
 */
export function getPublicActivities(): PublicActivity[] {
  return deepClone(readPublicActivities());
}

/** 同步读取常见问题：与活动同一数据源规则，返回深拷贝。 */
export function getPublicFaqs(): PublicFaq[] {
  return deepClone(readPublicFaqs());
}

/**
 * 异步形态的公开活动加载（首页 loadPublicContent 用）：语义与 getPublicActivities
 * 完全一致（同样返回深拷贝），只是包一层 Promise，方便页面按异步数据渲染；依旧不经过隐私守卫。
 */
export function loadPublicActivities(): Promise<PublicActivity[]> {
  return Promise.resolve(getPublicActivities());
}
