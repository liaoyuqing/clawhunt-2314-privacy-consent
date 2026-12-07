import { PRIVACY_POLICY_SNAPSHOT } from '../../../utils/privacy-policy-snapshot';

Page({
  data: {
    policy: {
      title: PRIVACY_POLICY_SNAPSHOT.title,
      fullText: PRIVACY_POLICY_SNAPSHOT.fullText,
    } as Record<string, string>,
  },
  /** 站内全文页同样零请求：只读仓库内打包快照，同意前打开也不会触达网络。 */
  onLoad() {
    this.setData({
      policy: {
        title: PRIVACY_POLICY_SNAPSHOT.title,
        fullText: PRIVACY_POLICY_SNAPSHOT.fullText,
      },
    });
  },
});