import type { Metadata } from "next";
import { Suspense } from "react";
import { Skeleton } from "@/components/skeleton";
import { AllUpdates } from "@/components/updates";

export const metadata: Metadata = { title: "All updates" };

export default function Page() {
  return (
    <Suspense fallback={<Skeleton title="All updates" />}>
      <AllUpdates />
    </Suspense>
  );
}
