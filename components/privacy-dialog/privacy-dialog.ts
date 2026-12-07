import { privacyDialogBus } from "../../utils/privacy-dialog-bus";
import type { DialogState } from "../../utils/privacy-dialog-bus";
import { dialogOpenType } from "../../utils/privacy-types";

Component({
  properties: {
    scene: {
      type: String,
      value: "on_demand",
    },
  },
  data: {
    visible: false,
    title: "",
    summary: "",
    changeSummary: [] as string[],
    policyVersion: "",
    apiName: "",
    confirmText: "同意并继续",
    cancelText: "暂不同意",
    /** 原生 agreePrivacyAuthorization 能力是否可用：决定同意按钮是否带 open-type。 */
    nativeAgreeSupported: false,
    /** 同意按钮的 open-type：能力可用且当前确实需要授权时才绑定。 */
    openType: "",
    /** 本轮是否已完成同意结算：JS 与原生双通道只允许第一个完成。 */
    settled: false,
    /** JS 通道是否已经发出过同意事件，避免同一通道重复触发。 */
    tapSent: false,
  },
  lifetimes: {
    attached() {
      const self = this as unknown as { unsubscribe?: () => void; probeId?: number };
      self.unsubscribe = privacyDialogBus.subscribe((state: DialogState) => {
        const request = state.request;
        const supported = request ? !!request.nativeAgreeSupported : false;
        this.setData({
          visible: state.visible,
          title: request ? request.title : "",
          summary: request ? request.summary : "",
          changeSummary: request ? request.changeSummary : [],
          policyVersion: request ? request.policyVersion : "",
          apiName: request ? request.apiName : "",
          nativeAgreeSupported: supported,
          openType: "",
          settled: false,
          tapSent: false,
        });
        if (!state.visible || !supported) return;
        // 先渲染空 open-type，探测到「确实需要授权」后再绑定原生按钮：
        // 不需要授权时平台不会回调 bindagreeprivacyauthorization，绑了会断。
        self.probeId = (self.probeId || 0) + 1;
        const probeId = self.probeId;
        void dialogOpenType(supported).then((openType) => {
          if (self.probeId !== probeId || !this.data.visible) return;
          this.setData({ openType });
        });
      });
    },
    detached() {
      const self = this as unknown as { unsubscribe?: () => void };
      if (self.unsubscribe) self.unsubscribe();
    },
  },
  methods: {
    /**
     * 同意按钮的唯一结算入口：bindtap 与 bindagreeprivacyauthorization 都收敛到这里。
     * - 原生回调：只在能力可用时接受，成功后置 settled，后续 JS / 原生调用直接返回；
     * - JS 点击：未绑定 open-type 时立即结算；已绑定 open-type 时只登记一次，
     *   把结算让给原生回调，避免在微信隐私弹窗里点「拒绝」却被 JS 当成同意。
     */
    completeAgree(buttonId: string, source: "js" | "native") {
      if (this.data.settled) return;
      if (source === "native") {
        if (!this.data.nativeAgreeSupported) return;
        this.setData({ settled: true });
        this.triggerEvent("agree", { scene: this.properties.scene, source, buttonId });
        return;
      }
      if (this.data.tapSent) return;
      const openTypeBound = this.data.openType === "agreePrivacyAuthorization";
      this.setData({ tapSent: true, settled: !openTypeBound });
      this.triggerEvent("agree", { scene: this.properties.scene, source, buttonId });
    },
    /**
     * 同意按钮的 JS 事件路径：点击即产生「用户已同意」。
     * 离线环境与单元测试没有原生 open-type 行为时，靠这条路径驱动同意流程。
     */
    onAgreeTap() {
      this.completeAgree("agree-privacy-authorization", "js");
    },
    /**
     * 原生 open-type="agreePrivacyAuthorization" 的回调路径：真机上由微信触发。
     * 与 onAgreeTap 共用同一个 agree 事件，守卫侧保证只上报一次。
     * 兜底 / 离线环境没有 open-type，该回调不应产生任何同意行为。
     */
    onAgreeNative() {
      this.completeAgree("agree-privacy-authorization", "native");
    },
    onCancel() {
      this.triggerEvent("reject", { scene: this.properties.scene });
    },
  },
});
