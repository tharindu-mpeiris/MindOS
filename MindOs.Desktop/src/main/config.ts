/**
 * Runtime configuration of the main process.
 */
import { app } from 'electron';

/** The backend's base URL. Override with `MINDOS_API_URL`. */
export const API_BASE_URL = (process.env.MINDOS_API_URL ?? 'http://localhost:8000').replace(/\/$/, '');

/** The custom scheme the browser hands sign-in back on. */
export const PROTOCOL = 'mindos';

/** Whether this is a development run (electron-vite dev server). */
export const IS_DEV = !app.isPackaged;

/** The renderer dev server URL in development, from electron-vite. */
export const RENDERER_DEV_URL = process.env.ELECTRON_RENDERER_URL;
