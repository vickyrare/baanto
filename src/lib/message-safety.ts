import { appConfig } from "@/lib/app-config";

export type MessageSafetySignal = {
  type: "phone" | "email" | "url" | "off_platform_payment" | "off_platform_contact";
  label: string;
  match: string;
};

export type MessageSafetyResult = {
  blocked: boolean;
  signals: MessageSafetySignal[];
  userMessage: string;
};

const contactPatterns: Array<Omit<MessageSafetySignal, "match"> & { pattern: RegExp }> = [
  {
    type: "email",
    label: "Email address",
    pattern: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i
  },
  {
    type: "url",
    label: "Website address",
    pattern: /\b(?:https?:\/\/|www\.)\S+\b/i
  },
  {
    type: "url",
    label: "Website address",
    pattern: /\b[A-Z0-9-]+(?:\.[A-Z0-9-]+)+(?:\/\S*)?\b/i
  },
  {
    type: "phone",
    label: "Phone number",
    pattern: /(?:\+?\d[\s().-]*){8,}\d/
  }
];

const offPlatformPatterns: Array<Omit<MessageSafetySignal, "match"> & { pattern: RegExp }> = [
  {
    type: "off_platform_payment",
    label: "Off-platform payment",
    pattern: /\b(?:pay|payment|paid|send|transfer)\s+(?:me\s+)?(?:cash|paypal|pay pal|venmo|zelle|cashapp|bank|bank transfer|wire)\b/i
  },
  {
    type: "off_platform_payment",
    label: "Off-platform payment",
    pattern: /\b(?:cash|paypal|pay pal|venmo|zelle|cashapp|bank transfer|wire transfer)\s+(?:price|deal|payment|only|instead)\b/i
  },
  {
    type: "off_platform_contact",
    label: "Off-platform contact",
    pattern: /\b(?:text|call|sms|whatsapp|telegram|signal|email|message)\s+(?:me|you|outside|direct|directly)\b/i
  },
  {
    type: "off_platform_contact",
    label: "Off-platform contact",
    pattern: /\b(?:outside|off)\s+(?:ecommerce|the platform|platform|site)\b/i
  }
];

function normalizeMatch(value: string) {
  return value.replace(/\s+/g, " ").trim().slice(0, 120);
}

function collectSignals(message: string, patterns: Array<Omit<MessageSafetySignal, "match"> & { pattern: RegExp }>) {
  return patterns.flatMap((item) => {
    const match = message.match(item.pattern)?.[0];
    return match
      ? [
          {
            type: item.type,
            label: item.label,
            match: normalizeMatch(match)
          }
        ]
      : [];
  });
}

export function scanMessageForMarketplaceSafety(message: string): MessageSafetyResult {
  const trimmed = message.trim();
  if (!trimmed) {
    return {
      blocked: false,
      signals: [],
      userMessage: ""
    };
  }

  const signals = [
    ...collectSignals(trimmed, contactPatterns),
    ...collectSignals(trimmed, offPlatformPatterns)
  ];
  const uniqueSignals = signals.filter(
    (signal, index) =>
      signals.findIndex((candidate) => candidate.type === signal.type && candidate.match === signal.match) === index
  );

  return {
    blocked: uniqueSignals.length > 0,
    signals: uniqueSignals,
    userMessage:
      uniqueSignals.length > 0
        ? `For buyer and seller protection, keep payment and contact on ${appConfig.name}. Remove phone numbers, email addresses, website links, or off-platform payment details before sending.`
        : ""
  };
}
