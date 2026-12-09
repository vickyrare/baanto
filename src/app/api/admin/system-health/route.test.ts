import { beforeEach, describe, expect, it, vi } from "vitest";

const verifyIdToken = vi.fn();
const getUserDoc = vi.fn();

vi.mock("@/lib/firebase/admin", () => ({
  adminAuth: () => ({
    verifyIdToken
  }),
  adminDb: () => ({
    collection: (name: string) => {
      if (name === "users") {
        return {
          doc: () => ({
            get: getUserDoc
          })
        };
      }

      throw new Error(`Unexpected collection ${name}`);
    }
  })
}));

function healthRequest(token = "token") {
  return new Request("http://localhost/api/admin/system-health", {
    method: "GET",
    headers: token
      ? {
          Authorization: `Bearer ${token}`
        }
      : {}
  });
}

function setRequiredEnv() {
  vi.stubEnv("NEXT_PUBLIC_FIREBASE_API_KEY", "firebase-api-key");
  vi.stubEnv("NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN", "ecommerce.firebaseapp.com");
  vi.stubEnv("NEXT_PUBLIC_FIREBASE_PROJECT_ID", "ecommerce");
  vi.stubEnv("NEXT_PUBLIC_FIREBASE_APP_ID", "firebase-app-id");
  vi.stubEnv("FIREBASE_ADMIN_PROJECT_ID", "ecommerce");
  vi.stubEnv("FIREBASE_ADMIN_CLIENT_EMAIL", "firebase-admin@example.com");
  vi.stubEnv("FIREBASE_ADMIN_PRIVATE_KEY", "private-key");
  vi.stubEnv("NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET", "ecommerce.appspot.com");
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_123");
  vi.stubEnv("RESEND_API_KEY", "re_123");
  vi.stubEnv("NEXT_PUBLIC_LOCATION_LOOKUP_PROVIDER", "mapbox");
  vi.stubEnv("NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN", "mapbox-token");
  vi.stubEnv("NEXT_PUBLIC_GOOGLE_MAPS_API_KEY", "");
  vi.stubEnv("ENFORCE_FIREBASE_APP_CHECK", "true");
}

describe("/api/admin/system-health", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.unstubAllEnvs();
    verifyIdToken.mockReset();
    getUserDoc.mockReset();

    setRequiredEnv();
    verifyIdToken.mockResolvedValue({ uid: "admin-1" });
    getUserDoc.mockResolvedValue({
      data: () => ({
        isAdmin: true
      })
    });
  });

  it("returns a healthy summary for admins when configuration is present", async () => {
    const { GET } = await import("./route");
    const response = await GET(healthRequest() as never);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.generatedAt).toEqual(expect.any(String));
    expect(payload.summary).toEqual({
      ok: 7,
      warning: 0,
      error: 0
    });
    expect(payload.checks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          label: "Firebase web app",
          status: "ok"
        })
      ])
    );
  });


  it("warns when App Check enforcement is not enabled", async () => {
    vi.stubEnv("ENFORCE_FIREBASE_APP_CHECK", "false");

    const { GET } = await import("./route");
    const response = await GET(healthRequest() as never);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.summary).toEqual({
      ok: 6,
      warning: 1,
      error: 0
    });
    expect(payload.checks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          label: "Firebase App Check",
          status: "warning"
        })
      ])
    );
  });

  it("reports warnings for optional integrations", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN", "");

    const { GET } = await import("./route");
    const response = await GET(healthRequest() as never);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.summary).toEqual({
      ok: 5,
      warning: 2,
      error: 0
    });
    expect(payload.checks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          label: "Resend email",
          status: "warning"
        }),
        expect.objectContaining({
          label: "Mapbox address lookup",
          status: "warning"
        })
      ])
    );
  });

  it("checks the Google Maps key when Google location lookup is selected", async () => {
    vi.stubEnv("NEXT_PUBLIC_LOCATION_LOOKUP_PROVIDER", "google");
    vi.stubEnv("NEXT_PUBLIC_GOOGLE_MAPS_API_KEY", "");

    const { GET } = await import("./route");
    const response = await GET(healthRequest() as never);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.summary).toEqual({
      ok: 6,
      warning: 1,
      error: 0
    });
    expect(payload.checks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          label: "Google Maps address lookup",
          status: "warning"
        })
      ])
    );
  });

  it("reports errors when required public Firebase or storage configuration is missing", async () => {
    vi.stubEnv("NEXT_PUBLIC_FIREBASE_API_KEY", "");
    vi.stubEnv("NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET", "");

    const { GET } = await import("./route");
    const response = await GET(healthRequest() as never);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.summary).toEqual({
      ok: 5,
      warning: 0,
      error: 2
    });
    expect(payload.checks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          label: "Firebase web app",
          status: "error"
        }),
        expect.objectContaining({
          label: "Firebase Storage",
          status: "error"
        })
      ])
    );
  });

  it("blocks non-admin callers", async () => {
    getUserDoc.mockResolvedValueOnce({
      data: () => ({
        isAdmin: false
      })
    });

    const { GET } = await import("./route");
    const response = await GET(healthRequest() as never);
    const payload = await response.json();

    expect(response.status).toBe(403);
    expect(payload.error).toBe("Admin access required.");
  });

  it("rejects missing auth", async () => {
    const { GET } = await import("./route");
    const response = await GET(healthRequest("") as never);
    const payload = await response.json();

    expect(response.status).toBe(401);
    expect(payload.error).toBe("Missing admin token.");
    expect(verifyIdToken).not.toHaveBeenCalled();
  });
});
