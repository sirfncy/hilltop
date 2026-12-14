"use client";

import { useSyncExternalStore } from "react";
import { englishReady, loadEnglish, onEnglishLoaded, type Locale } from "@/lib/i18n";

/**
 * Språket från kakan "locale" – för klientkomponenter som inte får det som prop (t.ex. felsidor).
 * Engelska först när ordlistan har laddats (den hämtas bara för dem som valt engelska).
 */
function read(): Locale {
  if (!/(?:^|;\s*)locale=en(?:;|$)/.test(document.cookie)) return "sv";
  if (englishReady()) return "en";
  void loadEnglish();
  return "sv";
}

export function useClientLocale(): Locale {
  return useSyncExternalStore(onEnglishLoaded, read, () => "sv");
}
