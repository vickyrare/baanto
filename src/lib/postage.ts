export function parsePostageInput(value: string) {
  const postage = Number(value);

  if (!Number.isFinite(postage) || postage < 0) {
    return null;
  }

  return Math.round(postage * 100) / 100;
}
