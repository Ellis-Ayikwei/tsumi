"use client";

import { createContext, useContext } from "react";

import type { Area, Level, Me } from "./types";

const MeContext = createContext<Me | null>(null);
export const MeProvider = MeContext.Provider;

/** The signed-in staff member. AppShell shows a page only once it knows who that is. */
export function useMe(): Me {
  const me = useContext(MeContext);
  if (!me) throw new Error("useMe() only works in pages inside AppShell.");
  return me;
}

/** can("errands") is whether they may look, can("errands", "manage") whether they may act. The API checks it again. */
export function useCan() {
  const { access } = useMe();
  return (area: Area, level: Level = "see") => access[area] === "manage" || access[area] === level;
}
