export const reportReasons = [
  "Counterfeit or fake item",
  "Misleading description",
  "Suspicious seller behavior",
  "Wrong category",
  "Offensive content",
  "Other"
] as const;

export type ReportReason = (typeof reportReasons)[number];

export type ListingReport = {
  id: string;
  listingId: string;
  listingSlug: string;
  listingTitle: string;
  sellerId: string;
  reporterId: string;
  reason: ReportReason | string;
  note: string;
  status: "open" | "reviewed";
  createdAtLabel: string;
  createdAtValue: number;
  reviewedAtLabel: string;
  reviewedAtValue: number;
  resolutionNote: string;
  moderationAction: "reviewed" | "hidden" | "";
  reviewedBy: string;
  reviewedByLabel: string;
};
