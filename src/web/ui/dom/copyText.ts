// Copies text for the player, with a manual fallback where the clipboard is missing (plain http)
// or refuses the write.
export interface CopyTextContext {
  // Its window's navigator holds the clipboard.
  readonly document: Pick<Document, "defaultView">;
  // A read-only field that shows the text for a manual copy when the clipboard fails: emptied and
  // hidden while the copy runs, then filled and shown if it is still in its document, so a view
  // removed meanwhile stays empty. Selecting it is the caller's choice.
  readonly manual?: HTMLTextAreaElement;
}

export type CopyTextResult = "copied" | "manual";

/** Write text to the clipboard. Resolves "manual" when the player must copy it by hand. */
export async function copyText(context: CopyTextContext, text: string): Promise<CopyTextResult> {
  const { manual } = context;
  if (manual !== undefined) {
    manual.value = "";
    manual.hidden = true;
  }
  try {
    const clipboard: Clipboard | undefined = context.document.defaultView?.navigator.clipboard;
    if (clipboard !== undefined) {
      await clipboard.writeText(text);
      return "copied";
    }
  } catch {
    // The browser can refuse clipboard access even when the API is present.
  }
  if (manual?.isConnected === true) {
    manual.value = text;
    manual.hidden = false;
  }
  return "manual";
}
