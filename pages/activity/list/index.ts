import { getPrivacyService } from '../../../services/privacy-service';

/** 全部为虚构活动数据。 */
const ACTIVITIES = [
  { id: 'A1', title: '会员空间产业对接沙龙（虚构活动）', date: '2026-12-12 14:00', city: '上海' },
  { id: 'A2', title: '会员企业供需对接会（虚构活动）', date: '2026-12-18 10:00', city: '杭州' },
  { id: 'A3', title: '产业资源开放日（虚构活动）', date: '2026-12-25 09:30', city: '深圳' },
];

Page({
  data: {
    activities: ACTIVITIES,
    restricted: false,
  },
  onLoad(query: Record<string, string | undefined>) {
    const restricted = !!(query && query.mode === 'restricted');
    const service = getPrivacyService();
    this.setData({ restricted: restricted || !service.guard.hasValidConsent() });
  },
  /** 报名入口：未授权时先弹自定义授权弹窗。 */
  async onSignup(event: { currentTarget: { dataset: { id: string } } }) {
    const service = getPrivacyService();
    const id = event.currentTarget.dataset.id;
    const agreed = await service.guard.ensureConsent('activity_signup:' + id, 'on_demand');
    if (!agreed) {
      wx.showToast({ title: '需要同意隐私授权后报名', icon: 'none' });
      return;
    }
    wx.navigateTo({ url: '/pages/activity/signup/index?id=' + id });
  },
  /** 弹窗同意：来源区分 JS 点击路径与原生 agreePrivacyAuthorization 事件路径。 */
  onDialogAgree(event?: { detail?: { source?: string } }) {
    const source = event && event.detail && event.detail.source === 'native' ? 'native' : 'js';
    getPrivacyService().guard.onDialogAgree('on_demand', 'agree-privacy-authorization', source);
  },
  onDialogReject() {
    getPrivacyService().guard.onDialogReject('reject-privacy-authorization');
  },
});
