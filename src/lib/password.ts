/** Lösenordsregler – används både i formuläret (live-checklista) och på servern (den som avgör). */
export const MIN_PASSWORD_LENGTH = 12;

export const PASSWORD_RULES: { id: string; label: string; test: (p: string) => boolean }[] = [
  { id: "length", label: `Minst ${MIN_PASSWORD_LENGTH} tecken`, test: (p) => p.length >= MIN_PASSWORD_LENGTH },
  { id: "lower", label: "En liten bokstav", test: (p) => /\p{Ll}/u.test(p) },
  { id: "upper", label: "En stor bokstav", test: (p) => /\p{Lu}/u.test(p) },
  { id: "digit", label: "En siffra", test: (p) => /\d/.test(p) },
  { id: "symbol", label: "Ett specialtecken, t.ex. ! ? # %", test: (p) => /[^\p{L}\d\s]/u.test(p) },
];

/** Returnerar en felmening, eller null om lösenordet duger. */
export function passwordError(password: string): string | null {
  const missing = PASSWORD_RULES.filter((r) => !r.test(password));
  return missing.length ? "Lösenordet uppfyller inte kraven ännu." : null;
}
