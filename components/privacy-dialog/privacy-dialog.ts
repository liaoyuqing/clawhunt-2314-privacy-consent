import { privacyDialogBus } from "../../utils/privacy-dialog-bus";
import type { DialogState } from "../../utils/privacy-dialog-bus";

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
     */
    onAgreeNative() {
      this.triggerEvent("agree", { scene: this.properties.scene, source: "native" });
    },
    onCancel() {
      this.triggerEvent("reject", { scene: this.properties.scene });
    },
  },
});
