"use client";

import { useEffect } from "react";
import { track, type TrackEvent } from "@/lib/tracking/events";

/** Reports something when the page it stands on is opened. */
export function TrackOnOpen({ event }: { event: TrackEvent }) {
  const text = JSON.stringify(event);
  useEffect(() => track(JSON.parse(text) as TrackEvent), [text]);
  return null;
}
