import { beforeEach, describe, expect, it, vi } from "vitest";

const verifyIdToken = vi.fn();
const getUserDoc = vi.fn();
const getAdminsQuery = vi.fn();
const batchUpdate = vi.fn();
const batchSet = vi.fn();
const batchCommit = vi.fn();

const userRef = { id: "target-user" };
const noteRef = { id: "support-note-1" };
const auditRef = { id: "audit-log-1" };

vi.mock("@/lib/firebase/admin", () => ({
  adminAuth: () => ({
    verifyIdToken
  }),
  adminDb: () => ({
    batch: () => ({
      update: batchUpdate,
      set: batchSet,
      commit: batchCommit
    }),
    collection: (name: string) => {
      if (name === "users") {
        const queryBuilder = {
          where: () => queryBuilder,
          limit: () => queryBuilder,
          get: getAdminsQuery
        };

        return {
          doc: (id: string) => ({
            ...userRef,
            id,
            get: () => getUserDoc(id)
          }),
          where: () => queryBuilder
        };
      }

      if (name === "adminSupportNotes") {
        return {
          doc: () => noteRef
        };
      }

      if (name === "adminAuditLogs") {
        return {
          doc: () => auditRef
        };
      }

      throw new Error(`Unexpected collection ${name}`);
    }
  })
}));

vi.mock("firebase-admin/firestore", () => ({
  FieldValue: {
    serverTimestamp: () => ({ __serverTimestamp: true })
  }
}));

function roleRequest(body: Record<string, unknown>, token = "token") {
  return new Request("http://localhost/api/admin/roles", {
    method: "POST",
    headers: token
      ? {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json"
        }
      : {
          "Content-Type": "application/json"
        },
    body: JSON.stringify(body)
  });
}

function userSnapshot(data: Record<string, unknown> | null) {
  return {
    exists: Boolean(data),
    data: () => data ?? undefined
  };
}

describe("/api/admin/roles", () => {
  beforeEach(() => {
    vi.resetModules();
    verifyIdToken.mockReset();
    getUserDoc.mockReset();
    getAdminsQuery.mockReset();
    batchUpdate.mockReset();
    batchSet.mockReset();
    batchCommit.mockReset();

    verifyIdToken.mockResolvedValue({ uid: "admin-1" });
    getUserDoc.mockImplementation((id: string) => {
      if (id === "admin-1") {
        return Promise.resolve(
          userSnapshot({
            displayName: "Admin User",
            email: "admin@example.com",
            isAdmin: true
          })
        );
      }

      return Promise.resolve(
        userSnapshot({
          displayName: "Target User",
          email: "target@example.com",
          isAdmin: false
        })
      );
    });
    getAdminsQuery.mockResolvedValue({ size: 2 });
    batchCommit.mockResolvedValue(undefined);
  });

  it("grants admin access and writes support/audit records", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      roleRequest({ userId: "target-user", isAdmin: true, note: "Trusted support helper" }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true });
    expect(batchUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ id: "target-user" }),
      expect.objectContaining({
        isAdmin: true,
        adminRoleUpdatedBy: "admin-1",
        adminRoleUpdatedByLabel: "Admin User"
      })
    );
    expect(batchSet).toHaveBeenCalledWith(
      noteRef,
      expect.objectContaining({
        targetUserId: "target-user",
        targetUserLabel: "Target User",
        category: "admin_role",
        note: "Trusted support helper",
        previousIsAdmin: false,
        nextIsAdmin: true
      })
    );
    expect(batchSet).toHaveBeenCalledWith(
      auditRef,
      expect.objectContaining({
        action: "admin_role_granted",
        targetCollection: "users",
        targetId: "target-user",
        targetTitle: "Target User"
      })
    );
    expect(batchCommit).toHaveBeenCalled();
  });

  it("blocks non-admin callers", async () => {
    getUserDoc.mockResolvedValueOnce(
      userSnapshot({
        displayName: "Regular User",
        isAdmin: false
      })
    );

    const { POST } = await import("./route");
    const response = await POST(roleRequest({ userId: "target-user", isAdmin: true }) as never);
    const payload = await response.json();

    expect(response.status).toBe(403);
    expect(payload.error).toBe("Admin access required.");
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it("blocks admins from removing their own admin access", async () => {
    const { POST } = await import("./route");
    const response = await POST(roleRequest({ userId: "admin-1", isAdmin: false }) as never);
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("Admins cannot remove their own admin access.");
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it("removes admin access and writes default support/audit notes", async () => {
    getUserDoc.mockImplementation((id: string) => {
      if (id === "admin-1") {
        return Promise.resolve(userSnapshot({ displayName: "Admin User", email: "admin@example.com", isAdmin: true }));
      }

      return Promise.resolve(userSnapshot({ displayName: "Target Admin", email: "target@example.com", isAdmin: true }));
    });

    const { POST } = await import("./route");
    const response = await POST(roleRequest({ userId: "target-admin", isAdmin: false, note: "   " }) as never);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true });
    expect(batchUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ id: "target-admin" }),
      expect.objectContaining({
        isAdmin: false,
        adminRoleUpdatedBy: "admin-1"
      })
    );
    expect(batchSet).toHaveBeenCalledWith(
      noteRef,
      expect.objectContaining({
        targetUserId: "target-admin",
        targetUserLabel: "Target Admin",
        note: "Admin access removed.",
        previousIsAdmin: true,
        nextIsAdmin: false
      })
    );
    expect(batchSet).toHaveBeenCalledWith(
      auditRef,
      expect.objectContaining({
        action: "admin_role_removed",
        targetId: "target-admin",
        note: "Admin access removed.",
        previousIsAdmin: true,
        nextIsAdmin: false
      })
    );
    expect(batchCommit).toHaveBeenCalled();
  });

  it("rejects no-op role changes", async () => {
    const { POST } = await import("./route");
    const response = await POST(roleRequest({ userId: "target-user", isAdmin: false }) as never);
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("User already has that role.");
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it("returns not found when the target user does not exist", async () => {
    getUserDoc.mockImplementation((id: string) => {
      if (id === "admin-1") {
        return Promise.resolve(userSnapshot({ displayName: "Admin User", isAdmin: true }));
      }

      return Promise.resolve(userSnapshot(null));
    });

    const { POST } = await import("./route");
    const response = await POST(roleRequest({ userId: "missing-user", isAdmin: true }) as never);
    const payload = await response.json();

    expect(response.status).toBe(404);
    expect(payload.error).toBe("User could not be found.");
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it("rejects malformed role management requests", async () => {
    const { POST } = await import("./route");
    const response = await POST(roleRequest({ userId: "   ", isAdmin: true }) as never);
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("Invalid role management request.");
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it("rejects non-string role management fields as invalid requests", async () => {
    const { POST } = await import("./route");
    const response = await POST(roleRequest({ userId: 123, isAdmin: true, note: ["Grant admin"] }) as never);
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("Invalid role management request.");
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it("blocks removing the last admin", async () => {
    getUserDoc.mockImplementation((id: string) => {
      if (id === "admin-1") {
        return Promise.resolve(userSnapshot({ displayName: "Admin User", isAdmin: true }));
      }

      return Promise.resolve(userSnapshot({ displayName: "Target Admin", isAdmin: true }));
    });
    getAdminsQuery.mockResolvedValueOnce({ size: 1 });

    const { POST } = await import("./route");
    const response = await POST(roleRequest({ userId: "target-admin", isAdmin: false }) as never);
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("Cannot remove the last admin.");
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it("rejects missing auth", async () => {
    const { POST } = await import("./route");
    const response = await POST(roleRequest({ userId: "target-user", isAdmin: true }, "") as never);
    const payload = await response.json();

    expect(response.status).toBe(401);
    expect(payload.error).toBe("Missing admin token.");
    expect(verifyIdToken).not.toHaveBeenCalled();
  });
});
