import { afterEach, describe, expect, it } from 'vitest';
import {
  PUBLIC_ACTIVITIES,
  PUBLIC_FAQS,
  getPublicActivities,
  getPublicFaqs,
  type PublicActivity,
  type PublicFaq,
} from '../utils/public-content';
import {
  readPublicActivities,
  readPublicFaqs,
  setPublicContentSource,
  type PublicContentSource,
} from '../utils/public-content-source';

const injectedActivities: PublicActivity[] = [
  { id: 'EXT-1', title: '公开接口活动（虚构）', date: '2027-01-08 10:00', city: '成都', meta: { tags: ['公开源'] } },
];
const injectedFaqs: PublicFaq[] = [
  { q: '公开接口常见问题（虚构）', a: '由注入的数据源提供，不经过隐私接口。', meta: { tags: ['公开源'] } },
];

function createSource(overrides: Partial<PublicContentSource> = {}): PublicContentSource {
  return {
    activities: () => injectedActivities,
    faqs: () => injectedFaqs,
    ...overrides,
  };
}

describe('公开内容数据源：默认 fixture，可注入，失败返回空数组', () => {
  afterEach(() => {
    setPublicContentSource(null);
  });

  it('① 注入源后返回源内容且为深拷贝：改返回值不影响源与常量', () => {
    setPublicContentSource(createSource());

    const activities = getPublicActivities();
    const faqs = getPublicFaqs();

    expect(activities).toEqual(injectedActivities);
    expect(activities).not.toBe(injectedActivities);
    expect(activities[0]).not.toBe(injectedActivities[0]);
    expect(activities[0].meta!.tags).not.toBe(injectedActivities[0].meta!.tags);
    expect(faqs).toEqual(injectedFaqs);
    expect(faqs).not.toBe(injectedFaqs);

    activities[0].title = '改副本';
    activities[0].meta!.tags.push('tampered');
    (faqs as PublicFaq[]).push(injectedFaqs[0]);

    expect(injectedActivities[0].title).toBe('公开接口活动（虚构）');
    expect(injectedActivities[0].meta!.tags).not.toContain('tampered');
    expect(injectedFaqs.length).toBe(1);
    expect(PUBLIC_ACTIVITIES.length).toBe(3);
    expect(PUBLIC_FAQS.length).toBe(3);
  });

  it('② 注入源抛错时 fail-closed 返回空数组，不抛、不影响常量，还原后恢复 fixture', () => {
    const broken: PublicContentSource = {
      activities: () => {
        throw new Error('公开接口不可用');
      },
      faqs: () => {
        throw new Error('公开接口不可用');
      },
    };
    setPublicContentSource(broken);

    let activities: PublicActivity[] = [];
    let faqs: PublicFaq[] = [];
    expect(() => {
      activities = getPublicActivities();
      faqs = getPublicFaqs();
    }).not.toThrow();
    expect(activities).toEqual([]);
    expect(faqs).toEqual([]);
    expect(PUBLIC_ACTIVITIES.length).toBe(3);
    expect(PUBLIC_FAQS.length).toBe(3);

    setPublicContentSource(null);
    expect(getPublicActivities()).toEqual(PUBLIC_ACTIVITIES);
    expect(getPublicFaqs()).toEqual(PUBLIC_FAQS);
  });

  it('③ setPublicContentSource(null) 还原后回到 fixture，且仍是深拷贝', () => {
    setPublicContentSource(createSource());
    expect(getPublicActivities()).toEqual(injectedActivities);

    setPublicContentSource(null);
    const activities = getPublicActivities();
    const faqs = getPublicFaqs();

    expect(activities).toEqual(PUBLIC_ACTIVITIES);
    expect(activities).not.toBe(PUBLIC_ACTIVITIES);
    expect(faqs).toEqual(PUBLIC_FAQS);
    expect(faqs).not.toBe(PUBLIC_FAQS);
    expect(readPublicActivities()).toBe(PUBLIC_ACTIVITIES);
    expect(readPublicFaqs()).toBe(PUBLIC_FAQS);
  });

  it('④ 活动与 FAQ 两个读取入口共享同一数据源切换', () => {
    setPublicContentSource(createSource());
    expect(readPublicActivities()).toBe(injectedActivities);
    expect(readPublicFaqs()).toBe(injectedFaqs);
    expect(getPublicActivities()).toEqual(injectedActivities);
    expect(getPublicFaqs()).toEqual(injectedFaqs);

    setPublicContentSource(null);
    expect(readPublicActivities()).toBe(PUBLIC_ACTIVITIES);
    expect(readPublicFaqs()).toBe(PUBLIC_FAQS);
  });
});
