import { getPrivacyService } from '../../../services/privacy-service';
import { getPublicActivities } from '../../../utils/public-content';

Page({
  data: {
    activities: getPublicActivities(),
    restricted: false,
  },
  onLoad(query: Record<string, string | undefined>) {
    const restricted = !!(query && query.mode === 'restricted');
    const service = getPrivacyService();
    this.setData({
      activities: getPublicActivities(),
      restricted: restricted || !service.guard.hasValidConsent(),
    });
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
