// @vitest-environment happy-dom
import { expect, it } from "vitest";

import type { SliderArt } from "../../../../ui/layout/slider.ts";
import { type ButtonState, createButton } from "./button.ts";
import { createFormRow } from "./formRow.ts";
import { createNavigationButton, createNavigationDisc } from "./navigationControl.ts";
import { createPager } from "./pager.ts";
import { createSlider } from "./slider.ts";

// A control refreshes on many frames in which nothing changed, so an unchanged refresh queues no
// mutation record.

const rule = { holdMs: 500, slopPx: 5 };
const art: SliderArt = {
  thumb: { height: 16, width: 10 },
  track: { caps: { left: 4, right: 4 }, height: 10 },
};
const looks = {
  menu: { faces: { rest: "/menu.png" }, name: "Menu" },
  pause: {
    faces: { pressedStrip: { durationMs: 180, frames: 3, url: "blob:pause" }, rest: "/pause.png" },
    name: "Pause",
  },
};
const getAction = () => null;

const buttonStates: [string, ButtonState][] = [
  ["available", { selected: true, toggled: true }],
  ["disabled", { availability: { kind: "disabled" } }],
  ["refused", { availability: { kind: "refused" } }],
  ["pointer refusal", { availability: { kind: "pointer-refusal" } }],
  ["unavailable", { availability: { kind: "unavailable", reason: "Locked" } }],
  ["omitted", { availability: { kind: "omitted" } }],
];

const controls: [string, () => { element: HTMLElement; refresh: () => void }][] = [
  ...buttonStates.map(([name, state]): (typeof controls)[number] => [
    `${name} button`,
    () => {
      const reason = document.createElement("p");
      const view = createButton(document, {
        content: { kind: "text", label: "Open" },
        getAction,
        getState: () => state,
        onPointerRefusal: () => {},
        reason,
        rule,
      });
      const element = document.createElement("div");
      element.append(view.element, reason);
      return { element, refresh: () => view.refresh() };
    },
  ]),
  [
    "switch row",
    () => {
      const row = createFormRow(document, {
        getAction,
        getState: () => ({ checked: true, value: "On" }),
        label: "Sound",
        note: "Plays sound.",
        rule,
        switch: true,
      });
      return {
        element: row.element,
        refresh: () => {
          row.setNote("Plays sound.");
          row.refresh();
        },
      };
    },
  ],
  [
    "slider",
    () => {
      const slider = createSlider(document, {
        change: () => {},
        getState: () => ({ refused: true, step: 2, value: "40%" }),
        label: "Volume",
        layout: { art },
        note: "Of the music.",
        slop: 5,
        steps: 5,
      });
      return {
        element: slider.element,
        refresh: () => {
          slider.setLabel("Volume");
          slider.setNote("Of the music.");
          slider.refresh();
        },
      };
    },
  ],
  [
    "pager",
    () => {
      const pager = createPager(document, {
        countText: () => "1 of 3",
        dots: true,
        labels: { next: "Next", previous: "Previous" },
        rule,
        state: () => ({ next: true, page: 0, pages: 3, previous: false }),
        step: () => {},
      });
      return { element: pager.element, refresh: () => pager.refresh() };
    },
  ],
  [
    "navigation disc",
    () => {
      const disc = createNavigationDisc(document, {
        getAction,
        looks,
        mode: "pause",
        reducedMotion: () => false,
        rule,
        size: "large",
        sizes: { large: { face: 35, icon: 20 } },
      });
      return {
        element: disc.element,
        refresh: () => {
          disc.setMode("pause");
          disc.setSize("large");
          disc.refresh();
        },
      };
    },
  ],
  [
    "navigation button",
    () => {
      const button = createNavigationButton(document, { getAction, looks, mode: "menu", rule });
      return {
        element: button.element,
        refresh: () => {
          button.setMode("menu");
          button.refresh();
        },
      };
    },
  ],
];

it.each(controls)("queues no mutation record on an unchanged refresh of a %s", (_, create) => {
  const { element, refresh } = create();
  const root = document.createElement("div");
  root.append(element);
  refresh();
  const observer = new MutationObserver(() => {});
  observer.observe(root, {
    attributes: true,
    characterData: true,
    childList: true,
    subtree: true,
  });
  refresh();
  expect(observer.takeRecords().map((record) => record.attributeName ?? record.type)).toEqual([]);
});
