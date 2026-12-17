/**
 * Local browser login. `enableDevAuth` runs only after a dev build installs the
 * Telegram mock on localhost. Production builds never call it.
 */
let devAuthEnabled = false;

export function enableDevAuth(): void {
  devAuthEnabled = true;
}

export function devAuth(): boolean {
  return devAuthEnabled;
}

const DEV_USER_KEY = "doda-dev-user";

export function readDevUser(): number | null {
  const raw = sessionStorage.getItem(DEV_USER_KEY);
  if (!raw || !/^[1-9][0-9]{0,15}$/.test(raw)) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) ? id : null;
}

export function writeDevUser(id: number): void {
  sessionStorage.setItem(DEV_USER_KEY, String(id));
}

export function clearDevUser(): void {
  sessionStorage.removeItem(DEV_USER_KEY);
}
