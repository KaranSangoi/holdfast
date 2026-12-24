import type { Metadata } from "next";
import { Suspense } from "react";
import { Skeleton } from "@/components/skeleton";
import { Today } from "@/components/today";
import { currentWorkspace } from "@/lib/current";
import { readToday } from "@/lib/view";

export const metadata: Metadata = { title: "Overview" };

async function Loaded() {
  return <Today first={await readToday(await currentWorkspace(), {})} />;
}

export default function Page() {
  return (
    <Suspense fallback={<Skeleton title="Overview" />}>
      <Loaded />
    </Suspense>
  );
}
