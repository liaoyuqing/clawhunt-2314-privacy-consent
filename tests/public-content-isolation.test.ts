import { afterEach, describe, expect, it } from 'vitest';
import {
  PUBLIC_ACTIVITIES,
  PUBLIC_FAQS,
  deepClone,
  deepFreeze,
  getPublicActivities,
  getPublicFaqs,
  loadPublicActivities,
  type PublicActivity,
  type PublicFaq,
} from '../utils/public-content';

/**
 * 公开内容的隔离保证：常量逐层冻结 + 读取一律深拷贝。
 * 断言按「① 引用不同 ② 改副本不污染常量 ③ 常量严格模式下不可写 ④ FAQ 同理 ⑤ 异步加载同样是副本」排列，
 * 便于正文整段引用。深层结构来自 PublicActivity.meta.tags / PublicFaq.meta.tags（真实数据，不是测试专用字段）。
 */
const structuredCloneDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'structuredClone');

function restoreStructuredClone(): void {
  if (structuredCloneDescriptor) {
    Object.defineProperty(globalThis, 'structuredClone', structuredCloneDescriptor);
  } else {
    Reflect.deleteProperty(globalThis, 'structuredClone');
  }
}

describe('公开内容隔离：冻结常量 + 深拷贝读取', () => {
  afterEach(() => {
    restoreStructuredClone();
  });

  it('① 两次调用返回的数组、元素、嵌套对象与嵌套数组互不同引用', () => {
    const first = getPublicActivities();
    const second = getPublicActivities();

    expect(first).not.toBe(second);
    expect(first[0]).not.toBe(second[0]);
    expect(first[0].meta).not.toBe(second[0].meta);
    expect(first[0].meta!.tags).not.toBe(second[0].meta!.tags);

    // 与内存常量之间同样没有任何共享引用（浅拷贝会在这里红：元素或嵌套数组会是同一个对象）。
    expect(first).not.toBe(PUBLIC_ACTIVITIES);
    expect(first[0]).not.toBe(PUBLIC_ACTIVITIES[0]);
    expect(first[0].meta).not.toBe(PUBLIC_ACTIVITIES[0].meta);
    expect(first[0].meta!.tags).not.toBe(PUBLIC_ACTIVITIES[0].meta!.tags);

    // 结构等价：深拷贝只换引用，不改内容。
    expect(first).toEqual(PUBLIC_ACTIVITIES);
    expect(first[0].meta!.tags).toEqual(PUBLIC_ACTIVITIES[0].meta!.tags);
  });

  it('② 改返回值的嵌套数组与字段后，常量与下一次调用都不受影响', () => {
    const baselineTags = PUBLIC_ACTIVITIES[0].meta!.tags.slice();
    const baselineTitle = PUBLIC_ACTIVITIES[0].title;
    const first = getPublicActivities();

    // UI 直接改自己拿到的副本（深层也改）。
    first[0].meta!.tags.push('tampered-tag');
    first[0].meta!.tags[0] = 'overwritten-tag';
    first[0].title = '被 UI 改写的标题';

    // 内存常量不受影响。
    expect(PUBLIC_ACTIVITIES[0].meta!.tags).toEqual(baselineTags);
    expect(PUBLIC_ACTIVITIES[0].meta!.tags).not.toContain('tampered-tag');
    expect(PUBLIC_ACTIVITIES[0].title).toBe(baselineTitle);

    // 下一次调用拿到的仍是干净数据。
    const second = getPublicActivities();
    expect(second[0].meta!.tags).toEqual(baselineTags);
    expect(second[0].title).toBe(baselineTitle);
  });

  it('③ 常量每一层都被冻结：严格模式下写顶层元素、嵌套对象、嵌套数组都抛 TypeError', () => {
    const item = PUBLIC_ACTIVITIES[0];

    expect(Object.isFrozen(PUBLIC_ACTIVITIES)).toBe(true);
    expect(Object.isFrozen(item)).toBe(true);
    expect(Object.isFrozen(item.meta)).toBe(true);
    expect(Object.isFrozen(item.meta!.tags)).toBe(true);

    const writableItem = item as { title?: string; meta?: { tags: string[] } };
    expect(() => {
      writableItem.title = 'x';
    }).toThrow(TypeError);
    expect(() => {
      writableItem.meta = { tags: [] };
    }).toThrow(TypeError);
    expect(() => {
      writableItem.meta!.tags.push('x');
    }).toThrow(TypeError);
    expect(() => {
      (PUBLIC_ACTIVITIES as PublicActivity[]).push(item);
    }).toThrow(TypeError);

    expect(PUBLIC_ACTIVITIES[0].title).not.toBe('x');
    expect(PUBLIC_ACTIVITIES.length).toBe(3);
  });

  it('④ getPublicFaqs 同理：引用隔离、副本可改、常量冻结', () => {
    const first = getPublicFaqs();
    const second = getPublicFaqs();

    expect(first).not.toBe(second);
    expect(first).not.toBe(PUBLIC_FAQS);
    expect(first[0]).not.toBe(second[0]);
    expect(first[0]).not.toBe(PUBLIC_FAQS[0]);
    expect(first[0].meta).not.toBe(PUBLIC_FAQS[0].meta);
    expect(first[0].meta!.tags).not.toBe(PUBLIC_FAQS[0].meta!.tags);

    const baseline = PUBLIC_FAQS[0];
    const baselineTags = baseline.meta!.tags.slice();
    first[0].q = '被 UI 改写的提问';
    first[0].meta!.tags.push('tampered-tag');

    expect(PUBLIC_FAQS[0].q).toBe(baseline.q);
    expect(PUBLIC_FAQS[0].q).not.toBe('被 UI 改写的提问');
    expect(PUBLIC_FAQS[0].meta!.tags).toEqual(baselineTags);
    expect(getPublicFaqs()[0].q).toBe(baseline.q);

    expect(Object.isFrozen(PUBLIC_FAQS)).toBe(true);
    expect(Object.isFrozen(baseline)).toBe(true);
    expect(Object.isFrozen(baseline.meta!.tags)).toBe(true);
    const writableFaq = baseline as { a?: string };
    expect(() => {
      writableFaq.a = 'x';
    }).toThrow(TypeError);
    expect(() => {
      (PUBLIC_FAQS as PublicFaq[]).push(baseline);
    }).toThrow(TypeError);
  });

  it('⑤ loadPublicActivities 返回的也是深拷贝，不是常量本身', async () => {
    const list = await loadPublicActivities();

    expect(list).not.toBe(PUBLIC_ACTIVITIES);
    expect(list[0]).not.toBe(PUBLIC_ACTIVITIES[0]);
    expect(list[0].meta!.tags).not.toBe(PUBLIC_ACTIVITIES[0].meta!.tags);

    const baselineTags = PUBLIC_ACTIVITIES[0].meta!.tags.slice();
    list[0].meta!.tags.push('tampered-tag');
    list[0].title = '被异步副本改写';
    expect(PUBLIC_ACTIVITIES[0].meta!.tags).toEqual(baselineTags);
    expect(await loadPublicActivities()).toEqual(PUBLIC_ACTIVITIES);
  });

  it('deepClone / deepFreeze 自身：原始值与 null 原样返回，嵌套结构逐层复制与冻结', () => {
    expect(deepClone(null)).toBe(null);
    expect(deepClone(3)).toBe(3);
    expect(deepClone('s')).toBe('s');
    expect(deepClone(true)).toBe(true);

    const source = { a: [{ b: 1 }], c: null as null | string };
    const copy = deepClone(source);
    expect(copy).toEqual(source);
    expect(copy).not.toBe(source);
    expect(copy.a).not.toBe(source.a);
    expect(copy.a[0]).not.toBe(source.a[0]);

    const frozen = deepFreeze({ a: [{ b: 1 }] });
    expect(Object.isFrozen(frozen)).toBe(true);
    expect(Object.isFrozen(frozen.a)).toBe(true);
    expect(Object.isFrozen(frozen.a[0])).toBe(true);
  });

  it('⑥ structuredClone 不可用时回退手写递归，getPublicActivities 仍返回深拷贝且不污染常量', () => {
    Reflect.deleteProperty(globalThis, 'structuredClone');
    expect(typeof (globalThis as { structuredClone?: unknown }).structuredClone).toBe('undefined');

    const first = getPublicActivities();
    const second = getPublicActivities();

    expect(first).not.toBe(PUBLIC_ACTIVITIES);
    expect(first[0]).not.toBe(PUBLIC_ACTIVITIES[0]);
    expect(first[0].meta).not.toBe(PUBLIC_ACTIVITIES[0].meta);
    expect(first[0].meta!.tags).not.toBe(PUBLIC_ACTIVITIES[0].meta!.tags);
    expect(first).toEqual(PUBLIC_ACTIVITIES);

    first[0].meta!.tags.push('fallback-tag');
    first[0].title = '回退路径改写';
    expect(PUBLIC_ACTIVITIES[0].meta!.tags).not.toContain('fallback-tag');
    expect(PUBLIC_ACTIVITIES[0].title).not.toBe('回退路径改写');
    expect(second[0].meta!.tags).not.toContain('fallback-tag');
  });

  it('⑦ structuredClone 调用即抛错时同样回退，副本与常量引用完全隔离', () => {
    Object.defineProperty(globalThis, 'structuredClone', {
      configurable: true,
      writable: true,
      value: () => {
        throw new TypeError('structuredClone unavailable');
      },
    });

    const list = getPublicActivities();
    expect(list).not.toBe(PUBLIC_ACTIVITIES);
    expect(list[0].meta!.tags).not.toBe(PUBLIC_ACTIVITIES[0].meta!.tags);

    const baseline = PUBLIC_ACTIVITIES[0].meta!.tags.slice();
    list[0].meta!.tags.push('throwing-clone-tag');
    expect(PUBLIC_ACTIVITIES[0].meta!.tags).toEqual(baseline);
  });

  it('⑧ 对真实常量再次 deepFreeze 不抛错，且数组、元素、嵌套对象与嵌套数组逐层冻结', () => {
    expect(() => deepFreeze(PUBLIC_ACTIVITIES)).not.toThrow();
    expect(() => deepFreeze(PUBLIC_FAQS)).not.toThrow();

    expect(Object.isFrozen(PUBLIC_ACTIVITIES)).toBe(true);
    expect(Object.isFrozen(PUBLIC_ACTIVITIES[0])).toBe(true);
    expect(Object.isFrozen(PUBLIC_ACTIVITIES[0].meta)).toBe(true);
    expect(Object.isFrozen(PUBLIC_ACTIVITIES[0].meta!.tags)).toBe(true);
    expect(Object.isFrozen(PUBLIC_FAQS)).toBe(true);
    expect(Object.isFrozen(PUBLIC_FAQS[0].meta!.tags)).toBe(true);
  });

  it('⑨ 回退深拷贝处理自引用与共享引用：不栈溢出，副本自引用闭合且原对象不被改', () => {
    Reflect.deleteProperty(globalThis, 'structuredClone');
    expect(typeof (globalThis as { structuredClone?: unknown }).structuredClone).toBe('undefined');

    interface CyclicNode {
      name: string;
      self?: CyclicNode;
      child?: CyclicNode;
      shared?: { tag: string };
    }
    const shared = { tag: 'shared' };
    const original: CyclicNode = { name: 'root', shared };
    original.self = original;
    const twin: CyclicNode = { name: 'twin', shared };
    original.self.child = twin;

    const copy = deepClone(original);

    expect(copy).not.toBe(original);
    expect(copy.self).toBe(copy);
    expect(copy.self!.child).not.toBe(twin);
    expect(copy.shared).toBe(copy.self!.child!.shared);
    expect(copy.shared).not.toBe(shared);
    expect(original.self).toBe(original);
    expect(original.self!.child).toBe(twin);
    expect(original.shared).toBe(shared);
  });

  it('⑩ deepFreeze 处理自引用不抛错、逐层冻结且可重复调用', () => {
    interface CyclicNode {
      name: string;
      self?: CyclicNode;
    }
    const cyclic: CyclicNode = { name: 'cyclic' };
    cyclic.self = cyclic;

    expect(() => deepFreeze(cyclic)).not.toThrow();
    expect(Object.isFrozen(cyclic)).toBe(true);
    expect(Object.isFrozen(cyclic.self)).toBe(true);
    expect(() => deepFreeze(cyclic)).not.toThrow();
    expect(() => {
      (cyclic as { name: string }).name = 'mutated';
    }).toThrow(TypeError);
  });
});
