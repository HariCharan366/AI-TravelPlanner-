import { Skeleton } from "@/components/ui/skeleton";

export default function TripWorkspaceLoading() {
  return (
    <div className="space-y-6 py-2" aria-busy="true" aria-label="Loading trip workspace">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Skeleton className="h-9 w-36" />
        <div className="flex gap-2">
          <Skeleton className="h-9 w-28" />
          <Skeleton className="h-9 w-24" />
          <Skeleton className="h-9 w-28" />
        </div>
      </div>
      <Skeleton className="h-44 rounded-xl" />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-7">
          <Skeleton className="h-24 rounded-xl" />
          <Skeleton className="h-72 rounded-xl" />
        </div>
        <div className="lg:col-span-5">
          <Skeleton className="h-96 rounded-xl" />
        </div>
      </div>
    </div>
  );
}
