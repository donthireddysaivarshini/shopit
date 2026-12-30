import { describe, expect, it } from "vitest";
import { escapeCsvCell } from "@/lib/orders";

describe("Phase 12 Orders v2 State Machine & Formula-Safe CSV (Unit)", () => {
  it("neutralizes spreadsheet formula injection in CSV export cells", () => {
    expect(escapeCsvCell("=CMD('calc')")).toBe("'=CMD('calc')");
    expect(escapeCsvCell("+1234")).toBe("'+1234");
    expect(escapeCsvCell("-1+1")).toBe("'-1+1");
    expect(escapeCsvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(escapeCsvCell("\t=1")).toBe("'\t=1");
    expect(escapeCsvCell('Hello, "World"')).toBe('"Hello, ""World"""');
    expect(escapeCsvCell("-12.50")).toBe("-12.50"); // a credit note amount stays a number
  });
});
