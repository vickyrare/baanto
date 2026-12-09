type SupportAction = {
  title: string;
  description: string;
};

type SupportField = {
  id: string;
  label: string;
  type: "checkbox" | "select" | "textarea";
  options?: string[];
  placeholder?: string;
  defaultValue: boolean | string;
};

export type SellerOrderSupportConfig = {
  preferenceKey: string;
  eyebrow: string;
  title: string;
  description: string;
  actions: SupportAction[];
  fields: SupportField[];
};

const supportConfigs = {
  cancellations: {
    preferenceKey: "cancellations", eyebrow: "Seller tools", title: "Cancellations",
    description: "Set how cancellation requests are reviewed before an order is packed or shipped.",
    actions: [{ title: "Open cancellation queue", description: "Review buyer requests, approve eligible cancellations, or add a seller note." }, { title: "Restock cancelled items", description: "Return stock to active inventory after a cancellation is approved." }],
    fields: [
      { id: "allowBuyerCancellationRequests", label: "Allow buyer cancellation requests before dispatch", type: "checkbox", defaultValue: true },
      { id: "autoRestockCancelledItems", label: "Auto-restock cancelled items", type: "checkbox", defaultValue: true },
      { id: "defaultCancellationHandling", label: "Default cancellation handling", type: "select", options: ["Review manually", "Approve before payment", "Approve before dispatch"], defaultValue: "Review manually" }
    ]
  },
  returns: {
    preferenceKey: "returns", eyebrow: "Seller tools", title: "Returns",
    description: "Manage incoming return requests and the instructions buyers see after approval.",
    actions: [{ title: "Open return queue", description: "Track requested, approved, received, and closed return cases." }, { title: "Return instructions", description: "Keep a reusable message for packing notes and return address guidance." }],
    fields: [
      { id: "acceptReturnRequests", label: "Accept return requests", type: "checkbox", defaultValue: true },
      { id: "returnWindow", label: "Return window", type: "select", options: ["7 days after delivery", "14 days after delivery", "30 days after delivery"], defaultValue: "14 days after delivery" },
      { id: "returnInstructions", label: "Return instructions", type: "textarea", placeholder: "Package the item securely and include the order number.", defaultValue: "" }
    ]
  },
  "requests-disputes": {
    preferenceKey: "requests-disputes", eyebrow: "Seller tools", title: "Requests and disputes",
    description: "Centralise buyer issues that need seller action or marketplace review.",
    actions: [{ title: "Open request queue", description: "Review item-not-received, damaged item, and order issue requests." }, { title: "Escalation notes", description: "Prepare internal notes before a case is escalated to support." }],
    fields: [
      { id: "defaultResponseTarget", label: "Default response target", type: "select", options: ["Within 1 business day", "Within 2 business days", "Within 3 business days"], defaultValue: "Within 2 business days" },
      { id: "showSellerSupportNotes", label: "Show seller support notes on disputes", type: "checkbox", defaultValue: true },
      { id: "savedDisputeResponse", label: "Saved dispute response", type: "textarea", placeholder: "Thanks for reaching out. I am checking the order details now.", defaultValue: "" }
    ]
  },
  "postage-preferences": {
    preferenceKey: "postage-preferences", eyebrow: "Seller tools", title: "Postage preferences",
    description: "Configure default delivery settings used when creating future listings.",
    actions: [{ title: "Listing postage defaults", description: "Use these defaults as a starting point when creating a listing." }, { title: "Dispatch handling", description: "Keep your dispatch promise consistent across active inventory." }],
    fields: [
      { id: "defaultDispatchTime", label: "Default dispatch time", type: "select", options: ["Dispatches within 1 business day", "Dispatches within 2 business days", "Dispatches within 3 business days"], defaultValue: "Dispatches within 2 business days" },
      { id: "defaultPostageType", label: "Default postage type", type: "select", options: ["Seller-specified postage", "Free postage", "Local pickup"], defaultValue: "Seller-specified postage" },
      { id: "offerLocalPickup", label: "Offer local pickup", type: "checkbox", defaultValue: false }
    ]
  },
  "feedback-automation": {
    preferenceKey: "feedback-automation", eyebrow: "Seller tools", title: "Automate Feedback",
    description: "Prepare feedback prompts for completed orders without showing them on active fulfilment work.",
    actions: [{ title: "Completed order prompt", description: "Ask buyers for feedback after an order is marked completed." }, { title: "Seller feedback reminder", description: "Remind yourself to leave feedback for buyers after delivery." }],
    fields: [
      { id: "promptBuyersAfterCompletion", label: "Prompt buyers after completion", type: "checkbox", defaultValue: true },
      { id: "remindSellerFeedback", label: "Remind me to leave seller feedback", type: "checkbox", defaultValue: true },
      { id: "buyerFeedbackMessage", label: "Buyer feedback message", type: "textarea", placeholder: "Thanks for your order. Feedback is appreciated.", defaultValue: "" }
    ]
  },
  "return-preferences": {
    preferenceKey: "return-preferences", eyebrow: "Seller tools", title: "Return preferences",
    description: "Set default return rules buyers can reference before opening a return request.",
    actions: [{ title: "Return eligibility", description: "Clarify which orders can be returned and who pays postage." }, { title: "Refund handling", description: "Document how refunds are processed after returned items are received." }],
    fields: [
      { id: "returnPostageResponsibility", label: "Buyer-paid return postage", type: "select", options: ["Buyer pays return postage", "Seller pays return postage", "Decide per return"], defaultValue: "Decide per return" },
      { id: "requireReturnTracking", label: "Require tracking for returns", type: "checkbox", defaultValue: true },
      { id: "defaultReturnPolicyNote", label: "Default return policy note", type: "textarea", placeholder: "Returns are reviewed once the item is received in original condition.", defaultValue: "" }
    ]
  }
} satisfies Record<string, SellerOrderSupportConfig>;

export type SellerOrderSupportKey = keyof typeof supportConfigs;

export function sellerOrderSupportConfig(key: SellerOrderSupportKey) {
  return supportConfigs[key];
}
