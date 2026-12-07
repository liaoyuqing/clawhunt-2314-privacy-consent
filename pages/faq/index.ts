import { PUBLIC_FAQS } from '../../utils/public-content';

/**
 * 常见问题：数据来自 utils/public-content.ts 的编译期常量，
 * 受限模式（暂不同意）下同样可读，不触达任何隐私接口。
 */
Page({
  data: {
    faqs: PUBLIC_FAQS,
  },
});
