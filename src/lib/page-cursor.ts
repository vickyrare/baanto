export type PageCursor = {
  id: string;
  scope: string;
};

export function decodePageCursor(value: string | null) {
  if (!value) return null;
  try {
    const decoded = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as Partial<PageCursor>;
    return typeof decoded.id === "string" && decoded.id.trim() && typeof decoded.scope === "string"
      ? { id: decoded.id, scope: decoded.scope }
      : null;
  } catch {
    return null;
  }
}

export function encodePageCursor(value: PageCursor | null) {
  if (!value) return null;
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

export function pageSize(value: string | null, fallback = 25, maximum = 100) {
  if (!value?.trim()) return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed)) return fallback;
  return Math.min(Math.max(parsed, 1), maximum);
}
