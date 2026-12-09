// A site landing page's install offer and router registration. It imports only the install
// modules and router registration, so the landing page loads none of the game or the launch.
import { wireInstallButton } from "./installButton.ts";
import { type InstallHost, watchInstall } from "./installFlow.ts";
import { registerRouter, type RouterContainer } from "./registerRouter.ts";

export interface LandingPageOptions {
  // The Install button's element id.
  readonly installId: string;
  // Whether to register the router: true in a production build, false on a dev server, which
  // serves no router worker.
  readonly register: boolean;
  // The router worker's URL, such as DEFAULT_SERVICE_WORKER_URL from buildContract.
  readonly serviceWorkerUrl: string;
  // The install steps dialog's element id (wireInstallButton's steps).
  readonly stepsId: string;
}

// The page's window, or a fake with the same parts.
export interface LandingPageHost extends InstallHost {
  readonly document: Pick<Document, "getElementById">;
  readonly HTMLDialogElement: abstract new (...args: never[]) => HTMLDialogElement;
  readonly navigator: InstallHost["navigator"] & { readonly serviceWorker?: RouterContainer };
}

// Sets up a landing page that does not run the game launch, as its script loads:
// - watchInstall(host) at once, before any element lookup, since beforeinstallprompt can fire
//   before the page has drawn anything;
// - wireInstallButton on the installId button and the stepsId dialog, skipped silently when the
//   button is missing or the steps element is not an HTMLDialogElement;
// - then, only when register is true, registerRouter with navigator.serviceWorker (undefined
//   where the browser has none) and serviceWorkerUrl, not awaited. Registering installs nothing;
//   the game's launch does.
export function setupLandingPage(options: LandingPageOptions, host: LandingPageHost): void {
  const { installId, register, serviceWorkerUrl, stepsId } = options;
  const flow = watchInstall(host);
  const button = host.document.getElementById(installId);
  const steps = host.document.getElementById(stepsId);
  if (button !== null && steps instanceof host.HTMLDialogElement) {
    wireInstallButton(flow, button, steps);
  }
  if (register) {
    const container = "serviceWorker" in host.navigator ? host.navigator.serviceWorker : undefined;
    void registerRouter(container, serviceWorkerUrl);
  }
}
