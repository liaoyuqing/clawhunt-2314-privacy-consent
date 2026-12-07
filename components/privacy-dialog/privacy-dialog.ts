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
    /** 同意按钮使用 open-type="agreePrivacyAuthorization"，回调里才允许上报同意。 */
    onAgreeNative() {
      this.triggerEvent("agree", { scene: this.properties.scene, native: true });
    },
    onCancel() {
      this.triggerEvent("reject", { scene: this.properties.scene });
    },
  },
});