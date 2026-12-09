import { beforeEach, describe, expect, it, vi } from "vitest";

const verifyIdToken = vi.fn();
const getUserDoc = vi.fn();
const batchUpdate = vi.fn();
const batchSet = vi.fn();
const batchCommit = vi.fn();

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
        return {
          doc: (id: string) => ({
            id,
            get: () => getUserDoc(id)
          })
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
    delete: () => ({ __delete: true }),
    serverTimestamp: () => ({ __serverTimestamp: true })
  }
}));

function userRequest(body: Record<string, unknown>, token = "token") {
  return new Request("http://localhost/api/admin/users", {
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

function docSnapshot(data: Record<string, unknown> | null) {
  return {
    exists: Boolean(data),
    data: () => data ?? undefined
  };
}

describe("/api/admin/users", () => {
  beforeEach(() => {
    vi.resetModules();
    verifyIdToken.mockReset();
    getUserDoc.mockReset();
    batchUpdate.mockReset();
    batchSet.mockReset();
    batchCommit.mockReset();

    verifyIdToken.mockResolvedValue({ uid: "admin-1" });
    getUserDoc.mockImplementation((id: string) => {
      if (id === "admin-1") {
        return Promise.resolve(
          docSnapshot({
            displayName: "Admin User",
            email: "admin@example.com",
            isAdmin: true
          })
        );
      }

      return Promise.resolve(
        docSnapshot({
          displayName: "Target User",
          email: "target@example.com",
          accountStatus: "active"
        })
      );
    });
    batchCommit.mockResolvedValue(undefined);
  });

  it("restricts a user account and writes support/audit records", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      userRequest({
        action: "set_status",
        userId: "target-user",
        status: "restricted",
        note: "Multiple unresolved reports."
      }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true });
    expect(batchUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ id: "target-user" }),
      expect.objectContaining({
        accountStatus: "restricted",
        restrictionReason: "Multiple unresolved reports.",
        restrictedBy: "admin-1",
        restrictedByLabel: "Admin User"
      })
    );
    expect(batchSet).toHaveBeenCalledWith(
      noteRef,
      expect.objectContaining({
        targetUserId: "target-user",
        targetUserLabel: "Target User",
        adminId: "admin-1",
        adminLabel: "Admin User",
        category: "user_status",
        note: "Multiple unresolved reports.",
        previousStatus: "active",
        nextStatus: "restricted"
      })
    );
    expect(batchSet).toHaveBeenCalledWith(
      auditRef,
      expect.objectContaining({
        action: "user_status_updated",
        targetCollection: "users",
        targetId: "target-user",
        targetTitle: "Target User",
        previousStatus: "active",
        nextStatus: "restricted"
      })
    );
    expect(batchCommit).toHaveBeenCalled();
  });

  it("reactivates a user and clears restriction fields", async () => {
    getUserDoc.mockImplementation((id: string) => {
      if (id === "admin-1") {
        return Promise.resolve(docSnapshot({ displayName: "Admin User", isAdmin: true }));
      }

      return Promise.resolve(
        docSnapshot({
          displayName: "Target User",
          accountStatus: "suspended"
        })
      );
    });

    const { POST } = await import("./route");
    const response = await POST(userRequest({ action: "set_status", userId: "target-user", status: "active" }) as never);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true });
    expect(batchUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ id: "target-user" }),
      expect.objectContaining({
        accountStatus: "active",
        restrictionReason: "",
        restrictedAt: { __delete: true },
        restrictedBy: { __delete: true },
        restrictedByLabel: { __delete: true }
      })
    );
    expect(batchSet).toHaveBeenCalledWith(
      noteRef,
      expect.objectContaining({
        note: "Account status changed to active.",
        previousStatus: "suspended",
        nextStatus: "active"
      })
    );
  });

  it("adds a user support note without changing account status", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      userRequest({ action: "add_note", userId: "target-user", note: "Reviewed seller communication history." }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true });
    expect(batchUpdate).not.toHaveBeenCalled();
    expect(batchSet).toHaveBeenCalledWith(
      noteRef,
      expect.objectContaining({
        targetUserId: "target-user",
        targetUserLabel: "Target User",
        category: "support_note",
        note: "Reviewed seller communication history."
      })
    );
    expect(batchSet).toHaveBeenCalledWith(
      auditRef,
      expect.objectContaining({
        action: "user_support_note_added",
        targetCollection: "users",
        targetId: "target-user",
        targetTitle: "Target User"
      })
    );
  });

  it("uses admin handle and falls back to target email for labels", async () => {
    getUserDoc.mockImplementation((id: string) => {
      if (id === "admin-1") {
        return Promise.resolve(
          docSnapshot({
            handle: "user-admin",
            displayName: "Admin User",
            email: "admin@example.com",
            isAdmin: true
          })
        );
      }

      return Promise.resolve(
        docSnapshot({
          email: "target@example.com",
          accountStatus: "active"
        })
      );
    });

    const { POST } = await import("./route");
    const response = await POST(
      userRequest({ action: "add_note", userId: "target-user", note: "Checked account history." }) as never
    );

    expect(response.status).toBe(200);
    expect(batchSet).toHaveBeenCalledWith(
      noteRef,
      expect.objectContaining({
        targetUserLabel: "target@example.com",
        adminLabel: "user-admin"
      })
    );
    expect(batchSet).toHaveBeenCalledWith(
      auditRef,
      expect.objectContaining({
        targetTitle: "target@example.com",
        adminLabel: "user-admin"
      })
    );
  });

  it("blocks non-admin callers", async () => {
    getUserDoc.mockResolvedValueOnce(
      docSnapshot({
        displayName: "Regular User",
        isAdmin: false
      })
    );

    const { POST } = await import("./route");
    const response = await POST(
      userRequest({ action: "set_status", userId: "target-user", status: "restricted", note: "Support note." }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(403);
    expect(payload.error).toBe("Admin access required.");
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it("blocks admins from restricting their own account", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      userRequest({ action: "set_status", userId: "admin-1", status: "suspended", note: "Self restriction." }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("Admins cannot restrict their own account.");
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it("requires a support note for add_note actions", async () => {
    const { POST } = await import("./route");
    const response = await POST(userRequest({ action: "add_note", userId: "target-user" }) as never);
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("Support note is required.");
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it("rejects invalid account statuses", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      userRequest({ action: "set_status", userId: "target-user", status: "banned", note: "Invalid status." }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("Invalid account status.");
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it("rejects malformed admin user requests", async () => {
    const { POST } = await import("./route");
    const response = await POST(userRequest({ action: "add_note", userId: "   ", note: "Missing target." }) as never);
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("Invalid admin user request.");
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it("rejects non-string admin user identifiers as invalid requests", async () => {
    const { POST } = await import("./route");
    const response = await POST(userRequest({ action: "add_note", userId: 123, note: ["Support note."] }) as never);
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("Invalid admin user request.");
    expect(getUserDoc).toHaveBeenCalledTimes(1);
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it("rejects non-string admin support notes without server errors", async () => {
    const { POST } = await import("./route");
    const response = await POST(userRequest({ action: "add_note", userId: "target-user", note: ["Support note."] }) as never);
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("Support note is required.");
    expect(getUserDoc).toHaveBeenCalledTimes(1);
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it("returns not found when the target user is missing", async () => {
    getUserDoc.mockImplementation((id: string) => {
      if (id === "admin-1") {
        return Promise.resolve(docSnapshot({ displayName: "Admin User", isAdmin: true }));
      }

      return Promise.resolve(docSnapshot(null));
    });

    const { POST } = await import("./route");
    const response = await POST(
      userRequest({ action: "set_status", userId: "missing-user", status: "restricted", note: "Support note." }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(404);
    expect(payload.error).toBe("User could not be found.");
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it("rejects missing auth", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      userRequest({ action: "set_status", userId: "target-user", status: "restricted", note: "Support note." }, "") as never
    );
    const payload = await response.json();

    expect(response.status).toBe(401);
    expect(payload.error).toBe("Missing admin token.");
    expect(verifyIdToken).not.toHaveBeenCalled();
  });
});
