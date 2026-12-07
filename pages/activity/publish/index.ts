import { getPrivacyService } from "../../../services/privacy-service";

Page({
  data: {
    result: "尚未调用",
    invoked: false,
  },
  /**
   * 隐私守卫：弹窗同意后才真正调用受控隐私接口 chooseMedia。
   * invoke 内部直接调用 wx.chooseMedia，用来证明「同意后原调用继续执行」。
   */
  async onTrigger() {
    const service = getPrivacyService();
    try {
      const value = await service.guard.runGuarded("chooseMedia", () =>
        new Promise<string>((resolve) => {
          // 原调用在此继续执行：模拟器会弹出原生媒体选择器。
          this.setData({ invoked: true, result: "已调用 wx.chooseMedia，等待原生选择器返回" });
          wx.chooseMedia({
            count: 1,
            mediaType: ["image"],
            success: (res: { tempFiles?: unknown[] }) =>
              resolve("chooseMedia 已返回 " + ((res && res.tempFiles) || []).length + " 个临时文件"),
            fail: (err: { errMsg?: string }) =>
              resolve("chooseMedia 原生选择器结束：" + ((err && err.errMsg) || "fail")),
          });
        })
      );
      this.setData({ result: value });
    } catch (err) {
      this.setData({ result: "已取消：" + String(err), invoked: false });
      wx.showToast({ title: "未授权，已取消", icon: "none" });
    }
  },
  onDialogAgree() {
    getPrivacyService().guard.onDialogAgree("on_demand", "agree-privacy-authorization");
  },
  onDialogReject() {
    getPrivacyService().guard.onDialogReject("reject-privacy-authorization");
  },
});