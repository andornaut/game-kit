import { MODAL_CONTENT } from "../../modalLayout.ts";
import type { Rect } from "../../rect.ts";
import type { ActionOutset } from "../actions/actionGroup.ts";
import { HIT_RULE, hitMargin } from "../actions/hitAreas.ts";
import { type ActionProjection, IDENTITY_PROJECTION, projectRect } from "../projection.ts";
import { checkWholeUnits } from "../wholeUnits.ts";

// Modal frames: a card centred in the game's content rect at a width family's width, or a
// full-screen view or non-modal page that is the content rect itself, with a header holding an
// optional centred title, optional start content and an optional close control, a scroll body
// and an optional pinned footer. Every input and output is a whole game unit, and every length is
// measured from the card's outer edge, so a skin (a CSS face or nine-slice art) never moves the
// content. Where a length splits unevenly the odd unit goes right or below: centring leaves it
// after the content.

// page: placed as fullScreen; the DOM frame opens it without modal isolation.
export type ModalFrameVariant = "card" | "fullScreen" | "page";

// Width families by name, in whole units: the game's own, such as { large: 688, medium: 500,
// small: 400 }.
export type ModalWidthFamilies = Readonly<Record<string, number>>;

// A rect placed from its container's top-right corner: x is the distance in from the right edge
// to the rect's right side and y the distance down from the top edge. Negative values reach past
// the edge.
export interface CornerRect {
  readonly height: number;
  readonly width: number;
  readonly x: number;
  readonly y: number;
}

export interface ModalClose {
  // The drawn face, from the card's corner (or the view's, full screen).
  readonly face: CornerRect;
  // The press target, which must contain the face. Default: centred on the face by HIT_RULE, its
  // margin rounded up and grown to minTarget, the odd unit right and below. It is never clamped
  // or shifted to fit the card: it may reach past the card's edge.
  readonly press?: CornerRect;
}

// The game's content in a header slot, such as its resource balances at the start or a Skip
// action at the end: its measured or given size in whole units.
export interface ModalFrameStart {
  readonly height: number;
  readonly width: number;
}

// Insets from the frame's edges, each defaulting to the padding.
export interface ModalFrameInsets {
  // Between the frame's bottom and the footer, or without a footer the body content's end.
  readonly bottom?: number;
  // Between the frame's sides and the body content and the footer.
  readonly side?: number;
}

export interface ModalFrameContext {
  // The game's content rect, such as its safe play area, in whole units.
  readonly content: Rect;
  // The backdrop's rect in the same space, such as the whole screen past letterbox bars.
  // Default: the frame root's area, unplaced.
  readonly backdrop?: Rect;
  readonly variant?: ModalFrameVariant;
  // The card's width families and the one it takes. Card only.
  readonly families?: ModalWidthFamilies;
  readonly family?: string;
  readonly close?: ModalClose;
  // The gap below the close target and above a footer. Default 8.
  readonly gap?: number;
  // The least space between a card and the content rect's edges. Default 16. Card only.
  readonly margin?: number;
  // The space inside the card's edges around the title and, unless insets say otherwise, the
  // body and footer. Default MODAL_CONTENT.padding.
  readonly padding?: number;
  readonly insets?: ModalFrameInsets;
  readonly project?: ActionProjection;
  // Start content, placed the padding in from the card's start (left) edge and centred down the
  // header. The title keeps clear of it on both sides. Omit for a header without one.
  readonly start?: ModalFrameStart;
  // End content, such as dialogue's Skip: placed the padding in from the card's end (right) edge,
  // or with a close control the gap before the close's press target, and centred down the header.
  // The title keeps clear of it on both sides. Omit for a header without one.
  readonly end?: ModalFrameStart;
  // The width of a lead column at the start side under the header, such as dialogue's portrait
  // and words: the side inset in from the card's left edge, from the header to the bottom inset,
  // with the body and footer the gap after it. Omit for a frame without one.
  readonly lead?: number;
  // The title's least clearance from each side, such as a page's Pause or Menu button over its
  // start corner: the button's press target from the edge plus the gap. Default 0.
  readonly titleClearance?: number;
  // Full screen and page only: the body is the whole frame, under the header, the footer and the
  // close control, with no insets, for a world view such as a map.
  readonly bleed?: boolean;
}

export interface ModalTitleSize {
  // The title box's height at its room's width: data, or the measured wrapped text.
  readonly height: number;
  // The space above and below the title box in the header. Default: the padding.
  readonly inset?: number;
  // Moves the title box down (or up, negative) from its centred place, for the game's ink
  // placement. Default 0.
  readonly inkOffset?: number;
  // The title box's width for a title sized to its content, such as a pill: at most the room
  // between the clearances, centred on the card. Default: the room.
  readonly width?: number;
}

export interface ModalFrameSizes {
  // The body content's natural height, without the body's insets.
  readonly body: number;
  // Omit for a frame without a title: its header is the padding or the close clearance.
  readonly title?: ModalTitleSize;
  // How far the first body content's press areas reach above it, so they clear the close target
  // by the gap. Default 0.
  readonly bodyOutset?: number;
  // The footer action group's height (arrangeActions group.height); omit for no footer.
  readonly footer?: number;
  // The lead column content's natural height, with context.lead and only then. A taller lead
  // column makes the card taller, up to its cap.
  readonly lead?: number;
}

// The widths the game lays out its parts in: the card, the title box, the body content and the
// footer's room (arrangeActions context.width), each beside a lead column where there is one.
export interface ModalFrameRooms {
  readonly body: number;
  readonly card: number;
  readonly footer: number;
  readonly title: number;
}

interface PlacedModalClose {
  readonly face: Rect;
  // The press target's reach past the face on each side, nonnegative.
  readonly outset: ActionOutset;
  readonly press: Rect;
}

export interface ModalFrameLayout {
  // With context.backdrop only.
  readonly backdrop?: Rect;
  // The body's scroll viewport; its content sits bodyInset in from its edges.
  readonly body: Rect;
  readonly bodyInset: ActionOutset;
  readonly card: Rect;
  readonly close?: PlacedModalClose;
  // The footer's room; its action group's box.
  readonly footer?: Rect;
  readonly header: Rect;
  // With context.lead only: the lead column, which scrolls its content when it is taller.
  readonly lead?: Rect;
  // Whether the body content is taller than its viewport.
  readonly scrolls: boolean;
  // With context.start only: the start slot, which clips its content.
  readonly start?: Rect;
  // With context.end only: the end slot, which clips its content.
  readonly end?: Rect;
  // Without a title, an empty box centred in the header.
  readonly title: Rect;
  readonly variant: ModalFrameVariant;
}

export const MODAL_FRAME = {
  gap: 8,
  margin: 16,
  padding: MODAL_CONTENT.padding,
} as const;

const ANY = Number.MIN_SAFE_INTEGER;

function wholeCorner(name: string, rect: CornerRect, least: number): void {
  checkWholeUnits(`${name}.x`, ANY, rect.x);
  checkWholeUnits(`${name}.y`, ANY, rect.y);
  checkWholeUnits(`${name}.width`, least, rect.width);
  checkWholeUnits(`${name}.height`, least, rect.height);
}

function defaultPress(face: CornerRect): CornerRect {
  const margin = Math.ceil(
    hitMargin(HIT_RULE, { height: face.height, width: face.width, x: 0, y: 0 }),
  );
  const grow = (length: number) => {
    const extra = Math.max(0, Math.ceil(HIT_RULE.minTarget) - (length + 2 * margin));
    return { after: margin + Math.ceil(extra / 2), before: margin + Math.floor(extra / 2) };
  };
  const across = grow(face.width);
  const down = grow(face.height);
  return {
    height: face.height + down.before + down.after,
    width: face.width + across.before + across.after,
    // x is measured from the right edge, so the reach past the face's right side subtracts.
    x: face.x - across.after,
    y: face.y - down.before,
  };
}

export interface ModalCardFamily {
  readonly families: ModalWidthFamilies;
  readonly family: string;
  // The least space between the card and the content rect's sides. Default MODAL_FRAME.margin.
  readonly margin?: number;
}

// A card's width in a content rect width units wide, as placeModalFrame sizes it: the family's
// width, clamped to the content width less the margin on each side. Throws RangeError on an
// unknown family, lengths that are not whole units, or no room inside the margin.
export function modalCardWidth(family: ModalCardFamily, width: number): number {
  const { families, margin = MODAL_FRAME.margin } = family;
  if (!Object.hasOwn(families, family.family)) {
    throw new RangeError("A modal card needs its width families and one of their names");
  }
  const preferred = families[family.family]!;
  checkWholeUnits(`families.${family.family}`, 1, preferred);
  checkWholeUnits("margin", 0, margin);
  checkWholeUnits("content.width", 1, width);
  const card = Math.min(preferred, width - 2 * margin);
  if (card < 1) {
    throw new RangeError("The content rect leaves no room for a modal card inside its margin");
  }
  return card;
}

interface Resolved {
  readonly bleed: boolean;
  readonly bottom: number;
  readonly close?: { readonly face: CornerRect; readonly press: CornerRect };
  readonly end?: ModalFrameStart;
  readonly gap: number;
  readonly lead?: number;
  readonly margin: number;
  readonly padding: number;
  readonly project: ActionProjection;
  readonly side: number;
  readonly start?: ModalFrameStart;
  readonly titleClearance: number;
  readonly variant: ModalFrameVariant;
  readonly width: number;
}

function resolve(context: ModalFrameContext): Resolved {
  const {
    content,
    gap = MODAL_FRAME.gap,
    margin = MODAL_FRAME.margin,
    padding = MODAL_FRAME.padding,
    project = IDENTITY_PROJECTION,
    variant = "card",
  } = context;
  if (variant !== "card" && variant !== "fullScreen" && variant !== "page") {
    throw new RangeError("Unknown modal frame variant");
  }
  checkWholeUnits("content.x", ANY, content.x);
  checkWholeUnits("content.y", ANY, content.y);
  checkWholeUnits("content.width", 1, content.width);
  checkWholeUnits("content.height", 1, content.height);
  checkWholeUnits("gap", 0, gap);
  checkWholeUnits("margin", 0, margin);
  checkWholeUnits("padding", 0, padding);
  const { bottom = padding, side = padding } = context.insets ?? {};
  checkWholeUnits("insets.bottom", 0, bottom);
  checkWholeUnits("insets.side", 0, side);
  if (context.backdrop !== undefined) {
    const { backdrop } = context;
    checkWholeUnits("backdrop.x", ANY, backdrop.x);
    checkWholeUnits("backdrop.y", ANY, backdrop.y);
    checkWholeUnits("backdrop.width", 1, backdrop.width);
    checkWholeUnits("backdrop.height", 1, backdrop.height);
  }
  let width = content.width;
  if (variant === "card") {
    const { families, family } = context;
    if (families === undefined || family === undefined) {
      throw new RangeError("A modal card needs its width families and one of their names");
    }
    width = modalCardWidth({ families, family, margin }, content.width);
  } else if (context.families !== undefined || context.family !== undefined) {
    throw new RangeError("A full-screen modal frame or page takes no width family");
  }
  let close: Resolved["close"];
  if (context.close !== undefined) {
    const { face } = context.close;
    wholeCorner("close.face", face, 1);
    const press = context.close.press ?? defaultPress(face);
    wholeCorner("close.press", press, 1);
    if (
      press.x > face.x ||
      press.y > face.y ||
      press.x + press.width < face.x + face.width ||
      press.y + press.height < face.y + face.height
    ) {
      throw new RangeError("The close press target must contain its face");
    }
    close = { face, press };
  }
  const { end, start } = context;
  if (start !== undefined) {
    checkWholeUnits("start.width", 0, start.width);
    checkWholeUnits("start.height", 0, start.height);
  }
  if (end !== undefined) {
    checkWholeUnits("end.width", 0, end.width);
    checkWholeUnits("end.height", 0, end.height);
  }
  const { bleed = false, lead, titleClearance = 0 } = context;
  checkWholeUnits("titleClearance", 0, titleClearance);
  if (lead !== undefined) {
    checkWholeUnits("lead", 1, lead);
  }
  if (bleed && (variant === "card" || lead !== undefined)) {
    throw new RangeError("Only a full-screen frame or page without a lead column bleeds");
  }
  return {
    bleed,
    bottom,
    ...(close === undefined ? {} : { close }),
    ...(end === undefined ? {} : { end }),
    gap,
    ...(lead === undefined ? {} : { lead }),
    margin,
    padding,
    project,
    side,
    ...(start === undefined ? {} : { start }),
    titleClearance,
    variant,
    width,
  };
}

// The end slot's distance in from the card's right edge: the whole close target plus the gap, or
// the padding without a close control.
function closeReserve(resolved: Resolved): number {
  const { close, gap, padding } = resolved;
  return close === undefined ? padding : Math.max(padding, close.press.x + close.press.width + gap);
}

// Each side's clearance of a centred title: the whole close target from the right edge plus the
// gap, or the padding without a close control, with end content that and the end's width and the
// gap, and with start content at least the padding, the start's width and the gap from the left
// edge, and at least the title clearance. The wider clearance is mirrored on the other side.
function titleReserve(resolved: Resolved): number {
  const { end, gap, padding, start, titleClearance } = resolved;
  const right = closeReserve(resolved);
  const reserve = Math.max(titleClearance, end === undefined ? right : right + end.width + gap);
  return start === undefined ? reserve : Math.max(reserve, padding + start.width + gap);
}

// The widths of the frame's parts for context. Throws RangeError on invalid input or a title with
// no room between the clearances.
export function modalFrameRooms(context: ModalFrameContext): ModalFrameRooms {
  return frameRooms(resolve(context));
}

function frameRooms(resolved: Resolved): ModalFrameRooms {
  const { gap, lead, side, width } = resolved;
  const title = width - 2 * titleReserve(resolved);
  const inner = width - 2 * side - (lead === undefined ? 0 : lead + gap);
  if (title < 1 || inner < 1) {
    throw new RangeError("The modal frame leaves no room for its title or body");
  }
  return { body: inner, card: width, footer: inner, title };
}

// The frame's lengths down it for its parts' sizes: the header, the body's insets and height, the
// footer's share below the body and the title box. Throws RangeError on invalid sizes or a header
// and footer taller than the room.
function frameHeights(
  resolved: Resolved,
  rooms: ModalFrameRooms,
  contentHeight: number,
  sizes: ModalFrameSizes,
) {
  const { bleed, bottom, close, end, gap, lead, margin, padding, side, start, variant } = resolved;
  const { bodyOutset = 0, footer, title } = sizes;
  const {
    height: titleHeight = 0,
    inkOffset = 0,
    inset = padding,
    width: titleWidth = rooms.title,
  } = title ?? {};
  checkWholeUnits("body", 0, sizes.body);
  checkWholeUnits("bodyOutset", 0, bodyOutset);
  checkWholeUnits("title.height", 0, titleHeight);
  checkWholeUnits("title.inset", 0, inset);
  checkWholeUnits("title.inkOffset", ANY, inkOffset);
  checkWholeUnits("title.width", 1, titleWidth);
  if (footer !== undefined) {
    checkWholeUnits("footer", 0, footer);
  }
  if ((lead === undefined) !== (sizes.lead === undefined)) {
    throw new RangeError("A lead column needs its content's height, and a height its column");
  }
  const leadHeight = sizes.lead ?? 0;
  checkWholeUnits("lead", 0, leadHeight);
  const headerHeight = Math.max(
    title === undefined ? padding : titleHeight + 2 * inset,
    close === undefined ? 0 : close.press.y + close.press.height + gap + bodyOutset,
    start === undefined ? 0 : start.height + 2 * padding,
    end === undefined ? 0 : end.height + 2 * padding,
  );
  // Without a footer the bottom inset is inside the body, so its content scrolls through it.
  // Beside a lead column the body starts at the column's end and its content the gap after it.
  const bodyInset = bleed
    ? { bottom: 0, left: 0, right: 0, top: 0 }
    : {
        bottom: footer === undefined ? bottom : 0,
        left: lead === undefined ? side : gap,
        right: side,
        top: 0,
      };
  const below = footer === undefined ? 0 : gap + footer + bottom;
  const natural = bodyInset.top + sizes.body + bodyInset.bottom;
  const room =
    (variant === "card" ? contentHeight - 2 * margin : contentHeight) - headerHeight - below;
  if (room < 0) {
    throw new RangeError("The modal frame's header and footer exceed its room");
  }
  // A taller lead column, with the bottom inset under it, lengthens the body beside it.
  const bodyHeight =
    variant === "card"
      ? Math.min(Math.max(natural, lead === undefined ? 0 : leadHeight + bottom - below), room)
      : room;
  return {
    below,
    bodyHeight,
    bodyInset,
    headerHeight,
    inkOffset,
    natural,
    titleHeight,
    titleWidth,
  };
}

// Places the frame for its parts' sizes. A card is its family's width, clamped inside the margin,
// and as tall as its content up to the content rect's height less the margin above and below;
// past that its body scrolls. It is centred both ways in the content rect. A full-screen frame or
// page is the content rect, and its body takes the height the header and footer leave. The header
// is as tall as the title box and its insets (without a title, the padding), at least reaches the
// gap (plus bodyOutset) below the close target and holds start content with the padding above
// and below it; the title box is centred in it, inside the mirrored clearances, then moved by
// inkOffset. Start content sits the padding in from the card's left edge, centred down the
// header. The body runs from the header to the gap above the footer, or to the card's bottom with
// the bottom inset inside it; the footer sits the side inset in from the card's sides and the
// bottom inset up from its bottom.
// The close face and press target are placed from the card's top-right corner (full screen: the
// view's) exactly as given. Throws RangeError on invalid input or a header and footer taller than
// the room.
export function placeModalFrame(
  context: ModalFrameContext,
  sizes: ModalFrameSizes,
): ModalFrameLayout {
  const resolved = resolve(context);
  const rooms = frameRooms(resolved);
  const { bleed, bottom, close, end, gap, lead, padding, project, side, start, variant } = resolved;
  const { content } = context;
  const { footer } = sizes;
  const {
    below,
    bodyHeight,
    bodyInset,
    headerHeight,
    inkOffset,
    natural,
    titleHeight,
    titleWidth,
  } = frameHeights(resolved, rooms, content.height, sizes);
  const height = headerHeight + bodyHeight + below;
  const card: Rect =
    variant === "card"
      ? {
          height,
          width: rooms.card,
          x: content.x + Math.floor((content.width - rooms.card) / 2),
          y: content.y + Math.floor((content.height - height) / 2),
        }
      : { ...content };
  const bodyTop = card.y + headerHeight;
  const corner = (rect: CornerRect): Rect => ({
    height: rect.height,
    width: rect.width,
    x: card.x + card.width - rect.x - rect.width,
    y: card.y + rect.y,
  });
  let placedClose: PlacedModalClose | undefined;
  if (close !== undefined) {
    const face = projectRect(project, corner(close.face));
    const press = projectRect(project, corner(close.press));
    placedClose = {
      face,
      outset: {
        bottom: press.y + press.height - (face.y + face.height),
        left: face.x - press.x,
        right: press.x + press.width - (face.x + face.width),
        top: face.y - press.y,
      },
      press,
    };
  }
  const titleBox = Math.min(titleWidth, rooms.title);
  const bodyX = lead === undefined ? 0 : side + lead;
  return {
    ...(context.backdrop === undefined ? {} : { backdrop: projectRect(project, context.backdrop) }),
    body: projectRect(
      project,
      bleed
        ? card
        : { height: bodyHeight, width: card.width - bodyX, x: card.x + bodyX, y: bodyTop },
    ),
    bodyInset,
    card: projectRect(project, card),
    ...(placedClose === undefined ? {} : { close: placedClose }),
    ...(footer === undefined
      ? {}
      : {
          footer: projectRect(project, {
            height: footer,
            width: rooms.footer,
            x: card.x + side + (lead === undefined ? 0 : lead + gap),
            y: card.y + card.height - bottom - footer,
          }),
        }),
    ...(end === undefined
      ? {}
      : {
          end: projectRect(project, {
            height: end.height,
            width: end.width,
            x: card.x + card.width - closeReserve(resolved) - end.width,
            y: card.y + Math.floor((headerHeight - end.height) / 2),
          }),
        }),
    header: projectRect(project, { height: headerHeight, width: card.width, x: card.x, y: card.y }),
    ...(lead === undefined
      ? {}
      : {
          lead: projectRect(project, {
            height: card.height - headerHeight - bottom,
            width: lead,
            x: card.x + side,
            y: bodyTop,
          }),
        }),
    scrolls: bleed ? sizes.body > card.height : natural > bodyHeight,
    ...(start === undefined
      ? {}
      : {
          start: projectRect(project, {
            height: start.height,
            width: start.width,
            x: card.x + padding,
            y: card.y + Math.floor((headerHeight - start.height) / 2),
          }),
        }),
    title: projectRect(project, {
      height: titleHeight,
      width: titleBox,
      x: card.x + Math.floor((card.width - titleBox) / 2),
      y: card.y + Math.floor((headerHeight - titleHeight) / 2) + inkOffset,
    }),
    variant,
  };
}
