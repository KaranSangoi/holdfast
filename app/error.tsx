"use client";

import { Button, Empty } from "@/components/ui";

export default function Failed({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="rounded-lg border border-line bg-white">
      <Empty icon="alert" tone="amber" title="We couldn’t open this page" text="Our database may not be answering. Updates that can’t be saved are refused, so the senders keep them and try again.">
        <Button kind="main" onClick={reset}>
          Try again
        </Button>
      </Empty>
    </div>
  );
}
