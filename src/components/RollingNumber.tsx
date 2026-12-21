import type { CSSProperties } from "react";

const DIGITS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];

/**
 * Siffror som rullar fram som en mätare – när sidan visas och när värdet ändras.
 * Bara stil (.odo-* i globals.css), så den fungerar även i serverkomponenter.
 * Skärmläsare får det vanliga värdet; "minska rörelse" stänger av rullningen.
 */
export function RollingNumber({ value }: { value: string }) {
  const chars = [...value];
  let order = 0;
  return (
    <>
      <span className="sr-only">{value}</span>
      <span aria-hidden className="odo">
        {chars.map((ch, i) =>
          /\d/.test(ch) ? (
            // Nyckeln räknas från höger, så entalet förblir entalet när talet får fler siffror
            <span key={chars.length - i} className="odo-digit" style={{ "--d": Number(ch), "--i": order++ } as CSSProperties}>
              <span className="odo-col">
                {DIGITS.map((d) => (
                  <span key={d} className={d === ch ? "odo-cur" : undefined}>
                    {d}
                  </span>
                ))}
              </span>
            </span>
          ) : (
            ch
          ),
        )}
      </span>
    </>
  );
}
