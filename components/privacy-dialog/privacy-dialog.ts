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
    /** 同意按钮的 open-type：能力不可用时为空串，按钮只走 bindtap。 */
    openType: "",
  },
  lifetimes: {
    attached() {
      const self = this as unknown as { unsubscribe?: () => void };
      self.unsubscribe = privacyDialogBus.subscribe((state: DialogState) => {
        const request = state.request;
        this.setData({
          visible: state.visible,
          title: request ? request.title : "",
          summary: request ? request.summary : "",
          changeSummary: request ? request.changeSummary : [],
          policyVersion: request ? request.policyVersion : "",
          apiName: request ? request.apiName : "",
          nativeAgreeSupported: request ? !!request.nativeAgreeSupported : false,
          openType: dialogOpenType(request ? request.nativeAgreeSupported : false),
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
     * 同意按钮的 JS 事件路径：点击即产生「用户已同意」。
     * 离线环境与单元测试没有原生 open-type 行为时，靠这条路径驱动同意流程。
     */
    onAgreeTap() {
      this.triggerEvent("agree", { scene: this.properties.scene, source: "js" });
    },
    /**
     * 原生 open-type="agreePrivacyAuthorization" 的回调路径：真机上由微信触发。
     * 与 onAgreeTap 共用同一个 agree 事件，守卫侧保证只上报一次。
     * 兜底 / 离线环境没有 open-type，该回调不应产生任何同意行为。
     */
    onAgreeNative() {
      if (!this.data.nativeAgreeSupported) return;
      this.triggerEvent("agree", { scene: this.properties.scene, source: "native" });
    },
    onCancel() {
      this.triggerEvent("reject", { scene: this.properties.scene });
    },
  },
});
