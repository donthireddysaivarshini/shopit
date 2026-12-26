import { describe, expect, it, vi } from "vitest";
import { createOrEnsureAdmin } from "../../scripts/create-admin";

describe("Phase 0 Task 0.15: Admin Bootstrap CLI (ADR-030)", () => {
  it("rejects passwords shorter than 12 characters", async () => {
    const mockDb = {
      adminUser: {
        findUnique: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
      },
    };
    await expect(
      createOrEnsureAdmin(mockDb as never, { email: "admin@shopit.app", password: "short" })
    ).rejects.toThrow(/at least 12 characters/);
  });

  it("creates first SUPER_ADMIN with null totpSecret and refuses overwrite on duplicate run", async () => {
    const findUniqueMock = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: "adm_1", email: "admin@shopit.app", role: "SUPER_ADMIN" });
    const createMock = vi.fn(async ({ data }) => ({
      id: "adm_1",
      email: data.email,
      role: data.role,
    }));
    const updateMock = vi.fn();

    const mockDb = {
      adminUser: { findUnique: findUniqueMock, create: createMock, update: updateMock },
    };

    const first = await createOrEnsureAdmin(mockDb as never, {
      email: "Admin@Shopit.App",
      password: "StrongAdminPassword!2026",
    });
    expect(first).toEqual({
      status: "created",
      id: "adm_1",
      email: "admin@shopit.app",
      role: "SUPER_ADMIN",
    });
    expect(createMock.mock.calls[0][0].data.totpSecretEnc).toBeNull();
    expect(createMock.mock.calls[0][0].data.passwordHash).not.toBe("StrongAdminPassword!2026");

    const second = await createOrEnsureAdmin(mockDb as never, {
      email: "admin@shopit.app",
      password: "AnotherStrongPassword!2026",
    });
    expect(second.status).toBe("exists");
    expect(updateMock).not.toHaveBeenCalled();
  });
});
