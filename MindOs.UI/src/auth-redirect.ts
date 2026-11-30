import { broadcastResponseToMainFrame } from '@azure/msal-browser/redirect-bridge';

/**
 * Entry point for the page MSAL's sign-in popup returns to.
 *
 * Its own tiny bundle rather than the app: MSAL v5 needs the redirect URI to
 * run the bridge, which passes the provider's response back to the window that
 * opened the popup. Booting React, the router and the query client here would
 * only delay that and flash the HUD inside the popup.
 */
void broadcastResponseToMainFrame();
