export function won(value: number): string {
  return `₩${Number(value).toLocaleString("en-US")}`;
}

export function messageOf(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "Server xatosi";
}
