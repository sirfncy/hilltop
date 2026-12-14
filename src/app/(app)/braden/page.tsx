import { redirect } from "next/navigation";

/** Brädet ligger numera som första fliken i varje projekt. Gamla länkar (notiser, sök, mejl) skickas dit. */
export default async function Page({ searchParams }: PageProps<"/braden">) {
  const { projekt, arende } = await searchParams;
  if (typeof projekt !== "string") redirect("/projekt");
  redirect(`/projekt/${encodeURIComponent(projekt)}${typeof arende === "string" ? `?arende=${encodeURIComponent(arende)}` : ""}`);
}
