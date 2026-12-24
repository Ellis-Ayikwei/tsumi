import { useEffect, useRef, useState } from "react";

import type { GoogleMaps, LatLng, Place, PlacePrediction } from "./maps";

export interface PlaceSuggestion {
  id: string;
  main: string;
  secondary: string;
  prediction: PlacePrediction;
}

/**
 * Google's places in Ghana for what is being typed, once typing pauses. `near` says where good
 * matches are, null for anywhere. Without Google Maps there are never any suggestions.
 */
export function usePlaceSearch(maps: GoogleMaps | null, typed: string, near: () => LatLng | null) {
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const sessionToken = useRef<object | null>(null);
  const nearRef = useRef(near);
  nearRef.current = near;

  useEffect(() => {
    const input = typed.trim();
    if (!maps || input.length < 2) {
      setSuggestions([]);
      return;
    }
    let outdated = false;
    const timer = setTimeout(async () => {
      try {
        const { AutocompleteSessionToken, AutocompleteSuggestion } = await maps.importLibrary("places");
        sessionToken.current ??= new AutocompleteSessionToken();
        const center = nearRef.current();
        const { suggestions: found } = await AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input,
          sessionToken: sessionToken.current,
          includedRegionCodes: ["gh"],
          ...(center && { locationBias: { center, radius: 30000 } }),
        });
        if (outdated) return;
        setSuggestions(
          found.flatMap(({ placePrediction: p }, i) =>
            p
              ? [{ id: `${i}-${p.text.text}`, main: p.mainText?.text ?? p.text.text, secondary: p.secondaryText?.text ?? "", prediction: p }]
              : []
          )
        );
      } catch {
        if (!outdated) setSuggestions([]);
      }
    }, 250);
    return () => {
      outdated = true;
      clearTimeout(timer);
    };
  }, [typed, maps]);

  /** The place with its pin. Throws when Google can't be reached. */
  const openSuggestion = async ({ main, secondary, prediction }: PlaceSuggestion): Promise<Place> => {
    const { place } = await prediction.toPlace().fetchFields({ fields: ["location", "formattedAddress"] });
    sessionToken.current = null; // Google bills the search and the place it ended in as one session.
    return {
      address: secondary ? `${main}, ${secondary}` : main,
      coords: place.location ? { lat: place.location.lat(), lng: place.location.lng() } : null,
    };
  };

  return { suggestions, openSuggestion };
}
