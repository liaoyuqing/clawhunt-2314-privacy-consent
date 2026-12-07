import type { DialogRequest } from './privacy-types';

export interface DialogState {
  visible: boolean;
  request: DialogRequest | null;
}

export type DialogListener = (state: DialogState) => void;

/**
 * 授权弹窗总线：guard 决定「要不要弹、弹什么」，页面负责把状态渲染成
 * 自定义弹窗组件（components/privacy-dialog），组件的同意/拒绝再回灌 guard。
 */
export class PrivacyDialogBus {
  private state: DialogState = { visible: false, request: null };
  private listeners: DialogListener[] = [];

  getState(): DialogState {
    return this.state;
  }

  subscribe(listener: DialogListener): () => void {
    this.listeners.push(listener);
    listener(this.state);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  show(request: DialogRequest): void {
    this.state = { visible: true, request };
    this.emit();
  }

  hide(): void {
    this.state = { visible: false, request: null };
    this.emit();
  }

  private emit(): void {
    const snapshot = this.state;
    this.listeners.slice().forEach((l) => l(snapshot));
  }
}

export const privacyDialogBus = new PrivacyDialogBus();