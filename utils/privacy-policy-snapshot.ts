import type { PolicySummary } from './privacy-types';

/**
 * 仓库内打包的隐私指引快照：授权页在用户同意前只读这份本地常量，
 * 不发起任何 wx.request / HTTP。远端最新指引只允许在同意成功后刷新。
 * 版本号与 mock 服务的当前版本保持一致，改动需同步 api/privacy-mock.ts。
 */
export const PRIVACY_POLICY_SNAPSHOT_VERSION = '2026.12.01';

export const PRIVACY_POLICY_SNAPSHOT: PolicySummary = {
  version: PRIVACY_POLICY_SNAPSHOT_VERSION,
  srcVersion: 'privacy-policy-source-2026.12.01',
  releasedAt: '2026-12-01T00:00:00+08:00',
  updatedAt: '2026-12-01',
  title: '会员空间隐私保护指引',
  summary:
    '本指引说明会员空间小程序在收集手机号、相册、摄像头与位置信息时的用途：手机号用于会员身份核验与活动报名联系；相册与摄像头用于发布动态与扫码签到；位置信息用于展示附近的会员空间场地。未经你的同意，我们不会在授权页之前调用上述接口。',
  changeSummary: [
    '新增「扫码签到」会读取摄像头与位置信息的用途说明',
    '细化「发布动态」上传图片与视频的保存范围',
    '明确手机号仅用于报名确认与到店核验',
  ],
  fullText: [
    '一、我们收集的信息',
    '1. 会员身份：昵称、头像、手机号。手机号用于活动报名确认与到店核验，不用于营销外呼。',
    '2. 内容发布：发布动态时选择的图片与视频，仅用于会员空间公开展示。',
    '3. 到店与签到：扫码签到会调用扫码接口与位置接口，用于核验你是否在场馆内。',
    '二、授权时机',
    '首次启动会先展示本指引摘要；你点击「同意并继续」后我们才会记录同意状态。点击「暂不同意」进入受限模式，仅可浏览公开活动列表与常见问题。',
    '三、你的控制权',
    '你可以在「我的 - 隐私设置」中撤回授权，撤回后需重新同意才能使用需要登录的功能。',
    '四、联系方式',
    '如对本指引有疑问，可通过会员空间官方服务渠道联系。',
  ].join('\n'),
};

/** 返回快照的独立副本：调用方修改数组/对象不会污染模块常量。 */
export function clonePolicySnapshot(): PolicySummary {
  return {
    version: PRIVACY_POLICY_SNAPSHOT.version,
    srcVersion: PRIVACY_POLICY_SNAPSHOT.srcVersion,
    releasedAt: PRIVACY_POLICY_SNAPSHOT.releasedAt,
    updatedAt: PRIVACY_POLICY_SNAPSHOT.updatedAt,
    title: PRIVACY_POLICY_SNAPSHOT.title,
    summary: PRIVACY_POLICY_SNAPSHOT.summary,
    changeSummary: PRIVACY_POLICY_SNAPSHOT.changeSummary.slice(),
    fullText: PRIVACY_POLICY_SNAPSHOT.fullText,
  };
}
