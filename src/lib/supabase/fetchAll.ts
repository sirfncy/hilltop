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
    // En sida som inte är full är den sista. Men servern kan ha ett lägre tak än pageSize, och ett sådant är
    // alltid jämnt (500, 100 …) – då fortsätter vi från antalet vi faktiskt fått tills en sida kommer tom.
    if (data.length < pageSize && data.length % 100 !== 0) break;
  }
  return { data: all, error: null };
}

/**
 * Kör en `.in(kolumn, ids)`-fråga i omgångar. Hundratals id:n i en och samma fråga ger en för lång
 * adress och frågan misslyckas (räknare för kommentarer och deluppgifter visade då 0 utan fel).
 */
export async function fetchIn<T>(
  ids: string[],
  query: (chunk: string[]) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  size = 100,
): Promise<{ data: T[]; error: { message: string } | null }> {
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += size) chunks.push(ids.slice(i, i + size));
  const results = await Promise.all(chunks.map((chunk) => query(chunk)));
  return { data: results.flatMap((r) => r.data ?? []), error: results.find((r) => r.error)?.error ?? null };
}
