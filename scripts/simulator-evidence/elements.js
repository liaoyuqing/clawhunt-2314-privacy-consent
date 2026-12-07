// 按 class 精确定位元素：小程序 class 是空格分隔的多值串，page.$('.agree-btn') 对
// class="btn-primary agree-btn" 不匹配，必须逐个元素取 class 后按空白切分比较。
async function findByClass(list, cls) {
  for (const el of list) {
    const c = (await el.attribute('class')) || '';
    if (c.split(/\s+/).indexOf(cls) >= 0) return el;
  }
  return null;
}

module.exports = { findByClass };