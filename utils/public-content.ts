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

/**
 * 异步加载公开活动列表：不经过隐私守卫、不读取任何隐私状态，
 * 因此同意前也可以安全调用（首页用它证明公开内容不被隐私拦截拖累）。
 */
export function loadPublicActivities(): Promise<PublicActivity[]> {
  return Promise.resolve(PUBLIC_ACTIVITIES.map((item) => ({ ...item })));
}