import type { IpcRendererEvent } from 'electron';
import { contextBridge, ipcRenderer } from 'electron';
import type { PupApi, Unsubscribe } from '../shared/api';
import { CHANNELS } from '../shared/api';

function subscribe<T>(channel: string, listener: (payload: T) => void): Unsubscribe {
  const handler = (_event: IpcRendererEvent, payload: T): void => {
    listener(payload);
  };
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.off(channel, handler);
}

const api: PupApi = {
  send: (command) => {
    ipcRenderer.send(CHANNELS.command, command);
  },
  getState: () => ipcRenderer.invoke(CHANNELS.getState),
  onState: (listener) => subscribe(CHANNELS.state, listener),
  overlay: {
    ready: () => {
      ipcRenderer.send(CHANNELS.overlayReady);
    },
    reportStatus: (status) => {
      ipcRenderer.send(CHANNELS.overlayStatus, status);
    },
    reportRegion: (result) => {
      ipcRenderer.send(CHANNELS.overlayRegion, result);
    },
    copyDiagram: (diagram) => {
      ipcRenderer.send(CHANNELS.overlayDiagram, diagram);
    },
    onAction: (listener) => subscribe(CHANNELS.overlayAction, listener),
  },
  toolbar: {
    reportSize: (size) => {
      ipcRenderer.send(CHANNELS.toolbarSize, size);
    },
    drag: (phase) => {
      ipcRenderer.send(CHANNELS.toolbarDrag, phase);
    },
  },
  settings: {
    get: () => ipcRenderer.invoke(CHANNELS.getSettings),
    update: (patch) => ipcRenderer.invoke(CHANNELS.updateSettings, patch),
    chooseFolder: () => ipcRenderer.invoke(CHANNELS.chooseFolder),
  },
};

contextBridge.exposeInMainWorld('pup', api);
