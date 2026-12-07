import { getPublicFaqs } from '../../utils/public-content';

/**
 * 常见问题：数据来自 utils/public-content.ts 的数据源（默认本地 fixture，
 * 可由 setPublicContentSource 换成公开接口适配器）；受限模式下同样可读，
 * 不触达任何隐私接口。onLoad 现读一次，保证页面打开时拿到当前数据源。
 */
Page({
  data: {
    faqs: getPublicFaqs(),
  },
  onLoad() {
    this.setData({ faqs: getPublicFaqs() });
  },
});
