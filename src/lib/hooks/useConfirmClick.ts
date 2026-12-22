"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * Borttagning med två klick: första klicket frågar ("Klicka igen för att ta bort"), det andra tar bort.
 * Frågan försvinner av sig själv efter fyra sekunder. `asking` är id:t på raden som väntar på klick två.
 */
export function useConfirmClick() {
  const [asking, setAsking] = useState<string | null>(null);
  useEffect(() => {
    if (!asking) return;
    const timer = setTimeout(() => setAsking(null), 4000);
    return () => clearTimeout(timer);
  }, [asking]);
  const confirm = useCallback(
    (id: string, run: () => void) => {
      if (asking !== id) return setAsking(id);
      setAsking(null);
      run();
    },
    [asking],
  );
  return { asking, confirm };
}
