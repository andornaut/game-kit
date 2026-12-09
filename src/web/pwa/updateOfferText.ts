// The in-session update offer's words, the same in every game: the card's title, its title after
// a failed Update now, and its Cancel, Update now and close control names. Pure, so a game script
// can show them or replace any of them.

export interface UpdateOfferText {
  // Update now: the primary action, which saves and switches to the staged build.
  readonly accept: string;
  // Cancel: the secondary action, which keeps playing this build.
  readonly cancel: string;
  // The close control's accessible name.
  readonly close: string;
  // The title after Update now failed and the offer stays for a retry.
  readonly failure: string;
  readonly title: string;
}

export const UPDATE_OFFER_TEXT: UpdateOfferText = {
  accept: "Update now",
  cancel: "Cancel",
  close: "Close",
  failure: "The update could not finish. Try again.",
  title: "Update available",
};
