export type AccessMode = 'normal' | 'restricted';

export interface RouteRule {
  path: string;
  title: string;
  /** 受限模式下是否仍可浏览 */
  allowedInRestricted: boolean;
  /** 是否属于「需登录/需同意」的功能 */
  requiresConsent: boolean;
  /** 进入该页面前是否需要重新弹出授权弹窗 */
  reconsentOnEntry: boolean;
  reason: string;
}

/** 受限模式路由表：同意前（暂不同意）只允许浏览公开活动列表与常见问题。 */
export const RESTRICTED_ROUTE_TABLE: RouteRule[] = [
  {
    path: 'pages/index/index',
    title: '首页',
    allowedInRestricted: true,
    requiresConsent: false,
    reconsentOnEntry: false,
    reason: '首页仅展示公开信息，可浏览',
  },
  {
    path: 'pages/activity/list/index',
    title: '公开活动列表',
    allowedInRestricted: true,
    requiresConsent: false,
    reconsentOnEntry: false,
    reason: '受限模式允许浏览公开活动列表',
  },
  {
    path: 'pages/faq/index',
    title: '常见问题',
    allowedInRestricted: true,
    requiresConsent: false,
    reconsentOnEntry: false,
    reason: '受限模式允许浏览常见问题',
  },
  {
    path: 'pages/privacy/consent/index',
    title: '隐私授权页',
    allowedInRestricted: true,
    requiresConsent: false,
    reconsentOnEntry: false,
    reason: '授权页在受限模式下同样可达',
  },
  {
    path: 'pages/privacy/full/index',
    title: '隐私指引全文',
    allowedInRestricted: true,
    requiresConsent: false,
    reconsentOnEntry: false,
    reason: '受限模式下仍可查看指引全文',
  },
  {
    path: 'pages/activity/signup/index',
    title: '活动报名',
    allowedInRestricted: false,
    requiresConsent: true,
    reconsentOnEntry: true,
    reason: '报名需要登录与手机号，进入前重新弹出授权',
  },
  {
    path: 'pages/profile/index',
    title: '我的',
    allowedInRestricted: false,
    requiresConsent: true,
    reconsentOnEntry: true,
    reason: '个人中心需要登录，进入前重新弹出授权',
  },
  {
    path: 'pages/activity/publish/index',
    title: '发布动态',
    allowedInRestricted: false,
    requiresConsent: true,
    reconsentOnEntry: true,
    reason: '发布动态需要相册与摄像头权限，进入前重新弹出授权',
  },
  {
    path: 'pages/scan/index',
    title: '扫码签到',
    allowedInRestricted: false,
    requiresConsent: true,
    reconsentOnEntry: true,
    reason: '扫码签到需要摄像头与位置权限，进入前重新弹出授权',
  },
];

export function findRoute(path: string): RouteRule | undefined {
  return RESTRICTED_ROUTE_TABLE.find((r) => r.path === path);
}

export interface AccessDecision {
  allowed: boolean;
  needConsent: boolean;
  reason: string;
}

export function resolveAccess(path: string, mode: AccessMode): AccessDecision {
  const rule = findRoute(path);
  if (!rule) {
    return { allowed: false, needConsent: true, reason: '未在受限模式路由表中登记的页面，需要先完成隐私授权' };
  }
  if (mode === 'normal') {
    return { allowed: true, needConsent: false, reason: '正常模式，无需再次授权' };
  }
  if (rule.allowedInRestricted) {
    return { allowed: true, needConsent: false, reason: rule.reason };
  }
  return { allowed: false, needConsent: true, reason: rule.reason };
}

export function restrictedAllowedPaths(): string[] {
  return RESTRICTED_ROUTE_TABLE.filter((r) => r.allowedInRestricted).map((r) => r.path);
}

export function reconsentPaths(): string[] {
  return RESTRICTED_ROUTE_TABLE.filter((r) => r.reconsentOnEntry).map((r) => r.path);
}
/**
 * 需授权入口的触发接口名：授权弹窗用它告诉用户「是哪个功能在要授权」。
 * 与守卫的 API_LABELS 对照，未登记页面回退到页面路径本身。
 */
const ENTRY_API_NAMES: Record<string, string> = {
  'pages/activity/signup/index': 'activity_signup',
  'pages/activity/publish/index': 'activity_publish',
  'pages/scan/index': 'scan_checkin',
  'pages/profile/index': 'profile_center',
};

export function entryApiName(path: string): string {
  if (ENTRY_API_NAMES[path]) return ENTRY_API_NAMES[path];
  const rule = findRoute(path);
  return rule ? rule.path : path;
}

/** 受限模式下必须先弹授权才能进入的页面（首页四个入口据此逐个拦截）。 */
export function requiresConsentPaths(): string[] {
  return RESTRICTED_ROUTE_TABLE.filter((r) => !r.allowedInRestricted && r.requiresConsent).map((r) => r.path);
}
