import { type AppWindowHost, runsInAppWindow } from "../index.ts";

// The site's home page, where leaving from a browser tab goes.
export const HOME_URL = "/";

// The parts of window exitApp uses, so tests can pass a fake.
export interface ExitPage extends AppWindowHost {
  close(): void;
  readonly location: { assign(url: string): void };
}

// The browser's window.
export function browserExitPage(): ExitPage {
  return window;
}

export interface ExitOptions {
  /**
   * What Exit does where the page is not in an installed app's window (runsInAppWindow false),
   * such as an app window that has since moved into a browser tab. "home" (the default) goes to
   * HOME_URL. "close" calls close() there too, so Exit never navigates; a browser ignores it for a
   * tab a script did not open.
   */
  readonly tab?: "close" | "home";
}

// Leaves the game, for a start screen's Exit or a Quit question's Quit. An installed app's window
// (runsInAppWindow) closes, and never goes to another page; a game offers this only where the
// app can close (appCannotClose false). A browser tab goes to the site's home page, or with
// tab "close" is asked to close and never navigates.
export function exitApp(page: ExitPage, { tab = "home" }: ExitOptions = {}): void {
  if (tab === "close" || runsInAppWindow(page)) {
    page.close();
  } else {
    page.location.assign(HOME_URL);
  }
}
