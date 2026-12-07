import type { ConsentScene, StartupDecision } from './privacy-types';

export interface StartupInputs {
  firstLaunch: boolean;
  needAuthorization: boolean;
  needReconsent: boolean;
}

/**
 * 启动拦截决策（纯函数，便于单元测试）：
 * - 首次启动 / needAuthorization=true / need_reconsent=true 时，首页渲染前先进入授权页。
 */
export function decideStartup(inputs: StartupInputs): StartupDecision {
  if (inputs.needReconsent) {
    return { action: 'consent-page', scene: 'version_update', reason: 'need_reconsent' };
  }
  if (inputs.needAuthorization) {
    return { action: 'consent-page', scene: 'first_launch', reason: 'need_authorization' };
  }
  if (inputs.firstLaunch) {
    return { action: 'consent-page', scene: 'first_launch', reason: 'first_launch' };
  }
  return { action: 'home', reason: 'granted' };
}

export function sceneOf(decision: StartupDecision): ConsentScene {
  return decision.scene || 'first_launch';
}