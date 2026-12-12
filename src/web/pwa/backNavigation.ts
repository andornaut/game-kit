// Back event routing and browser detection for the page navigation controller.
import { isFirefoxAndroid } from "./installState.ts";

// The window Event type createPageBackNavigation dispatches for each Back the guard keeps on the
// game when the game passes no onBack and no back interceptor takes the Back (routePageBack), so
// the game's screens listen for it on the window.
export const PAGE_BACK_EVENT = "back-pressed";

// The key that is a close request on a keyboard. The game's own keys handle it, so the close it
// causes is not a back press.
export const ESCAPE_KEY = "Escape";

// The close watchers that catch back, or undefined where the guard entry must: where the browser
// has none, and in Firefox for Android, which hands back to a close watcher only when its history
// can go back, and otherwise leaves the page.
export function backCloseWatcher<Factory>(
  userAgent: string,
  createCloseWatcher: Factory | undefined,
): Factory | undefined {
  return isFirefoxAndroid(userAgent) ? undefined : createCloseWatcher;
}

// The display modes an installed app runs in, any of which Firefox for Android may report.
export const INSTALLED_APP_DISPLAY_QUERY =
  "(display-mode: fullscreen), (display-mode: standalone), (display-mode: minimal-ui)";

// Whether the page runs as Firefox for Android's installed app, where the game leaves back to the
// browser: no close watcher and no guard entry, so the game never hears back.
// displayModeMatches answers a media query.
// WORKAROUND: https://bugzilla.mozilla.org/show_bug.cgi?id=2079243 Firefox for Android's
// installed app shows a blank page on back with no history and ignores window.close(), so the
// game leaves back to it. Remove this exception once the bug is fixed.
export function isFirefoxAndroidApp(
  userAgent: string,
  displayModeMatches: (query: string) => boolean,
): boolean {
  return isFirefoxAndroid(userAgent) && displayModeMatches(INSTALLED_APP_DISPLAY_QUERY);
}
