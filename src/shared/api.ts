import type { Size } from '../engine';
import type {
  AppCommand,
  AppState,
  DragPhase,
  OverlayAction,
  OverlayStatus,
  RegionResult,
  SettingsPatch,
  SettingsView,
} from './model';

export const CHANNELS = {
  // Renderer to main
  command: 'app:command',
  overlayReady: 'overlay:ready',
  overlayStatus: 'overlay:status',
  overlayRegion: 'overlay:region',
  overlayDiagram: 'overlay:diagram',
  toolbarSize: 'toolbar:size',
  toolbarDrag: 'toolbar:drag',
  getState: 'app:get-state',
  getSettings: 'settings:get',
  updateSettings: 'settings:update',
  chooseFolder: 'settings:choose-folder',
  // Main to renderer
  state: 'app:state',
  overlayAction: 'overlay:action',
} as const;

export type Unsubscribe = () => void;

/** Everything a window can ask of the main process. */
export interface PupApi {
  send(command: AppCommand): void;
  getState(): Promise<AppState>;
  onState(listener: (state: AppState) => void): Unsubscribe;
  overlay: {
    ready(): void;
    reportStatus(status: OverlayStatus): void;
    reportRegion(result: RegionResult): void;
    copyDiagram(diagram: string): void;
    onAction(listener: (action: OverlayAction) => void): Unsubscribe;
  };
  toolbar: {
    reportSize(size: Size): void;
    drag(phase: DragPhase): void;
  };
  settings: {
    get(): Promise<SettingsView>;
    update(patch: SettingsPatch): Promise<SettingsView>;
    chooseFolder(): Promise<SettingsView>;
  };
}
