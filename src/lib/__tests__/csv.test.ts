import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { datedCsvFilename, downloadCsv } from "@/lib/csv";

describe("csv helpers", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-05-17T06:37:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("builds dated CSV filenames from the current ISO date", () => {
    expect(datedCsvFilename("seller-orders")).toBe("seller-orders-2026-05-17.csv");
  });

  it("downloads escaped CSV content", async () => {
    const click = vi.fn();
    const link = { click, download: "", href: "" };
    const createObjectURL = vi.fn(() => "blob:ecommerce-csv");
    const revokeObjectURL = vi.fn();
    let createdBlob: Blob | null = null;

    vi.stubGlobal("document", {
      createElement: vi.fn(() => link)
    });
    vi.stubGlobal("URL", {
      createObjectURL: vi.fn((blob: Blob) => {
        createdBlob = blob;
        return createObjectURL(blob);
      }),
      revokeObjectURL
    });

    downloadCsv("orders.csv", ["Title", "Note", "Paid"], [["Gran Turismo 7", "Great \"copy\"", true], ["Empty", null, false]]);

    expect(link.download).toBe("orders.csv");
    expect(link.href).toBe("blob:ecommerce-csv");
    expect(click).toHaveBeenCalledOnce();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:ecommerce-csv");
    await expect(createdBlob?.text()).resolves.toBe(
      "\"Title\",\"Note\",\"Paid\"\n\"Gran Turismo 7\",\"Great \"\"copy\"\"\",\"true\"\n\"Empty\",\"\",\"false\"\n"
    );
  });
});
