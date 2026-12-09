// Router worker registration, apart from the launch, so a site page that only registers the
// router loads none of the launch's installer, stores or transfers.

// The router's registration options. updateViaCache "none" fetches each router update past the
// HTTP cache.
export const ROUTER_REGISTRATION = { scope: "/", updateViaCache: "none" } as const;

// What registerRouter needs of navigator.serviceWorker.
export interface RouterContainer {
  register(url: string, options: { scope: string; updateViaCache: "none" }): Promise<unknown>;
}

// Registers the router from a site page, such as "/", that does not run the game launch, so an app
// installed from that page is served by the router, offline too once a launch has installed a
// build. Pass navigator.serviceWorker, which is undefined where the browser has no service
// workers. Resolves whether the router registered; a failure is logged, never thrown.
export async function registerRouter(
  container: RouterContainer | undefined,
  serviceWorkerUrl: string,
): Promise<boolean> {
  if (container === undefined) {
    return false;
  }
  try {
    await container.register(serviceWorkerUrl, ROUTER_REGISTRATION);
    return true;
  } catch (error) {
    console.warn("Service worker registration failed; the app may not open offline.", error);
    return false;
  }
}
