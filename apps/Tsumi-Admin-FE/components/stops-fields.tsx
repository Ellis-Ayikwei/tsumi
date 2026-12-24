"use client";

import { ArrowDown, ArrowUp, MapPin, Plus, X } from "lucide-react";
import { useEffect, useState } from "react";
import { ACCRA, type GoogleMaps, type LatLng, loadGoogleMaps, parseCoords, type Place } from "@tsumi/ui/lib/maps";
import { usePlaceSearch } from "@tsumi/ui/lib/place-search";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import type { ApiError } from "@/lib/api";
import type { AdminErrand, StopKind } from "@/lib/types";

// The same as TSUMI_MAX_ERRAND_STOPS on the API.
const MAX_STOPS = 8;

export interface Stop {
  // Keeps the row's boxes together while stops are moved.
  key: string;
  kind: StopKind;
  address: string;
  coords: LatLng | null;
  note: string;
}

export const newStop = (kind: StopKind, address = ""): Stop => ({
  key: crypto.randomUUID(),
  kind,
  address,
  coords: null,
  note: "",
});

export function stopsOf({ stops, pickup_address, dropoff_address }: AdminErrand): Stop[] {
  // Errands posted before stops existed only have the two addresses.
  if (stops.length === 0) return [newStop("pickup", pickup_address), newStop("dropoff", dropoff_address)];
  return stops.map(({ kind, address, lat, lng, note }) => ({
    ...newStop(kind, address),
    coords: parseCoords(lat, lng),
    note,
  }));
}

const filled = (stops: Stop[]) => stops.filter(({ address }) => address.trim());

/** What the API gets. A stop without an address is left out. */
export const stopsBody = (stops: Stop[]) =>
  filled(stops).map(({ kind, address, coords, note }) => ({
    kind,
    address: address.trim(),
    lat: coords?.lat.toFixed(6) ?? null,
    lng: coords?.lng.toFixed(6) ?? null,
    note: note.trim(),
  }));

/** The stop an error is about: "stops.2.lat" is the third one that was sent. */
export function stopIssue(error: ApiError | null, stops: Stop[]): { key: string; text: string } | null {
  const detail = error?.details[0];
  const sent = /^stops\.(\d+)\./.exec(detail?.field ?? "");
  const stop = sent && filled(stops)[Number(sent[1])];
  return detail && stop ? { key: stop.key, text: detail.issue } : null;
}

/** An address with its pin when it was picked from Google's places, and without one when it was typed. */
function AddressInput({ label, stop, maps, onPick }: { label: string; stop: Stop; maps: GoogleMaps | null; onPick: (place: Place) => void }) {
  // Empty until someone types, so an address that is already there isn't looked up.
  const [typed, setTyped] = useState("");
  const { suggestions, openSuggestion } = usePlaceSearch(maps, typed, () => ACCRA);
  return (
    <>
      <div className="relative">
        <Input
          aria-label={`${label}, address`}
          placeholder="Area, street, landmark"
          maxLength={500}
          autoComplete="off"
          value={stop.address}
          onChange={(e) => {
            setTyped(e.target.value);
            onPick({ address: e.target.value, coords: null });
          }}
          className="pr-9"
        />
        {stop.coords && (
          <a
            href={`https://www.google.com/maps/search/?api=1&query=${stop.coords.lat},${stop.coords.lng}`}
            target="_blank"
            rel="noreferrer"
            aria-label={`See the pin of ${stop.address} on the map`}
            className="absolute inset-y-0 right-0 flex w-9 items-center justify-center text-muted-foreground hover:text-foreground"
          >
            <MapPin className="h-4 w-4" />
          </a>
        )}
      </div>
      {suggestions.length > 0 && (
        <ul aria-label={`Places for ${label}`} className="divide-y rounded-md border bg-card">
          {suggestions.map((suggestion) => (
            <li key={suggestion.id}>
              <button
                type="button"
                className="w-full px-3 py-2 text-left text-sm hover:bg-accent"
                onClick={() => {
                  setTyped("");
                  // Without an answer the address stays as it was typed.
                  openSuggestion(suggestion).then(onPick, () => undefined);
                }}
              >
                <span className="block truncate font-medium">{suggestion.main}</span>
                <span className="block truncate text-muted-foreground">{suggestion.secondary}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** Where the runner goes, in order. */
export function StopsFields({
  stops,
  onChange,
  issue,
}: {
  stops: Stop[];
  onChange: (stops: Stop[]) => void;
  issue: { key: string; text: string } | null;
}) {
  const [maps, setMaps] = useState<GoogleMaps | null>(null);
  useEffect(() => {
    loadGoogleMaps().then(setMaps, () => undefined); // Without Google Maps, addresses are typed.
  }, []);

  const change = (key: string, patch: Partial<Stop>) =>
    onChange(stops.map((stop) => (stop.key === key ? { ...stop, ...patch } : stop)));
  const swap = (a: number, b: number) =>
    onChange(stops.map((stop, i) => (i === a ? stops[b] : i === b ? stops[a] : stop)));

  return (
    <div className="grid grid-cols-1 gap-3">
      <ol className="grid grid-cols-1 gap-3">
        {stops.map((stop, i) => {
          const label = `Stop ${i + 1}`;
          return (
            <li key={stop.key} className="grid grid-cols-1 gap-2 rounded-lg border p-3">
              <div className="flex items-center gap-2">
                <NativeSelect
                  aria-label={`${label}, what happens there`}
                  value={stop.kind}
                  onChange={(e) => change(stop.key, { kind: e.target.value as StopKind })}
                >
                  <option value="pickup">Pickup</option>
                  <option value="dropoff">Drop-off</option>
                </NativeSelect>
                <div className="ml-auto flex">
                  <Button type="button" size="icon" variant="ghost" aria-label={`Move ${label} up`} disabled={i === 0} onClick={() => swap(i, i - 1)}>
                    <ArrowUp />
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label={`Move ${label} down`}
                    disabled={i === stops.length - 1}
                    onClick={() => swap(i, i + 1)}
                  >
                    <ArrowDown />
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label={`Remove ${label}`}
                    disabled={stops.length === 1}
                    onClick={() => onChange(stops.filter(({ key }) => key !== stop.key))}
                  >
                    <X />
                  </Button>
                </div>
              </div>
              <AddressInput label={label} stop={stop} maps={maps} onPick={(place) => change(stop.key, place)} />
              <Input
                aria-label={`${label}, note`}
                placeholder="Who to ask for (optional)"
                maxLength={255}
                value={stop.note}
                onChange={(e) => change(stop.key, { note: e.target.value })}
              />
              {issue?.key === stop.key && (
                <p role="alert" className="text-sm text-destructive">
                  {issue.text}
                </p>
              )}
            </li>
          );
        })}
      </ol>
      {stops.length < MAX_STOPS && (
        <Button type="button" variant="outline" className="justify-self-start" onClick={() => onChange([...stops, newStop("dropoff")])}>
          <Plus /> Add a stop
        </Button>
      )}
    </div>
  );
}
