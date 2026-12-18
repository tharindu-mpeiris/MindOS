/**
 * The preload bridge. Runs sandboxed, before any renderer code, and exposes exactly one frozen
 * object, `window.mindos`. Renderers never touch `ipcRenderer` directly.
 */
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
// Channel names only: a sandboxed preload can't load node_modules (zod included).
import { INVOKE, PUSH, SEND } from '../shared/ipc-channels';
import type { MindosBridge, Unsubscribe } from './api';

/** Subscribe to a push channel, returning an unsubscribe function. */
function listen<T>(channel: string, listener: (payload: T) => void): Unsubscribe {
  const handler = (_event: IpcRendererEvent, payload: T): void => {
    listener(payload);
  };
  ipcRenderer.on(channel, handler);
  return () => {
    ipcRenderer.removeListener(channel, handler);
  };
}

const bridge: MindosBridge = {
  api: (request) => ipcRenderer.invoke(INVOKE.apiRequest, request),
  deviceId: () => ipcRenderer.invoke(INVOKE.deviceId),
  auth: {
    state: () => ipcRenderer.invoke(INVOKE.authState),
    start: (provider) => ipcRenderer.invoke(INVOKE.authStart, { provider }),
    cancel: () => ipcRenderer.invoke(INVOKE.authCancel),
    signOut: () => ipcRenderer.invoke(INVOKE.authSignOut),
    onChanged: (listener) => listen(PUSH.authChanged, listener),
    onSignInEnded: (listener) => listen(PUSH.authSignInEnded, listener),
  },
  dialogs: {
    open: (request) => ipcRenderer.invoke(INVOKE.dialogOpen, request),
    closeSelf: () => {
      ipcRenderer.send(SEND.dialogClose);
    },
  },
  config: {
    saved: () => {
      ipcRenderer.send(SEND.configSaved);
    },
    onSaved: (listener) => listen(PUSH.configSaved, listener),
  },
  robot: {
    dragStart: () => {
      ipcRenderer.send(SEND.robotDragStart);
    },
    dragMove: (dx, dy) => {
      ipcRenderer.send(SEND.robotDragMove, { dx, dy });
    },
    dragEnd: () => {
      ipcRenderer.send(SEND.robotDragEnd);
    },
    setHitTest: (inside) => {
      ipcRenderer.send(SEND.robotHitTest, { inside });
    },
    setBubble: (open, width, height) => {
      ipcRenderer.send(SEND.robotBubble, { open, width, height });
    },
    openMenu: () => {
      ipcRenderer.send(SEND.robotMenu);
    },
    hide: () => {
      ipcRenderer.send(SEND.robotHide);
    },
    move: (target) => {
      ipcRenderer.send(SEND.robotMove, target);
    },
    setConversation: (active) => {
      ipcRenderer.send(SEND.robotConversation, { active });
    },
    onWake: (listener) => listen(PUSH.robotWake, listener),
    onLayout: (listener) => listen(PUSH.robotLayout, listener),
    onWalk: (listener) => listen(PUSH.robotWalk, listener),
    onMenuAction: (listener) => listen(PUSH.robotMenuAction, listener),
  },
};

contextBridge.exposeInMainWorld('mindos', Object.freeze(bridge));
