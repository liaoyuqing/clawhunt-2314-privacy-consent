import { getPrivacyService } from '../../../services/privacy-service';

Page({
  data: {
    policy: { title: '会员空间隐私保护指引', fullText: '' } as Record<string, string>,
  },
  onLoad() {
    const service = getPrivacyService();
    service.guard
      .loadPolicy()
      .then((policy) => {
        this.setData({ policy: { title: policy.title, fullText: policy.fullText } });
      })
      .catch((err) => {
        service.logger.warn('指引全文加载失败：' + String(err));
      });
  },
});