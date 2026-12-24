import type { Metadata } from "next";
import { Suspense } from "react";
import { Skeleton } from "@/components/skeleton";
import { TryItOut } from "@/components/try";

export const metadata: Metadata = { title: "Try it out" };

export default function Page() {
  return (
    <Suspense fallback={<Skeleton title="Try it out" />}>
      <TryItOut />
    </Suspense>
  );
}
