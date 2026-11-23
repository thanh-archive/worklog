// The one admin: the only person who can sync the shared Explore questions.
// The app uses this only to hide the admin section from everyone else; the
// sync-questions function checks it again on the server.
export const ADMIN_EMAIL = "thanhhoang.works@gmail.com";

export function isAdmin(email: string | null | undefined): boolean {
  return !!email && email.toLowerCase() === ADMIN_EMAIL;
}
