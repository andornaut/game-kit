// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";

import {
  ACTIVATOR_SELECTOR,
  admitsShortcutEvent,
  admitsShortcutKey,
  admitsShortcutTarget,
  type ShortcutEventOptions,
  type ShortcutTargetOptions,
  type ShortcutTargetRule,
  TEXT_ENTRY_RULES,
  TEXT_ENTRY_SELECTOR,
} from "./shortcutKeys.ts";

const markup = (html: string) => {
  const host = document.createElement("div");
  host.innerHTML = html;
  return (selector: string) => host.querySelector(selector)!;
};

describe("admitsShortcutEvent", () => {
  it("rejects composition and system modifiers under every option", () => {
    const lenient: ShortcutEventOptions = { defaultPrevented: "admit", keyCode229: "admit" };
    for (const event of [
      { isComposing: true },
      { altKey: true },
      { ctrlKey: true },
      { metaKey: true },
    ]) {
      expect(admitsShortcutEvent({}, event)).toBe(false);
      expect(admitsShortcutEvent(lenient, event)).toBe(false);
    }
    expect(admitsShortcutEvent({}, { key: "w" })).toBe(true);
    expect(admitsShortcutEvent({}, {})).toBe(true);
  });

  it("rejects defaultPrevented and keyCode 229 by default, each with an admit option", () => {
    expect(admitsShortcutEvent({}, { defaultPrevented: true })).toBe(false);
    expect(admitsShortcutEvent({ defaultPrevented: "admit" }, { defaultPrevented: true })).toBe(
      true,
    );
    expect(admitsShortcutEvent({}, { keyCode: 229 })).toBe(false);
    expect(admitsShortcutEvent({ keyCode229: "admit" }, { keyCode: 229 })).toBe(true);
  });

  it("admits repeats by default and rejects them on request", () => {
    expect(admitsShortcutEvent({}, { repeat: true })).toBe(true);
    expect(admitsShortcutEvent({ repeat: "reject" }, { repeat: true })).toBe(false);
    expect(admitsShortcutEvent({ repeat: "reject" }, { repeat: false })).toBe(true);
  });

  it.each([
    [undefined, true, true],
    ["admit", true, true],
    ["reject", false, false],
    ["tab", false, true],
  ] as const)("with shift %s admits Shift+Slash %s and Shift+Tab %s", (shift, slash, tab) => {
    const options: ShortcutEventOptions = shift === undefined ? {} : { shift };
    expect(admitsShortcutEvent(options, { key: "?", shiftKey: true })).toBe(slash);
    expect(admitsShortcutEvent(options, { key: "Tab", shiftKey: true })).toBe(tab);
    expect(admitsShortcutEvent(options, { key: "?", shiftKey: false })).toBe(true);
  });

  // A pointer event has no key, so "tab" rejects Shift on it.
  it("reads mouse events, which have no key", () => {
    const click = new MouseEvent("pointerdown", { shiftKey: true });
    expect(admitsShortcutEvent({ shift: "tab" }, click)).toBe(false);
    expect(admitsShortcutEvent({}, click)).toBe(true);
  });
});

describe("admitsShortcutTarget", () => {
  it("rejects text entry by default and admits other targets", () => {
    const find = markup(
      '<input id="text"><input id="box" type="checkbox"><select id="pick"><option>a</option></select>' +
        '<textarea id="area"></textarea><div contenteditable id="edit"><b id="bold">b</b></div>' +
        '<div contenteditable="false" id="locked"></div><button id="go">Go</button>' +
        '<div contenteditable><p contenteditable="false" id="island"><i id="art">i</i>' +
        '<span contenteditable="true" id="inlet">t</span></p></div>',
    );
    for (const id of ["text", "box", "pick", "area", "edit", "bold", "inlet"]) {
      expect(admitsShortcutTarget({}, { key: "w", target: find(`#${id}`) })).toBe(false);
    }
    // A non-editable island inside editable content, and anything in it, is not text entry.
    for (const id of ["locked", "go", "island", "art"]) {
      expect(admitsShortcutTarget({}, { key: "w", target: find(`#${id}`) })).toBe(true);
    }
  });

  it("rejects every key on an activator with activators reject, after the rules", () => {
    const find = markup(
      '<button id="go"><b id="label">Go</b></button><a href="/" id="link">x</a>' +
        '<a id="bare">x</a><div role="button" id="role"></div><input id="text">',
    );
    for (const id of ["go", "label", "link", "role", "text"]) {
      expect(
        admitsShortcutTarget({ activators: "reject" }, { key: "q", target: find(`#${id}`) }),
      ).toBe(false);
    }
    expect(
      admitsShortcutTarget({ activators: "reject" }, { key: "q", target: find("#bare") }),
    ).toBe(true);
    expect(admitsShortcutTarget({}, { key: "q", target: find("#go") })).toBe(true);
    // With rules of its own, activators still applies.
    expect(
      admitsShortcutTarget(
        { activators: "reject", rules: [] },
        { key: "q", target: find("#role") },
      ),
    ).toBe(false);
    expect(ACTIVATOR_SELECTOR).toBe('a[href], button, [role="button"]');
  });

  it("admits a missing, window, document or plain target", () => {
    for (const target of [undefined, null, window, document, {}, "input", 3]) {
      expect(admitsShortcutTarget({}, { target })).toBe(true);
    }
  });

  it("rejects isContentEditable unless contentEditable is admit", () => {
    const target = { isContentEditable: true };
    expect(admitsShortcutTarget({}, { target })).toBe(false);
    expect(admitsShortcutTarget({ contentEditable: "reject" }, { target })).toBe(false);
    expect(admitsShortcutTarget({ contentEditable: "admit" }, { target })).toBe(true);
  });

  it("limits a rule to its keys and to the target itself with self", () => {
    const find = markup('<div role="slider" id="slider"><span id="thumb"></span></div>');
    const rules: ShortcutTargetRule[] = [
      { keys: ({ code }) => code === "ArrowLeft", selector: '[role="slider"]', self: true },
    ];
    expect(admitsShortcutTarget({ rules }, { code: "ArrowLeft", target: find("#slider") })).toBe(
      false,
    );
    expect(admitsShortcutTarget({ rules }, { code: "ArrowUp", target: find("#slider") })).toBe(
      true,
    );
    expect(admitsShortcutTarget({ rules }, { code: "ArrowLeft", target: find("#thumb") })).toBe(
      true,
    );
    const closest: ShortcutTargetRule[] = [
      { keys: ({ code }) => code === "ArrowLeft", selector: '[role="slider"]' },
    ];
    expect(
      admitsShortcutTarget({ rules: closest }, { code: "ArrowLeft", target: find("#thumb") }),
    ).toBe(false);
  });

  it("replaces the default rules", () => {
    const target = document.createElement("input");
    expect(admitsShortcutTarget({ rules: [] }, { target })).toBe(true);
    expect(admitsShortcutTarget({ rules: TEXT_ENTRY_RULES }, { target })).toBe(false);
    expect(admitsShortcutTarget({ rules: [{ selector: TEXT_ENTRY_SELECTOR }] }, { target })).toBe(
      false,
    );
  });
});

describe("admitsShortcutKey", () => {
  it("applies both halves", () => {
    const input = document.createElement("input");
    const button = document.createElement("button");
    expect(admitsShortcutKey({}, { key: "w", target: button })).toBe(true);
    expect(admitsShortcutKey({}, { key: "w", target: input })).toBe(false);
    expect(admitsShortcutKey({}, { ctrlKey: true, key: "w", target: button })).toBe(false);
    expect(
      admitsShortcutKey({ shift: "reject" }, { key: "W", shiftKey: true, target: button }),
    ).toBe(false);
  });
});

// Each game's current admission, written with these options.
describe("game configurations", () => {
  const CONFIRM = new Set(["Enter", "NumpadEnter", "Space"]);
  const ADJUST = new Set(["ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"]);
  const confirm = ({ code }: { readonly code?: string }) => CONFIRM.has(code ?? "");
  const archieRules: ShortcutTargetRule[] = [
    { selector: '[contenteditable]:not([contenteditable="false"])' },
    { selector: "textarea, select", self: true },
    {
      keys: ({ code }) => ADJUST.has(code ?? ""),
      selector: 'input[type="range" i], [role="slider"]',
      self: true,
    },
    {
      selector:
        'input:not([type="button" i], [type="checkbox" i], [type="radio" i], [type="reset" i], ' +
        '[type="submit" i], [type="range" i], [role="slider"])',
      self: true,
    },
  ];
  // sceneKeyAllowed; nativeButtonKeyAllowed drops the last two rules.
  const archieScene: ShortcutTargetOptions = {
    rules: [
      ...archieRules,
      { keys: confirm, selector: "button" },
      { keys: confirm, selector: 'input:not([type="range" i], [role="slider"])', self: true },
    ],
  };
  const archieButton: ShortcutTargetOptions = { rules: archieRules };

  it("expresses Archie's scene and native-button admission", () => {
    const find = markup(
      '<button id="go"><span id="label">Go</span></button><input id="text"><input id="box" type="checkbox">' +
        '<input id="range" type="range"><div role="slider" id="slider"></div>' +
        '<input id="spin" role="slider"><select id="pick"></select><div contenteditable id="edit"></div>',
    );
    const admits = (options: ShortcutTargetOptions, code: string, id: string) =>
      admitsShortcutKey(options, { code, target: find(`#${id}`) });
    for (const code of CONFIRM) {
      expect(admits(archieScene, code, "go")).toBe(false);
      expect(admits(archieScene, code, "label")).toBe(false);
      expect(admits(archieScene, code, "box")).toBe(false);
      expect(admits(archieButton, code, "go")).toBe(true);
      expect(admits(archieButton, code, "box")).toBe(true);
      expect(admits(archieScene, code, "range")).toBe(true);
    }
    for (const code of ADJUST) {
      expect(admits(archieScene, code, "range")).toBe(false);
      expect(admits(archieScene, code, "slider")).toBe(false);
      expect(admits(archieScene, code, "spin")).toBe(false);
    }
    for (const code of ["ArrowUp", "ArrowDown", "KeyW"]) {
      expect(admits(archieScene, code, "range")).toBe(true);
      expect(admits(archieScene, code, "spin")).toBe(true);
      expect(admits(archieScene, code, "go")).toBe(true);
      expect(admits(archieScene, code, "box")).toBe(true);
      for (const id of ["text", "pick", "edit"]) {
        expect(admits(archieScene, code, id)).toBe(false);
      }
    }
    expect(admitsShortcutKey(archieScene, { code: "Slash", key: "?", shiftKey: true })).toBe(true);
    expect(admitsShortcutKey(archieScene, { code: "KeyW", keyCode: 229 })).toBe(false);
    expect(admitsShortcutKey(archieScene, { code: "", target: window })).toBe(true);
    expect(
      admitsShortcutKey(archieScene, { code: "KeyW", target: { isContentEditable: true } }),
    ).toBe(false);
  });

  const CHIBI = "input,textarea,select,[contenteditable],[role=textbox],dialog[open]";
  const chibiMap: ShortcutEventOptions & ShortcutTargetOptions = {
    contentEditable: "admit",
    rules: [{ selector: `${CHIBI},[role=slider]` }],
    shift: "reject",
  };
  const chibiStage = { ...chibiMap, shift: "tab" } as const;
  const chibiPause = {
    contentEditable: "admit",
    defaultPrevented: "admit",
    rules: [{ selector: CHIBI }],
  } as const;

  it("expresses Chibi's foreground, pause and gameplay admission", () => {
    const find = markup(
      '<dialog open><button id="inside">x</button></dialog><button id="go">Go</button>' +
        '<div role="slider" id="slider"><span id="thumb"></span></div><div role="textbox" id="field"></div>' +
        '<div contenteditable="false" id="locked"></div>',
    );
    const at = (id: string) => find(`#${id}`);
    for (const id of ["inside", "thumb", "field", "locked"]) {
      expect(admitsShortcutKey(chibiMap, { key: "ArrowUp", target: at(id) })).toBe(false);
    }
    expect(admitsShortcutKey(chibiMap, { key: "ArrowUp", target: at("go") })).toBe(true);
    expect(admitsShortcutKey(chibiMap, { key: "ArrowUp", shiftKey: true, target: at("go") })).toBe(
      false,
    );
    expect(admitsShortcutKey(chibiStage, { key: "Tab", shiftKey: true, target: at("go") })).toBe(
      true,
    );
    expect(admitsShortcutKey(chibiStage, { key: "ArrowUp", shiftKey: true })).toBe(false);
    expect(
      admitsShortcutKey(chibiPause, { defaultPrevented: true, key: "p", target: at("thumb") }),
    ).toBe(true);
    expect(admitsShortcutKey(chibiPause, { key: "P", shiftKey: true, target: at("inside") })).toBe(
      false,
    );
    expect(admitsShortcutKey(chibiPause, { key: "p", target: { isContentEditable: true } })).toBe(
      true,
    );
    // keyboardActions: the event half alone, without keyCode 229.
    expect(admitsShortcutEvent({ keyCode229: "admit" }, { keyCode: 229, shiftKey: true })).toBe(
      true,
    );
    expect(admitsShortcutEvent({ keyCode229: "admit" }, { defaultPrevented: true })).toBe(false);
  });

  it("expresses Ada's desktop, control and exit admission", () => {
    const find = markup(
      '<button id="go">Go</button><a id="link">x</a><div role="button" id="role"></div>' +
        '<input id="text"><div contenteditable="false" id="locked"><i id="inner"></i></div>',
    );
    const at = (id: string) => find(`#${id}`);
    const desktop: ShortcutEventOptions = { keyCode229: "admit" };
    const controls: ShortcutTargetOptions = {
      contentEditable: "admit",
      rules: [
        {
          selector: "input,textarea,select,button,a,[contenteditable]:not([contenteditable=false])",
        },
      ],
    };
    const exit: ShortcutTargetOptions = { rules: [{ selector: "input,textarea,select" }] };
    expect(admitsShortcutEvent(desktop, { keyCode: 229, repeat: true, shiftKey: true })).toBe(true);
    expect(admitsShortcutEvent(desktop, { defaultPrevented: true })).toBe(false);
    for (const id of ["go", "link", "text"]) {
      expect(admitsShortcutTarget(controls, { code: "KeyW", target: at(id) })).toBe(false);
    }
    for (const id of ["role", "locked", "inner"]) {
      expect(admitsShortcutTarget(controls, { code: "KeyW", target: at(id) })).toBe(true);
    }
    expect(admitsShortcutTarget(exit, { code: "KeyQ", target: at("text") })).toBe(false);
    expect(admitsShortcutTarget(exit, { code: "KeyQ", target: at("go") })).toBe(true);
    expect(admitsShortcutTarget(exit, { code: "KeyQ", target: { isContentEditable: true } })).toBe(
      false,
    );
    const activators: ShortcutTargetOptions = {
      rules: [{ selector: TEXT_ENTRY_SELECTOR }, { selector: "button, a[href], [role=button]" }],
    };
    expect(admitsShortcutTarget(activators, { target: at("role") })).toBe(false);
    expect(admitsShortcutTarget(activators, { target: at("link") })).toBe(true);
    // The Kit defaults: Q exit leaves a non-editable island's keys to the game, and the activators
    // option leaves every key to a button.
    const editor = markup(
      '<div contenteditable><span contenteditable="false" id="island"></span><b id="typed"></b></div>',
    );
    expect(admitsShortcutTarget({}, { code: "KeyQ", target: editor("#island") })).toBe(true);
    expect(admitsShortcutTarget({}, { code: "KeyQ", target: editor("#typed") })).toBe(false);
    const kitControls: ShortcutTargetOptions = { activators: "reject", contentEditable: "admit" };
    expect(admitsShortcutTarget(kitControls, { code: "KeyW", target: at("go") })).toBe(false);
    expect(admitsShortcutTarget(kitControls, { code: "KeyW", target: at("inner") })).toBe(true);
  });
});
