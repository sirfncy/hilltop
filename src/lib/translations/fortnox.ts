/** Engelska översättningar (Fortnox-kopplingen). Nyckel = svensk text exakt som i koden. Slås ihop i src/lib/translations/en.ts. */
export const fortnox: Record<string, string> = {
  // Skicka (Godkända och fakturan)
  "{name} skapades i Fortnox som faktura {nr}.": "{name} was created in Fortnox as invoice {nr}.",
  "{n} fakturor skapades i Fortnox (nr {nrs}).": "{n} invoices were created in Fortnox (no. {nrs}).",
  "En faktura kunde inte skickas": "One invoice could not be sent",
  "{n} fakturor kunde inte skickas": "{n} invoices could not be sent",
  "Skickas till Fortnox…": "Sending to Fortnox…",
  "Gick inte att skicka": "Could not be sent",
  "{n} saknar Fortnox kundnummer": "{n} missing a Fortnox customer number",
  "För fakturor som redan har skapats i Fortnox på annat sätt": "For invoices already created in Fortnox some other way",
  "För en faktura som redan har skapats i Fortnox på annat sätt": "For an invoice already created in Fortnox some other way",
  "Skicka {n} till Fortnox": "Send {n} to Fortnox",
  "Fakturan skapades i Fortnox som faktura {nr}.": "The invoice was created in Fortnox as invoice {nr}.",
  "Skickas…": "Sending…",
  "Fakturan kunde inte skickas till Fortnox": "The invoice could not be sent to Fortnox",
  "Okänt fel": "Unknown error",

  // Tillbaka från Fortnox
  "Fortnox är kopplat. Godkända fakturor kan nu skickas direkt dit.": "Fortnox is connected. Approved invoices can now be sent straight there.",
  "Kopplingen till Fortnox avbröts. Inget har sparats.": "Connecting to Fortnox was cancelled. Nothing was saved.",
  "Företaget saknar licens i Fortnox för kopplingen (fakturering eller integrationen). Kontakta Fortnox.":
    "The company is missing a Fortnox licence for the connection (invoicing or the integration). Contact Fortnox.",
  "Bara admin kan koppla Fortnox.": "Only admins can connect Fortnox.",
  "Fortnox är inte uppsatt än (nycklar saknas i miljövariablerna).": "Fortnox isn't set up yet (keys are missing from the environment variables).",
  "Något gick fel vid kopplingen till Fortnox. Försök igen.": "Something went wrong connecting to Fortnox. Try again.",

  // Panelen
  "Fortnox är inte uppsatt än": "Fortnox isn't set up yet",
  Kopplat: "Connected",
  "Inte kopplat": "Not connected",
  "Koppla igen": "Reconnect",
  "Koppla Fortnox": "Connect Fortnox",
  "Artikel för timmar": "Article for hours",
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
  "Fakturan finns redan i Fortnox med ett annat belopp. Makulera den där eller öppna fakturan här och rätta den.":
    "The invoice already exists in Fortnox with a different amount. Cancel it there, or open the invoice here and correct it.",
};
