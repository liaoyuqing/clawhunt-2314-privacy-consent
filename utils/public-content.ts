/**
 * 公开内容的本地 mock 数据源：与隐私接口完全无关。
 * 首页与活动列表页共用这份数据，用来证明「受限模式下被挡住的只是隐私接口，公开内容照常加载」。
 */
export interface PublicActivity {
  id: string;
  title: string;
  date: string;
  city: string;
}

/** 全部为虚构活动数据。 */
export const PUBLIC_ACTIVITIES: PublicActivity[] = [
  { id: "A1", title: "会员空间产业对接沙龙（虚构活动）", date: "2026-12-12 14:00", city: "上海" },
  { id: "A2", title: "会员企业供需对接会（虚构活动）", date: "2026-12-18 10:00", city: "杭州" },
  { id: "A3", title: "产业资源开放日（虚构活动）", date: "2026-12-25 09:30", city: "深圳" },
];

/** 常见问题：与隐私接口无关的编译期常量，受限模式下同样可读。 */
export interface PublicFaq {
  q: string;
  a: string;
}

/** 全部为虚构问答。 */
export const PUBLIC_FAQS: PublicFaq[] = [
  { q: '什么是隐私授权？', a: '首次启动时我们会展示隐私指引摘要，你同意后我们才会调用需要隐私信息的接口。' },
  { q: '不同意还能使用吗？', a: '可以。受限模式下你仍能浏览公开活动列表与常见问题；报名、发布动态、扫码等入口会重新提示你授权。' },
  { q: '授权后可以撤回吗？', a: '可以，在「我的 - 隐私设置」中撤回，撤回后需重新同意才能使用需登录的功能。' },
];

/**
 * 同步读取公开活动列表：纯函数，只深拷贝本地编译期常量。
 *
 * 不读本地存储、不发 wx.request、不碰任何受控隐私接口
 * （chooseMedia / getPhoneNumber / scanCode / getLocation），连隐私状态都不读，
 * 因此「暂不同意 → 受限模式」下调用它得到的永远是完整列表。
 */
export function getPublicActivities(): PublicActivity[] {
  return PUBLIC_ACTIVITIES.map((item) => ({ ...item }));
}

/** 同步读取常见问题：同样是纯函数，只深拷贝本地常量。 */
export function getPublicFaqs(): PublicFaq[] {
  return PUBLIC_FAQS.map((item) => ({ ...item }));
}

/**
 * 异步形态的公开活动加载（首页 loadPublicContent 用）：语义与 getPublicActivities
 * 完全一致，只是包一层 Promise，方便页面按异步数据渲染；依旧不经过隐私守卫。
 */
export function loadPublicActivities(): Promise<PublicActivity[]> {
  return Promise.resolve(getPublicActivities());
}