import { redirect } from "next/navigation";

/** Mitt arbete ligger numera som listvy under Veckoplan. */
export default async function Page({ searchParams }: PageProps<"/mitt-arbete">) {
  const { person } = await searchParams;
  redirect(typeof person === "string" ? `/veckoplan?vy=lista&person=${encodeURIComponent(person)}` : "/veckoplan?vy=lista");
}
