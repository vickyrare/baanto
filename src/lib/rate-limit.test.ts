import { describe, expect, it, vi } from "vitest";
import {
  checkRateLimit,
  enforceMobileRateLimit,
  enforceRateLimit,
  mobileRateLimitIdentity,
  mobileUserRateLimitIdentity,
  rateLimitIdentity,
} from "@/lib/rate-limit";

describe("rate limit helpers", () => {
  it("uses user identity ahead of request metadata", () => {
    const request = new Request("http://localhost/api/cart", {
      headers: {
        Authorization: "Bearer token",
        "x-forwarded-for": "203.0.113.7",
      },
    });

    expect(rateLimitIdentity(request, "user-1")).toBe("user:user-1");
  });

  it("uses user and mobile device identity for mobile limits", () => {
    const request = new Request("http://localhost/api/cart", {
      headers: {
        Authorization: "Bearer token",
        "x-ecommerce-device-id": "device-1",
        "x-forwarded-for": "203.0.113.8",
      },
    });

    expect(mobileUserRateLimitIdentity("user-1")).toBe("mobile-user:user-1");
    expect(mobileRateLimitIdentity(request, "user-1")).toMatch(
      /^user-device:user-1:/,
    );
    expect(
      enforceMobileRateLimit(
        request,
        "test:mobile",
        "user-1",
        "mobileMutation",
      ),
    ).toBeNull();
  });


  it("blocks mobile requests by user even when device ids rotate", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-07-11T00:00:00Z"));

    for (let index = 0; index < 45; index += 1) {
      const request = new Request("http://localhost/api/cart", {
        headers: {
          "x-ecommerce-device-id": `device-${index}`,
          "x-forwarded-for": `203.0.113.${index + 10}`,
        },
      });
      expect(
        enforceMobileRateLimit(
          request,
          "test:rotating-device",
          "user-rotating",
          "mobileMutation",
        ),
      ).toBeNull();
    }

    const blocked = enforceMobileRateLimit(
      new Request("http://localhost/api/cart", {
        headers: {
          "x-ecommerce-device-id": "device-46",
          "x-forwarded-for": "203.0.113.250",
        },
      }),
      "test:rotating-device",
      "user-rotating",
      "mobileMutation",
    );

    expect(blocked?.status).toBe(429);

    vi.useRealTimers();
  });

  it("blocks after the configured limit inside the active window", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-07-11T00:00:00Z"));

    const first = checkRateLimit({
      key: "test:limit",
      limit: 2,
      windowMs: 60_000,
    });
    const second = checkRateLimit({
      key: "test:limit",
      limit: 2,
      windowMs: 60_000,
    });
    const third = checkRateLimit({
      key: "test:limit",
      limit: 2,
      windowMs: 60_000,
    });

    expect(first.allowed).toBe(true);
    expect(first.remaining).toBe(1);
    expect(second.allowed).toBe(true);
    expect(second.remaining).toBe(0);
    expect(third.allowed).toBe(false);
    expect(third.retryAfter).toBe(60);

    vi.useRealTimers();
  });

  it("returns a 429 response when a scoped endpoint is over limit", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-07-11T00:00:00Z"));

    const request = new Request("http://localhost/api/seller-applications", {
      headers: {
        "x-forwarded-for": "198.51.100.4",
      },
    });

    expect(
      enforceRateLimit(request, "test:seller-app", "sellerApplication"),
    ).toBeNull();
    expect(
      enforceRateLimit(request, "test:seller-app", "sellerApplication"),
    ).toBeNull();
    expect(
      enforceRateLimit(request, "test:seller-app", "sellerApplication"),
    ).toBeNull();

    const response = enforceRateLimit(
      request,
      "test:seller-app",
      "sellerApplication",
    );
    expect(response?.status).toBe(429);
    expect(response?.headers.get("Retry-After")).toBe("3600");

    vi.useRealTimers();
  });
});
