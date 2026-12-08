"use client";

import { useSyncExternalStore } from "react";
import type { Locale } from "@/lib/i18n";

/** Språket från kakan "locale" – för klientkomponenter som inte får det som prop (t.ex. felsidor). */
function read(): Locale {
  return /(?:^|;\s*)locale=en(?:;|$)/.test(document.cookie) ? "en" : "sv";
}
const noop = () => () => {};

export function useClientLocale(): Locale {
  return useSyncExternalStore(noop, read, () => "sv");
}
