import { Skeleton } from '@/components/ui/skeleton';

export default function AdminLoading() {
  return (
    <div className="min-w-0 animate-pulse space-y-6">
      <div className="space-y-2">
        <Skeleton className="h-8 w-72 max-w-full" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={index} className="card min-w-0 space-y-3 p-4">
            <Skeleton className="h-4 w-28 max-w-full" />
            <Skeleton className="h-7 w-24 max-w-full" />
          </div>
        ))}
      </div>
      <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="card h-80 p-4"><Skeleton className="h-5 w-44" /></div>
        <div className="card h-64 p-4"><Skeleton className="h-5 w-36" /></div>
      </div>
    </div>
  );
}
