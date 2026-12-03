// A refresh resumes a student's seat only if the game code is in the address bar (?c=).
// A QR scan puts it there; a student who typed the code would otherwise land back on the
// code screen after a refresh. So the code stays in the URL while a game is open, and is
// removed when the student leaves a game, so a refresh then doesn't reopen the old one.

/** The game code in a join link: ?c= (the QR's short form) or ?code=. */
export function codeFromSearch(search: string): string | null {
  const params = new URLSearchParams(search);
  return params.get("c") ?? params.get("code");
}

/** The address to show for this step, or null when it is already right. */
export function addressForStep(href: string, code: string | null, leftGame: boolean): string | null {
  const url = new URL(href);
  if (code) {
    url.searchParams.delete("code");
    url.searchParams.set("c", code);
  } else if (leftGame) {
    url.searchParams.delete("c");
    url.searchParams.delete("code");
  }
  return url.href === href ? null : url.href;
}

/**
 * The address students type, as the projector shows it: like kahoot.it, just the place to go
 * ("www.thinkinbits.site/play"), with the game code shown separately. The QR code still
 * carries the code in its link, so scanning skips the code screen.
 */
export function joinAddress(origin: string, basePath: string): string {
  return `${new URL(origin).host}${basePath}`.replace(/\/+$/, "");
}
