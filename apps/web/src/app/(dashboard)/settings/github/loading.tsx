import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

export default function GithubSettingsLoading() {
  return (
    <div className="max-w-3xl">
      <Skeleton className="h-7 w-20" />
      <Skeleton className="mt-2 mb-6 h-4 w-80 max-w-full" />
      <div className="flex flex-col gap-6">
        <Card>
          <CardHeader>
            <Skeleton className="h-5 w-28" />
          </CardHeader>
          <CardContent>
            <Skeleton className="h-16 w-full rounded-2xl" />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <Skeleton className="h-5 w-40" />
          </CardHeader>
          <CardContent>
            <Skeleton className="h-14 w-full rounded-2xl" />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
