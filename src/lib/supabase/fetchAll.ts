/**
 * Hämtar ALLA rader från en Supabase-fråga, sida för sida.
 * Supabase skickar högst ~1000 rader per anrop (oavsett .limit()), så stora
 * summeringar (statistik, budget) blev för låga utan att något fel syntes.
 * `query(from, to)` ska bygga en ny fråga varje gång, med en stabil sortering (t.ex. på id).
 */
export async function fetchAll<T>(
  query: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  pageSize = 1000,
  maxRows = 200_000,
): Promise<{ data: T[]; error: { message: string } | null }> {
  const all: T[] = [];
  while (all.length < maxRows) {
    const { data, error } = await query(all.length, all.length + pageSize - 1);
    if (error) return { data: all, error };
    if (!data?.length) break;
    all.push(...data);
    // Servern kan ha ett lägre tak än pageSize – därför fortsätter vi från antalet vi faktiskt fått,
    // och slutar först när en sida kommer tom.
  }
  return { data: all, error: null };
}
