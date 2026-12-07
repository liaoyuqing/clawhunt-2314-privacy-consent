import { getPrivacyService } from "../../../services/privacy-service";
import { wxSurface } from "../../../utils/wx-surface";
import { dialogOpenType, type ConsentScene } from "../../../utils/privacy-types";
import { PRIVACY_POLICY_SNAPSHOT } from "../../../utils/privacy-policy-snapshot";

Page({
  data: {
    scene: "first_launch" as ConsentScene,
    versionUpdate: false,
    submitting: false,
    /** 防重复提交标记（不使用 disabled，避免取消原生 agreePrivacyAuthorization 事件） */
    reported: false,
    /** 本轮是否已经完成同意结算：JS 与原生双通道只允许第一次生效。 */
    settled: false,
    /** JS 点击已登记，正在等待原生 agreePrivacyAuthorization 回调。 */
    awaitingNative: false,
    /**
     * 同意按钮的 open-type：必须同时满足「基础库支持」与「当前确实需要授权」。
     * 初始为空，onLoad 探测完成后才可能绑定，避免原生回调永远不来的死等。
     */
    openType: "",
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
    // 零请求渲染：同意前展示的摘要、版本与变更点全部来自仓库内打包快照。
    // 这里不调用 guard.loadPolicy()，也没有任何 wx.request / HTTP。
    this.setData({
      policy: {
        version: PRIVACY_POLICY_SNAPSHOT.version,
        updatedAt: PRIVACY_POLICY_SNAPSHOT.updatedAt,
        title: PRIVACY_POLICY_SNAPSHOT.title,
        summary: PRIVACY_POLICY_SNAPSHOT.summary,
      },
      changeSummary: PRIVACY_POLICY_SNAPSHOT.changeSummary,
    });
    void this.prepareAgreeButton();
  },
  /** 探测是否应绑定 open-type：能力可用 && wx.getPrivacySetting 返回 needAuthorization=true。 */
  async prepareAgreeButton() {
    const supported = typeof wx.canIUse === "function" && wx.canIUse("button.open-type.agreePrivacyAuthorization");
    const openType = await dialogOpenType(supported, wxSurface());
    this.setData({ openType });
  },
  /**
   * 同意成功后才刷新远端最新指引：失败静默，只影响后续弹窗的摘要缓存，
   * 不影响已经完成的同意流程，也不会阻塞跳转。
   */
  refreshPolicyAfterConsent() {
    const service = getPrivacyService();
    return service.guard.loadPolicy().catch((err) => {
      service.logger.warn("同意后刷新指引失败（不影响已同意流程）：" + String(err));
    });
  },
  /** 「查看完整指引」：打开微信隐私协议 + 跳转站内全文页。 */
  onOpenFullText() {
    const service = getPrivacyService();
    service.guard.openPrivacyContract(wxSurface());
    wx.navigateTo({ url: "/pages/privacy/full/index" });
  },
  /**
   * 同意按钮的唯一结算入口：bindtap 与 bindagreeprivacyauthorization 都走这里。
   * 用 settled 标记保证双通道只结算一次；JS 先到时若仍需原生授权，只登记等待，
   * 不替用户在微信隐私弹窗里做选择。
   */
  async completeAgree(buttonId: string, source: "js" | "native") {
    if (this.data.settled) return;
    if (source === "native" && this.data.openType !== "agreePrivacyAuthorization") return;
    this.setData({ submitting: true });
    const service = getPrivacyService();
    const result = await service.guard.onDialogAgree(this.data.scene, buttonId, source);
    if (result.consentId === "awaiting-native-event") {
      // 原生事件尚未到达：不置 settled，让原生回调仍能完成；守卫的确认计时会复核隐私状态。
      this.setData({ awaitingNative: true, submitting: false });
      return;
    }
    if (this.data.settled) return;
    this.setData({ settled: true, reported: true, awaitingNative: false });
    if (result.ok) void this.refreshPolicyAfterConsent();
    this.onAgreeResult(result.ok);
  },
  /** 同意按钮点击：open-type 已绑定时登记等待原生事件，未绑定时由 JS 路径直接上报。 */
  onAgreeTap() {
    return this.completeAgree("agree-privacy-authorization", "js");
  },
  /** open-type=agreePrivacyAuthorization 的回调：在此上报一次 POST consents。 */
  onAgreePrivacyAuthorization() {
    return this.completeAgree("agree-privacy-authorization", "native");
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
