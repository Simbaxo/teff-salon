"use client";

import { useEffect } from "react";
import type { BookingAcquisitionChannel } from "@/generated/prisma/enums";
import { classifyAcquisitionChannel } from "@/lib/booking/acquisition-channel";

// Retain only the first identifiable acquisition channel
// during the current application session.
let capturedChannel: BookingAcquisitionChannel = "DIRECT_OR_UNKNOWN";

export function getBookingAcquisitionChannel(): BookingAcquisitionChannel {
  if (typeof window === "undefined") {
    return "DIRECT_OR_UNKNOWN";
  }

  if (capturedChannel !== "DIRECT_OR_UNKNOWN") {
    return capturedChannel;
  }

  capturedChannel = classifyAcquisitionChannel({
    search: window.location.search,
    referrer: document.referrer,
    origin: window.location.origin,
  });

  return capturedChannel;
}

export default function BookingAttributionCapture() {
  useEffect(() => {
    getBookingAcquisitionChannel();
  }, []);

  return null;
}
