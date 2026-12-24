/** The page's shape while it loads, so nothing jumps when the real thing arrives. */
export function Skeleton({ title }: { title: string }) {
  const block = "rounded-lg border border-line bg-white";
  return (
    <div role="status">
      <div className="mb-3 flex min-h-11 items-center sm:mb-4">
        <h1 className="text-[22px] leading-tight font-bold">{title}</h1>
        <span className="sr-only">Loading</span>
      </div>
      <div aria-hidden="true" className="grid gap-3 sm:gap-[18px]">
        <div className={`${block} h-[84px]`} />
        <div className={`${block} h-[150px]`} />
        <div className="grid gap-3 sm:gap-[18px] lg:grid-cols-[minmax(0,1fr)_minmax(340px,384px)]">
          <div className={`${block} divide-y divide-line`}>
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="flex h-[62px] items-center gap-4 px-4">
                <span className="h-[26px] w-24 rounded-[5px] bg-ground" />
                <span className="h-4 flex-1 rounded bg-ground" />
                <span className="h-4 w-16 rounded bg-ground" />
              </div>
            ))}
          </div>
          <div className={`${block} h-[260px]`} />
        </div>
      </div>
    </div>
  );
}
