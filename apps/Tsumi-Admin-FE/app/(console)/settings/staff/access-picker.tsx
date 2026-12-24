import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { AREAS, LEVELS, ROLES, roleName, type Role } from "@/lib/roles";
import type { Level } from "@/lib/types";

/** Pick a ready-made role, then change single areas if it doesn't fit. */
export function AccessPicker({ value, onChange }: { value: Role; onChange: (next: Role) => void }) {
  const role = roleName(value);
  return (
    <div className="grid gap-4">
      <div className="grid gap-2">
        <Label htmlFor="role">Role</Label>
        <NativeSelect id="role" value={role} onChange={(e) => onChange(ROLES[e.target.value])}>
          {!ROLES[role] && (
            <option value={role} disabled>
              {role}
            </option>
          )}
          {Object.keys(ROLES).map((name) => (
            <option key={name}>{name}</option>
          ))}
        </NativeSelect>
      </div>
      {value.is_owner ? (
        <p className="text-sm text-muted-foreground">
          Owners can do everything. Only they can add staff, change what staff can do, and change the fee and limits.
        </p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">Whoever can look at a list can also download it.</p>
          <div className="divide-y border-y">
            {AREAS.map(({ area, label, hint, levels }) => (
              <div key={area} className="flex items-center justify-between gap-4 py-3">
                <div className="min-w-0">
                  <Label htmlFor={`area-${area}`}>{label}</Label>
                  <p className="mt-1 text-sm text-muted-foreground">{hint}</p>
                </div>
                <NativeSelect
                  id={`area-${area}`}
                  className="w-40 shrink-0"
                  value={value.access[area] ?? ""}
                  onChange={(e) => {
                    const access = { ...value.access };
                    if (e.target.value) access[area] = e.target.value as Level;
                    else delete access[area];
                    onChange({ is_owner: false, access });
                  }}
                >
                  <option value="">No access</option>
                  {levels.map((level) => (
                    <option key={level} value={level}>
                      {levels.length === 1 ? "Allowed" : LEVELS[level]}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
