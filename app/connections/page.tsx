import type { Metadata } from "next";
import { Suspense } from "react";
import { ConnectionsPage } from "@/components/connections";
import { Skeleton } from "@/components/skeleton";
import { readConnections } from "@/lib/connections-view";
import { currentWorkspace } from "@/lib/current";

export const metadata: Metadata = { title: "Connections" };

async function Loaded() {
  return <ConnectionsPage data={await readConnections(await currentWorkspace())} />;
}

export default function Page() {
  return (
    <Suspense fallback={<Skeleton title="Connections" />}>
      <Loaded />
    </Suspense>
  );
}
