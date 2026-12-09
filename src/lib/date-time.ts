export function formatCompactTime(date: Date) {
  return new Intl.DateTimeFormat("en-AU", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true
  })
    .format(date)
    .replace(/\s/g, "")
    .toLowerCase();
}

export function formatDateWithCompactTime(date: Date) {
  const dateLabel = new Intl.DateTimeFormat("en-AU", {
    day: "numeric",
    month: "short",
    year: "numeric"
  }).format(date);

  return `${dateLabel}, ${formatCompactTime(date)}`;
}

export function dateFromFirestoreTimestamp(value: unknown) {
  if (
    typeof value === "object" &&
    value !== null &&
    "seconds" in value &&
    typeof (value as { seconds?: unknown }).seconds === "number"
  ) {
    return new Date((value as { seconds: number }).seconds * 1000);
  }

  return null;
}
