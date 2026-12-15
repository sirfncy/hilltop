# Guide – kom igång med Hilltop

Kort och steg för steg. Du behöver inte kunna koda.

## 1. Installera (en gång)

1. Installera **Node.js** (LTS) från nodejs.org.
2. Installera **Claude Code** (desktop-appen eller `npm i -g @anthropic-ai/claude-code`).
3. Skapa ett tomt repo på GitHub, t.ex. `hilltop` (privat).

## 2. Kör appen lokalt

Öppna en terminal i projektmappen:

```bash
npm install
```

```bash
npm run dev
```

Öppna http://localhost:3000. Utan Supabase körs appen i **demoläge** med exempeldata.

## 3. Koppla Supabase (databas + inloggning)

1. Skapa ett projekt på supabase.com (region: Stockholm/EU).
2. **SQL Editor** → klistra in hela `supabase/migrations/20261202000000_init.sql` → **Run**.
   Gör sedan samma sak med övriga filer i mappen, i namnordning.
3. **Project Settings → API**: kopiera *Project URL* och *anon/publishable key*.
4. Kopiera `.env.local.example` till `.env.local` och klistra in värdena.
5. **Authentication → Users → Add user**: skapa dig själv (e-post + lösenord).
6. Gör dig till admin – kör i SQL Editor:

```sql
update profiles set role = 'admin' where email = 'din@epost.se';
```

7. Starta om `npm run dev` och logga in.

## 3b. Koppla Google Kalender (valfritt)

Gör det här en gång, så kan alla koppla sin egen kalender under **Inställningar**.

1. Gå till [Google Cloud Console](https://console.cloud.google.com) och skapa ett projekt (t.ex. "Hilltop").
2. **APIs & Services → Library**: sök på *Google Calendar API* och klicka **Enable**.
3. **APIs & Services → OAuth consent screen**: välj *Internal* (bara ert Google Workspace) och fyll i appnamn och e-post.
4. **APIs & Services → Credentials → Create credentials → OAuth client ID**, typ *Web application*.
   Under *Authorized redirect URIs* lägger du till `http://localhost:3000/api/google/callback`
   (och senare den riktiga adressen, t.ex. `https://hilltop.oddhill.se/api/google/callback`).
5. Kopiera *Client ID* och *Client secret* in i `.env.local` som `GOOGLE_CLIENT_ID` och `GOOGLE_CLIENT_SECRET`. Starta om appen.
6. I appen: **Inställningar → Google Kalender → Koppla**. Dina möten syns sedan i **Veckoplan**.

Hilltop läser bara kalendern – ingenting ändras där. Du kan koppla från när du vill.

## 3c. Koppla Fortnox (fakturering)

Gör det här en gång. Sedan kopplar en admin Fortnox för hela företaget under **Fakturering → Fortnox**.

1. Skaffa en utvecklarlicens i Fortnox (läggs på ert konto av Fortnox) och logga in i
   [Fortnox Developer Portal](https://www.fortnox.se/developer/developer-portal).
2. Skapa en integration. Slå på **Service account** (kopplingen hör då till företaget, inte till personen som kopplar).
3. Välj behörigheterna (scopes) *Fakturering (invoice)*, *Kund (customer)*, *Företagsinformation*, *Inställningar (settings)* och *Artikel*.
4. Lägg till Redirect URI: `http://localhost:3000/api/fortnox/callback` och den riktiga adressen,
   t.ex. `https://hilltop.oddhill.se/api/fortnox/callback`.
5. Lägg in *Client ID* och *Client secret* som `FORTNOX_CLIENT_ID` och `FORTNOX_CLIENT_SECRET`
   (i `.env.local` och i Vercel). `SUPABASE_SECRET_KEY` och `TOKEN_ENCRYPTION_KEY` behöver också finnas.
6. I appen: **Fakturering → Fortnox → Koppla Fortnox**. Den som godkänner måste vara systemadministratör i Fortnox.

Godkända fakturor skickas sedan med **Skicka till Fortnox** och skapas där som ej bokförda fakturor –
bokför och skicka dem till kunden i Fortnox som vanligt. Kopplingen håller i 45 dagar efter senaste användning;
går den ut syns det under Fakturering och en admin kopplar igen.

## 4. Roller

| Roll | Ser |
|---|---|
| `admin` | Allt, kan ändra roller, all fakturering |
| `medarbetare` (”Användare”) | Sitt eget arbete, kunder man är med i, support |

Den som är **projektledare för en kund** (väljs i kundens inställningar) ser också kundens fakturering.

Menyval per roll styrs i `src/lib/navigation.ts`. Dataregler (vem får läsa/ändra) ligger i SQL-filen (”Row Level Security”).

## 5. Var ligger vad?

| Vill du ändra… | Fil |
|---|---|
| Färger, typsnitt | `src/app/globals.css` |
| Sidomenyn | `src/lib/navigation.ts`, `src/components/Sidebar.tsx` |
| En sida | `src/app/(app)/<sida>/page.tsx` |
| Veckoplanen | `src/app/(app)/veckoplan/page.tsx` |
| Kanban-tavlan | `src/app/(app)/braden/KanbanBoard.tsx` |
| Projekt och tasks | `src/app/(app)/projekt/` |
| Databasen | `supabase/migrations/` (ny fil per ändring) |

## 6. Jobba med Claude Code

Be om en sak i taget och beskriv det som du skulle beskriva för en utvecklare. Exempel:

- ”Bygg Projekt-sidan: lista projekt från Supabase med kund, status och budget.”
- ”Gör så att man kan dra en task från Gör idag till kalendern.”
- ”Lägg till en Jira-synk som hämtar mina ärenden till Inbox.”

Tips: be Claude ta en skärmdump och visa resultatet. Committa när något fungerar.

## 7. Publicera (senare)

Koppla GitHub-repot till **Vercel**, lägg in samma två miljövariabler där, klart.

## Nästa steg (förslag)

1. Projekt + kunder (CRUD) – grunden för allt annat.
2. Tidrapportering (veckovy).
3. Veckoplan med drag-and-drop och riktiga tasks.
4. Integrationer: Jira (API-token) → Severa (API-nyckel).
