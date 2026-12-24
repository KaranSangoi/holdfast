import Link from "next/link";
import { Empty } from "@/components/ui";

export default function NotFound() {
  return (
    <div className="rounded-lg border border-line bg-white">
      <Empty icon="search" tone="grey" title="There’s no page here" text="The address may be mistyped.">
        <Link href="/" className="inline-flex min-h-11 items-center rounded-md bg-navy px-4 font-bold text-white">
          Go to Overview
        </Link>
      </Empty>
    </div>
  );
}
