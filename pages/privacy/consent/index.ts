import { getPrivacyService } from "../../../services/privacy-service";
import { wxSurface } from "../../../utils/wx-surface";
import type { ConsentScene } from "../../../utils/privacy-types";

Page({
  data: {
    scene: "first_launch" as ConsentScene,
    versionUpdate: false,
    submitting: false,
    /** 防重复提交标记（不使用 disabled，避免取消原生 agreePrivacyAuthorization 事件） */
    reported: false,
    agreed: false,
    declined: false,
    policy: {
      version: "",
      updatedAt: "",
      title: "会员空间隐私保护指引",
      summary: "",
    } as Record<string, string>,
    changeSummary: [] as string[],
  },
  onLoad(query: Record<string, string | undefined>) {
    const scene = query && query.scene === "version_update" ? "version_update" : "first_launch";
    this.setData({ scene, versionUpdate: scene === "version_update" });
    const service = getPrivacyService();
    // 新一轮授权：重置同意闸门，保证 JS 路径与原生路径中先到的一个完成上报。
    service.guard.resetAgreementGate();
    service.guard
      .loadPolicy()
      .then((policy) => {
        this.setData({
          policy: {
            version: policy.version,
            updatedAt: policy.updatedAt,
            title: policy.title,
            summary: policy.summary,
          },
          changeSummary: policy.changeSummary,
        });
      })
      .catch((err) => {
        service.logger.warn("指引摘要加载失败：" + String(err));
      });
  },
  /** 「查看完整指引」：打开微信隐私协议 + 跳转站内全文页。 */
  onOpenFullText() {
    const service = getPrivacyService();
    service.guard.openPrivacyContract(wxSurface());
    wx.navigateTo({ url: "/pages/privacy/full/index" });
  },
  /** 同意按钮点击：原生能力可用时以原生事件为准，否则走 JS 路径直接上报。 */
  onAgreeTap() {
    this.setData({ submitting: true });
    const service = getPrivacyService();
    void service.guard.onDialogAgree(this.data.scene, "agree-privacy-authorization", "js").then((result) => {
      if (result.consentId === "awaiting-native-event") return;
      this.onAgreeResult(result.ok);
    });
  },
  /** open-type=agreePrivacyAuthorization 的回调：在此上报一次 POST consents。 */
  async onAgreePrivacyAuthorization() {
    if (this.data.reported || this.data.agreed) return;
    this.setData({ reported: true });
    const service = getPrivacyService();
    const result = await service.guard.onDialogAgree(this.data.scene, "agree-privacy-authorization", "native");
    this.onAgreeResult(result.ok);
  },
  onAgreeResult(ok: boolean) {
    this.setData({ agreed: ok, submitting: false });
    if (ok) {
      wx.reLaunch({ url: "/pages/index/index" });
    }
  },
  /** 暂不同意：进入受限模式，仅可浏览公开活动列表与常见问题。 */
  onDecline() {
    this.setData({ declined: true, submitting: false });
    wx.reLaunch({ url: "/pages/activity/list/index?mode=restricted" });
  },
});
