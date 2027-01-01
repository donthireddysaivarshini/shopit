import { z } from "zod";
import { validateTrackingUrl } from "@/lib/shipping/guards";

/** Who brings a parcel the store sends itself. */
export const ownParcel = z.object({
  courierName: z.string().trim().min(2, "Enter who delivers the parcel.").max(80),
  trackingNumber: z.string().trim().max(60).regex(/^[\w./-]*$/, "The tracking number can hold letters, numbers and - . / only."),
  trackingUrl: z.string().trim().max(500).refine((v) => v === "" || validateTrackingUrl(v) !== null, "The tracking link has to start with https://.").transform((v) => validateTrackingUrl(v)),
});
