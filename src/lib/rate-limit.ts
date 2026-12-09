import { NextResponse } from "next/server";

type RateLimitOptions = {
  key: string;
  limit: number;
  windowMs: number;
};

type RateLimitRecord = {
  count: number;
  resetAt: number;
};

type RateLimitResult = {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
  retryAfter: number;
};

const storeKey = Symbol.for("ecommerce.rateLimitStore");
const globalWithRateLimit = globalThis as typeof globalThis & {
  [storeKey]?: Map<string, RateLimitRecord>;
};
const rateLimitStore =
  globalWithRateLimit[storeKey] ?? new Map<string, RateLimitRecord>();
globalWithRateLimit[storeKey] = rateLimitStore;

export const rateLimitPresets = {
  adminMutation: { limit: 60, windowMs: 60_000 },
  mobileMutation: { limit: 45, windowMs: 60_000 },
  cartMutation: { limit: 120, windowMs: 60_000 },
  checkout: { limit: 20, windowMs: 60_000 },
  emailNotification: { limit: 20, windowMs: 10 * 60_000 },
  listingMutation: { limit: 80, windowMs: 60_000 },
  messageMutation: { limit: 40, windowMs: 60_000 },
  reportMutation: { limit: 10, windowMs: 60 * 60_000 },
  returnMutation: { limit: 20, windowMs: 60 * 60_000 },
  sellerApplication: { limit: 3, windowMs: 60 * 60_000 },
  standardRead: { limit: 180, windowMs: 60_000 },
  standardMutation: { limit: 60, windowMs: 60_000 },
} as const;

function hashValue(value: string) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }

  return (hash >>> 0).toString(36);
}

function clientIp(request: Request) {
  const forwardedFor = request.headers
    .get("x-forwarded-for")
    ?.split(",")[0]
    ?.trim();
  return (
    forwardedFor ||
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-real-ip") ||
    "unknown-ip"
  );
}

export function rateLimitIdentity(request: Request, userId?: string) {
  if (userId) {
    return `user:${userId}`;
  }

  const authorization = request.headers.get("authorization") ?? "";
  if (authorization) {
    return `auth:${hashValue(authorization)}`;
  }

  return `ip:${hashValue(clientIp(request))}`;
}

export function mobileUserRateLimitIdentity(userId: string) {
  return `mobile-user:${userId}`;
}

export function mobileRateLimitIdentity(request: Request, userId: string) {
  const deviceId = request.headers.get("x-ecommerce-device-id")?.trim() ?? "";
  if (deviceId) {
    return `user-device:${userId}:${hashValue(deviceId)}`;
  }

  const appCheckToken =
    request.headers.get("x-firebase-appcheck")?.trim() ?? "";
  if (appCheckToken) {
    return `user-appcheck:${userId}:${hashValue(appCheckToken)}`;
  }

  return `${rateLimitIdentity(request, userId)}:ip:${hashValue(clientIp(request))}`;
}

function pruneExpired(now: number) {
  if (rateLimitStore.size < 1000) {
    return;
  }

  for (const [key, record] of rateLimitStore.entries()) {
    if (record.resetAt <= now) {
      rateLimitStore.delete(key);
    }
  }
}

export function checkRateLimit({
  key,
  limit,
  windowMs,
}: RateLimitOptions): RateLimitResult {
  const now = Date.now();
  pruneExpired(now);

  const current = rateLimitStore.get(key);
  if (!current || current.resetAt <= now) {
    const resetAt = now + windowMs;
    rateLimitStore.set(key, { count: 1, resetAt });
    return {
      allowed: true,
      limit,
      remaining: Math.max(0, limit - 1),
      resetAt,
      retryAfter: 0,
    };
  }

  if (current.count >= limit) {
    const retryAfter = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
    return {
      allowed: false,
      limit,
      remaining: 0,
      resetAt: current.resetAt,
      retryAfter,
    };
  }

  current.count += 1;
  return {
    allowed: true,
    limit,
    remaining: Math.max(0, limit - current.count),
    resetAt: current.resetAt,
    retryAfter: 0,
  };
}

export function rateLimitResponse(result: RateLimitResult) {
  return NextResponse.json(
    {
      ok: false,
      error: "Too many requests. Please wait a moment and try again.",
    },
    {
      status: 429,
      headers: {
        "Retry-After": String(result.retryAfter),
        "X-RateLimit-Limit": String(result.limit),
        "X-RateLimit-Remaining": String(result.remaining),
        "X-RateLimit-Reset": String(Math.ceil(result.resetAt / 1000)),
      },
    },
  );
}

export function enforceRateLimit(
  request: Request,
  scope: string,
  preset: keyof typeof rateLimitPresets = "standardMutation",
  userId?: string,
) {
  const options = rateLimitPresets[preset];
  const result = checkRateLimit({
    key: `${scope}:${rateLimitIdentity(request, userId)}`,
    ...options,
  });

  return result.allowed ? null : rateLimitResponse(result);
}

export function enforceMobileRateLimit(
  request: Request,
  scope: string,
  userId: string,
  preset: keyof typeof rateLimitPresets = "mobileMutation",
) {
  const options = rateLimitPresets[preset];
  const userResult = checkRateLimit({
    key: `${scope}:${mobileUserRateLimitIdentity(userId)}`,
    ...options,
  });
  if (!userResult.allowed) {
    return rateLimitResponse(userResult);
  }

  const deviceResult = checkRateLimit({
    key: `${scope}:${mobileRateLimitIdentity(request, userId)}`,
    ...options,
  });

  return deviceResult.allowed ? null : rateLimitResponse(deviceResult);
}
