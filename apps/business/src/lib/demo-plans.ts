/** Shared by the public enquiry form and the server's lead-source allowlist. */
export const DEMO_PLANS = ["Pilot", "Growth", "Enterprise"] as const;
export type DemoPlan = (typeof DEMO_PLANS)[number];
