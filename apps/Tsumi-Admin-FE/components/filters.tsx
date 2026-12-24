"use client";

import { useQuery } from "@tanstack/react-query";
import { Download, Search, X } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { useCan } from "@/lib/access";
import { api, apiBlob, ApiError, qs } from "@/lib/api";
import { daysAgo, PERIODS } from "@/lib/filters";
import { fullName } from "@/lib/format";
import type { AdminUserDetail } from "@/lib/types";

/** The row of filters above a list. On phones the choices share the width two by two. */
export function Filters({ children }: { children: React.ReactNode }) {
  return <div className="mb-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">{children}</div>;
}

/** Searches on Enter. Emptying it brings everything back. */
export function SearchBox({
  label,
  placeholder,
  value,
  onSearch,
}: {
  label: string;
  placeholder: string;
  value: string;
  onSearch: (q: string) => void;
}) {
  const [typed, setTyped] = useState(value);
  // A link can change the filter while this page stays open.
  useEffect(() => setTyped(value), [value]);
  return (
    <form
      role="search"
      className="relative col-span-2 sm:w-64"
      onSubmit={(e) => {
        e.preventDefault();
        onSearch(typed.trim());
      }}
    >
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <Input
        type="search"
        enterKeyHint="search"
        aria-label={label}
        placeholder={placeholder}
        value={typed}
        onChange={(e) => {
          setTyped(e.target.value);
          if (!e.target.value && value) onSearch("");
        }}
        className="pl-9"
      />
    </form>
  );
}

/**
 * A ready-made period, or two days of one's own. `any` names the choice of no period.
 * `onChange` gets what changed, under `from` and `to`.
 */
export function PeriodFilter({
  from,
  to,
  any,
  onChange,
}: {
  from: string;
  to: string;
  any?: string;
  onChange: (days: Record<string, string>) => void;
}) {
  const [choosing, setChoosing] = useState(false);
  const known = PERIODS.findIndex(({ days }) => days().join() === `${from},${to}`);
  const own = choosing || (known < 0 && Boolean(from || to));

  // Typing a year passes through years like 0002, which are not a choice yet.
  const pick = (name: "from" | "to") => ({
    type: "date",
    min: "2020-01-01",
    max: daysAgo(0),
    defaultValue: name === "from" ? from : to,
    onChange: ({ target: { value } }: React.ChangeEvent<HTMLInputElement>) => {
      if (!value || value >= "2020") onChange({ [name]: value });
    },
  });

  return (
    <>
      <NativeSelect
        aria-label="Period"
        value={own ? "own" : known < 0 ? "" : known}
        onChange={({ target: { value } }) => {
          setChoosing(value === "own");
          if (value === "own") return;
          const [first, last] = value === "" ? ["", ""] : PERIODS[Number(value)].days();
          onChange({ from: first, to: last });
        }}
      >
        {any && <option value="">{any}</option>}
        {PERIODS.map(({ label }, i) => (
          <option key={label} value={i}>
            {label}
          </option>
        ))}
        <option value="own">Choose days</option>
      </NativeSelect>
      {own && (
        <div className="col-span-2 flex items-center gap-2 text-sm">
          <Input aria-label="First day" className="sm:w-40" {...pick("from")} />
          to
          <Input aria-label="Last day" className="sm:w-40" {...pick("to")} />
        </div>
      )}
    </>
  );
}

/** Says that a list holds one person's rows, with a way back to everybody's. Nothing without an id. */
export function OnlyUser({ id, onClear }: { id: string; onClear: () => void }) {
  const can = useCan();
  const { data } = useQuery({
    queryKey: ["user", id],
    queryFn: () => api<AdminUserDetail>(`/admin/users/${id}/`),
    enabled: Boolean(id) && can("users"),
  });
  if (!id) return null;
  return (
    <Button variant="secondary" className="col-span-2 justify-between" onClick={onClear}>
      Only {data ? fullName(data) : "one person"}
      <X aria-label="Show everybody" />
    </Button>
  );
}

/** Saves every row the filters match as a spreadsheet. `name` is what the rows are called. */
export function DownloadButton({ path, params, name }: { path: string; params: Record<string, string>; name: string }) {
  const [busy, setBusy] = useState(false);

  async function download() {
    setBusy(true);
    try {
      const url = URL.createObjectURL(await apiBlob(`${path}${qs({ ...params, page: "", download: "1" })}`));
      const link = document.createElement("a");
      link.href = url;
      link.download = `tsumi-${name}-${daysAgo(0)}.csv`;
      link.click();
      // Safari reads it only after the click has been handled.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not download it. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button variant="outline" disabled={busy} onClick={download} title={`Save these ${name} as a spreadsheet`}>
      <Download /> {busy ? "Preparing..." : "Download"}
    </Button>
  );
}
