/** Engelska översättningar (Fortnox-kopplingen). Nyckel = svensk text exakt som i koden. Slås ihop i src/lib/translations/en.ts. */
export const fortnox: Record<string, string> = {
  // Skicka (Godkända och fakturan)
  "{name} skapades i Fortnox som faktura {nr}.": "{name} was created in Fortnox as invoice {nr}.",
  "{n} fakturor skapades i Fortnox (nr {nrs}).": "{n} invoices were created in Fortnox (no. {nrs}).",
  "Fakturorna skapas i {company} i Fortnox som ej bokförda. Där bokför och skickar ni dem till kunden som vanligt.":
    "The invoices are created as unbooked invoices in {company} in Fortnox. Book them and send them to the customer there as usual.",
  "Fortnox-kopplingen har gått ut. Koppla igen med Fortnox-knappen uppe till höger.": "The Fortnox connection has expired. Reconnect with the Fortnox button at the top right.",
  "Koppla Fortnox (knappen uppe till höger) för att skicka fakturorna direkt dit. Annars: skapa fakturan i Fortnox och markera den som skickad här.":
    "Connect Fortnox (the button at the top right) to send invoices straight there. Otherwise: create the invoice in Fortnox and mark it as sent here.",
  "En faktura kunde inte skickas": "One invoice could not be sent",
  "{n} fakturor kunde inte skickas": "{n} invoices could not be sent",
  "Skickas till Fortnox…": "Sending to Fortnox…",
  "Gick inte att skicka": "Could not be sent",
  "Välj fakturor att skicka till Fortnox": "Choose invoices to send to Fortnox",
  "{n} saknar Fortnox kundnummer": "{n} missing a Fortnox customer number",
  "För fakturor som redan har skapats i Fortnox på annat sätt": "For invoices already created in Fortnox some other way",
  "För en faktura som redan har skapats i Fortnox på annat sätt": "For an invoice already created in Fortnox some other way",
  "Skicka {n} till Fortnox": "Send {n} to Fortnox",
  "Fakturan skapades i Fortnox som faktura {nr}.": "The invoice was created in Fortnox as invoice {nr}.",
  "Skickas…": "Sending…",
  "Fakturan kunde inte skickas till Fortnox": "The invoice could not be sent to Fortnox",
  "Okänt fel": "Unknown error",
  "Tiden kan inte ändras. Skicka fakturan till Fortnox – den skapas där som ej bokförd – eller öppna den igen om något behöver rättas.":
    "The time can't be changed. Send the invoice to Fortnox – it's created there as unbooked – or reopen it if something needs fixing.",
  "Fakturan har inget Fortnox kundnummer. Lägg till det under kundens faktureringsuppgifter (kugghjulet vid Uppgifter) innan den skickas.":
    "The invoice has no Fortnox customer number. Add it in the customer's billing details (the gear next to Details) before sending.",

  // Tillbaka från Fortnox
  "Fortnox är kopplat. Godkända fakturor kan nu skickas direkt dit.": "Fortnox is connected. Approved invoices can now be sent straight there.",
  "Kopplingen till Fortnox avbröts. Inget har sparats.": "Connecting to Fortnox was cancelled. Nothing was saved.",
  "Företaget saknar licens i Fortnox för kopplingen (fakturering eller integrationen). Kontakta Fortnox.":
    "The company is missing a Fortnox licence for the connection (invoicing or the integration). Contact Fortnox.",
  "Bara admin kan koppla Fortnox.": "Only admins can connect Fortnox.",
  "Fortnox är inte uppsatt än (nycklar saknas i miljövariablerna).": "Fortnox isn't set up yet (keys are missing from the environment variables).",
  "Något gick fel vid kopplingen till Fortnox. Försök igen.": "Something went wrong connecting to Fortnox. Try again.",

  // Panelen
  "Fortnox ej kopplat": "Fortnox not connected",
  "Fortnox behöver kopplas igen": "Fortnox needs reconnecting",
  "Fortnox kopplat": "Fortnox connected",
  "Fortnox är inte uppsatt än": "Fortnox isn't set up yet",
  "Det behövs en integration i Fortnox Developer Portal. Be den som sköter Hilltop att lägga in nycklarna.":
    "An integration in the Fortnox Developer Portal is needed. Ask whoever runs Hilltop to add the keys.",
  "Skapa en integration i Fortnox Developer Portal och slå på Service account.": "Create an integration in the Fortnox Developer Portal and turn on Service account.",
  "Lägg till adressen nedan som Redirect URI.": "Add the address below as the Redirect URI.",
  "Lägg in FORTNOX_CLIENT_ID och FORTNOX_CLIENT_SECRET i miljövariablerna och starta om.": "Add FORTNOX_CLIENT_ID and FORTNOX_CLIENT_SECRET to the environment variables and restart.",
  Kopplat: "Connected",
  "Kopplat {date} av {name}": "Connected {date} by {name}",
  "Fortnox godtar inte längre kopplingen (den gäller i 45 dagar utan användning). Koppla igen.":
    "Fortnox no longer accepts the connection (it lasts 45 days without use). Reconnect.",
  "Inte kopplat": "Not connected",
  "Koppla en gång för hela företaget. Du loggar in i Fortnox och godkänner kopplingen (kräver att du är systemadministratör där).":
    "Connect once for the whole company. You sign in to Fortnox and approve the connection (you need to be a system administrator there).",
  "Koppla igen": "Reconnect",
  "Koppla Fortnox": "Connect Fortnox",
  "Koppla från för alla?": "Disconnect for everyone?",
  "Så skickas fakturorna": "How invoices are sent",
  "Godkända fakturor skapas i Fortnox som ej bokförda. Där bokför och skickar ni dem till kunden som vanligt.":
    "Approved invoices are created in Fortnox as unbooked. Book them and send them to the customer there as usual.",
  "Kunden väljs med Fortnox kundnummer, som sätts i kundens faktureringsuppgifter.": "The customer is chosen by the Fortnox customer number, set in the customer's billing details.",
  "Period, rader, referenser, betalningsvillkor och fakturatext följer med. Vår referens blir kundens projektledare.":
    "Period, rows, references, payment terms and invoice text are included. Our reference is the customer's project manager.",
  "En faktura skapas aldrig två gånger – Hilltop kollar först om den redan finns i Fortnox.": "An invoice is never created twice – Hilltop first checks whether it already exists in Fortnox.",
  "Artikel för timmar": "Article for hours",
  "Valfritt. Artikelnumret i Fortnox som tidsraderna bokförs på (t.ex. Konsulttimme). Tomt = Fortnox standardkonto för försäljning.":
    "Optional. The Fortnox article number the time rows are booked on (e.g. Consulting hour). Empty = Fortnox's default sales account.",
  "t.ex. 1": "e.g. 1",
  "Redirect URI": "Redirect URI",

  // Kundnummer
  "Sök i Fortnox": "Search Fortnox",
  "Kundnumret finns inte i Fortnox": "The customer number doesn't exist in Fortnox",
  "Kundens namn eller nummer": "Customer name or number",
  "Sök kund i Fortnox": "Search customer in Fortnox",
  "Inga kunder i Fortnox matchar.": "No customers in Fortnox match.",
  Inaktiv: "Inactive",

  // Fel
  "Bara admin kan ändra Fortnox-kopplingen.": "Only admins can change the Fortnox connection.",
  "Fortnox är inte uppsatt än.": "Fortnox isn't set up yet.",
  "Koppla Fortnox först.": "Connect Fortnox first.",
  "Fortnox-kopplingen har gått ut – koppla Fortnox igen": "The Fortnox connection has expired – reconnect Fortnox",
  Faktura: "Invoice",
  "Fakturan är inte godkänd": "The invoice isn't approved",
  "Fakturan skickas redan eller är inte godkänd": "The invoice is already being sent or isn't approved",
  "Du har inte behörighet.": "You don't have permission.",
  "Artikeln finns inte i Fortnox – kontrollera artikelnumret": "The article doesn't exist in Fortnox – check the article number",
  "Fakturan skickas till Fortnox just nu": "The invoice is being sent to Fortnox right now",
  "Kunden finns inte i Fortnox – kontrollera kundnumret": "The customer doesn't exist in Fortnox – check the customer number",
  "Artikeln finns inte i Fortnox – kontrollera artikelnumret under Fortnox-inställningarna":
    "The article doesn't exist in Fortnox – check the article number in the Fortnox settings",
  "Företaget saknar Fortnox-licens för fakturering": "The company has no Fortnox licence for invoicing",
  "Kopplingen saknar behörighet – koppla Fortnox igen": "The connection lacks permission – reconnect Fortnox",
  "Fortnox API-licens saknas": "Fortnox API licence missing",
  "Fortnox-kopplingen kunde inte läsas": "The Fortnox connection could not be read",
  "Fortnox skickade inga nycklar": "Fortnox sent no keys",
  "Kopplingen kunde inte sparas": "The connection could not be saved",
  "Fortnox är inte uppsatt": "Fortnox isn't set up",
  "Fortnox är inte kopplat": "Fortnox isn't connected",
  "Fortnox svarar inte just nu – försök igen om en stund": "Fortnox isn't responding right now – try again in a while",
  "Fortnox tar emot för många anrop just nu – försök igen om en stund": "Fortnox is receiving too many requests right now – try again in a while",
  "Fortnox skickade inget fakturanummer": "Fortnox returned no invoice number",
  "Fortnox svarade med ett fel": "Fortnox returned an error",
  "Kunderna kunde inte hämtas från Fortnox.": "Customers could not be fetched from Fortnox.",
  "Kunden kunde inte hämtas från Fortnox.": "The customer could not be fetched from Fortnox.",
  "Artikeln kunde inte kontrolleras i Fortnox.": "The article could not be checked in Fortnox.",
  "Fortnox kunde inte kopplas från.": "Fortnox could not be disconnected.",
};
