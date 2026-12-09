// Each browser's own install steps, the same in every game: the words, the glyph of the control
// they start from, and the steps dialog's markup that dom/launch/installButton opens. Pure, so a
// build step can write the markup into a page and a game script can show the words.
import type { InstallStepsKind } from "./installState.ts";

export interface InstallStepsEntry {
  readonly steps: string;
  readonly title: string;
}

export type InstallStepsText = Readonly<Record<InstallStepsKind, InstallStepsEntry>>;

export const INSTALL_STEPS_TEXT: InstallStepsText = {
  chromiumAndroid: {
    steps: "Tap the menu, then Add to Home screen or Install app.",
    title: "Install app",
  },
  chromiumDesktop: {
    steps: "Choose Install in the address bar or the browser menu.",
    title: "Install app",
  },
  firefoxAndroid: {
    steps: "Tap the menu, then More, then Add app to Home screen.",
    title: "Add app to Home screen",
  },
  firefoxDesktop: {
    steps: "Firefox can't install this game. Open it in Chrome or Edge to install.",
    title: "Not available in Firefox",
  },
  ios: { steps: "Tap Share, then Add to Home Screen.", title: "Add to Home Screen" },
  other: {
    steps: "Use your browser's menu to install it or add it to your home screen.",
    title: "Install",
  },
  safariMac: { steps: "Choose File, then Add to Dock.", title: "Add to Dock" },
  samsungInternet: {
    steps: "Tap the menu, then Add page to, then Home screen.",
    title: "Add to Home screen",
  },
};

// The control a kind's steps start from: the address bar's install glyph, the browser's menu or
// Share. The game draws each in its own art.
export type InstallStepsGlyph = "install" | "menu" | "share";

const GLYPHS: Readonly<Record<InstallStepsKind, InstallStepsGlyph | undefined>> = {
  chromiumAndroid: "menu",
  chromiumDesktop: "install",
  firefoxAndroid: "menu",
  firefoxDesktop: undefined,
  ios: "share",
  other: "menu",
  safariMac: "menu",
  samsungInternet: "menu",
};

/** The glyph drawn before kind's steps, or undefined for Firefox on a computer, which has none. */
export function installStepsGlyph(kind: InstallStepsKind): InstallStepsGlyph | undefined {
  return GLYPHS[kind];
}

// The class names the dialog's markup carries, for the game's stylesheet.
export const INSTALL_STEPS_CLASSES = {
  body: "game-kit-install-steps-body",
  close: "game-kit-install-steps-close",
  dialog: "game-kit-install-steps",
} as const;

export interface InstallStepsDialogOptions {
  // Classes the game adds to each part beside the kit's own.
  readonly classes?: Partial<Record<keyof typeof INSTALL_STEPS_CLASSES, string>>;
  // The close button's label.
  readonly closeLabel: string;
  // The dialog's id, which prefixes each title's id: a letter, then letters, digits, - or _.
  readonly id: string;
  // Default: INSTALL_STEPS_TEXT.
  readonly text?: InstallStepsText;
}

const ID = /^[A-Za-z][\w-]*$/u;
const ESCAPES: Readonly<Record<string, string>> = {
  '"': "&quot;",
  "&": "&amp;",
  "'": "&#39;",
  "<": "&lt;",
  ">": "&gt;",
};
const escaped = (text: string) => text.replaceAll(/["&'<>]/gu, (character) => ESCAPES[character]!);

/**
 * The steps dialog wireInstallButton opens: one hidden section per kind in kind order, marked
 * data-steps with the kind and titled by an h2 whose id is `${id}-${kind}`, then the close button,
 * the dialog's only button.
 */
export function installStepsDialogHtml(options: InstallStepsDialogOptions): string {
  const { classes = {}, closeLabel, id, text = INSTALL_STEPS_TEXT } = options;
  if (!ID.test(id)) {
    throw new RangeError(`Install steps dialog id must be a letter then [A-Za-z0-9_-], not ${id}`);
  }
  const className = (part: keyof typeof INSTALL_STEPS_CLASSES) =>
    escaped([INSTALL_STEPS_CLASSES[part], classes[part]].filter(Boolean).join(" "));
  const sections = (Object.keys(text) as InstallStepsKind[]).sort().map((kind) => {
    const { steps, title } = text[kind];
    return (
      `<div data-steps="${kind}" hidden>` +
      `<h2 id="${id}-${kind}">${escaped(title)}</h2>` +
      `<p>${escaped(steps)}</p></div>`
    );
  });
  return [
    `<dialog class="${className("dialog")}" id="${id}" aria-labelledby="${id}-other">`,
    `<div class="${className("body")}">`,
    ...sections,
    `<button class="${className("close")}" type="button">${escaped(closeLabel)}</button>`,
    "</div>",
    "</dialog>",
  ].join("\n");
}
