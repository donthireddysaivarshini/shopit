"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { logActivity } from "@/lib/audit";
import { anonymiseCustomerTx } from "@/lib/customers/crm";
import { ForbiddenError, requireStorePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";

export type CustomerResult = { error: string | null; message?: string };

const changeSchema = z.object({
  notes: z.string().trim().max(2000, "The note can have at most 2000 letters.").optional(),
  tags: z.array(z.string().trim().min(1).max(40, "A tag can have at most 40 letters.")).max(20, "A customer can have at most 20 tags.").optional(),
  status: z.enum(["ACTIVE", "BLOCKED"]).optional(),
});

/** Notes and tags are for the team only. Blocking ends every session of the customer at once. */
export async function updateCustomerAction(storeId: string, customerId: string, input: z.input<typeof changeSchema>): Promise<CustomerResult> {
  try {
    const { user } = await requireStorePermission(storeId, "CUSTOMERS_WRITE");
    const parsed = changeSchema.safeParse(input);
    if (!parsed.success) return { error: parsed.error.issues[0].message };
    const { notes, tags, status } = parsed.data;
    const { count } = await prisma.customer.updateMany({
      where: { id: customerId, storeId, deletedAt: null },
      data: { ...(notes !== undefined ? { notes: notes || null } : {}), ...(tags ? { tags: [...new Set(tags)] } : {}), ...(status ? { status, ...(status === "BLOCKED" ? { sessionVersion: { increment: 1 } } : {}) } : {}) },
    });
    if (count === 0) return { error: "Customer not found." };
    // What was written stays out of the log.
    await logActivity({ storeId, actorUserId: user.id, action: status ? `CUSTOMER_${status === "BLOCKED" ? "BLOCKED" : "UNBLOCKED"}` : "CUSTOMER_UPDATED", entityType: "Customer", entityId: customerId });
    revalidatePath(`/dashboard/stores/${storeId}/customers`, "layout");
    return { error: null, message: status === "BLOCKED" ? "This customer can no longer sign in." : status ? "This customer can sign in again." : "Saved." };
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message };
    throw err;
  }
}

const FINISHED = ["DELIVERED", "RETURNED", "REFUNDED", "CANCELLED", "FAILED"] as const;

/** Erasure at the customer's request. Orders and invoices stay. Only the owner can do it. */
export async function anonymiseCustomerAction(storeId: string, customerId: string, confirm: boolean): Promise<CustomerResult> {
  try {
    const { user } = await requireStorePermission(storeId, "STORE_DELETE");
    if (confirm !== true) return { error: "Please confirm first." };
    const customer = await prisma.customer.findFirst({ where: { id: customerId, storeId, deletedAt: null } });
    if (!customer) return { error: "Customer not found." };
    if ((await prisma.order.count({ where: { storeId, customerId, status: { notIn: [...FINISHED] } } })) > 0) return { error: "This customer still has an open order. Finish or cancel it first." };
    await prisma.$transaction((tx) => anonymiseCustomerTx(tx, customer));
    await logActivity({ storeId, actorUserId: user.id, action: "CUSTOMER_ANONYMISED", entityType: "Customer", entityId: customerId });
    revalidatePath(`/dashboard/stores/${storeId}/customers`, "layout");
    return { error: null, message: "The personal details were removed." };
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message };
    throw err;
  }
}
