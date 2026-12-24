"use client";

import { useQuery } from "@tanstack/react-query";

import { ActivityList } from "@/components/activity";
import { Filters } from "@/components/filters";
import { PagedList } from "@/components/paged-list";
import { EmptyState } from "@/components/states";
import { Card, CardContent } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/native-select";
import { api } from "@/lib/api";
import { useFilters } from "@/lib/filters";
import { fullName } from "@/lib/format";
import { AREAS } from "@/lib/roles";
import type { Staff, StaffAction } from "@/lib/types";

/** Everything staff did, for owners. */
export default function ActivityPage() {
  const { get, set } = useFilters();
  const staff = useQuery({ queryKey: ["staff"], queryFn: () => api<Staff[]>("/admin/staff/") });
  const params = { staff: get("staff"), area: get("area"), page: get("page") };

  return (
    <>
      <Filters>
        <NativeSelect aria-label="Staff member" value={params.staff} onChange={(e) => set({ staff: e.target.value })}>
          <option value="">All staff</option>
          {staff.data?.map((person) => (
            <option key={person.id} value={person.id}>
              {fullName(person)}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect aria-label="What it was about" value={params.area} onChange={(e) => set({ area: e.target.value })}>
          <option value="">Everything</option>
          {AREAS.map(({ area, label }) => (
            <option key={area} value={area}>
              {label}
            </option>
          ))}
          <option value="owner">Staff and settings</option>
        </NativeSelect>
      </Filters>
      <PagedList<StaffAction>
        name="activity"
        path="/admin/activity/"
        params={params}
        onPage={(page) => set({ page })}
        empty={<EmptyState title="Nothing here yet" hint="What staff change, pay out or decide is listed here with who did it." />}
      >
        {(actions) => (
          <Card>
            <CardContent className="p-4 sm:p-6">
              <ActivityList actions={actions} />
            </CardContent>
          </Card>
        )}
      </PagedList>
    </>
  );
}
