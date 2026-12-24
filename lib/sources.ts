export type SourceName = "stripe" | "shopify" | "github";
export const SOURCES: SourceName[] = ["stripe", "shopify", "github"];
export const SOURCE_LABEL: Record<SourceName, string> = { stripe: "Stripe", shopify: "Shopify", github: "GitHub" };
