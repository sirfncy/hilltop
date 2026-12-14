import { redirect } from "next/navigation";

/**
 * Anteckningar har ingen egen sida längre – de ligger i panelen till höger.
 * Gamla länkar och bokmärken skickas till Inbox, där panelen öppnas (med anteckningen om den finns i adressen).
 */
export default async function Page({ searchParams }: PageProps<"/anteckningar">) {
  const { anteckning } = await searchParams;
  redirect(typeof anteckning === "string" ? `/inbox?anteckning=${encodeURIComponent(anteckning)}` : "/inbox");
}
