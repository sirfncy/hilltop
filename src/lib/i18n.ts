export type Locale = "sv" | "en";
export const LOCALES: { key: Locale; label: string }[] = [
  { key: "sv", label: "Svenska" },
  { key: "en", label: "English" },
];

/**
 * Engelska översättningar. Nyckeln är den svenska texten – saknas den visas svenska.
 * Lägg till fler rader här för att översätta fler delar av appen.
 */
const en: Record<string, string> = {
  // Meny
  Inbox: "Inbox",
  "Mitt arbete": "My work",
  "Anteckningar": "Notes",
  Veckoplan: "Week plan",
  Projekt: "Projects",
  Bräden: "Boards",
  Allokering: "Allocation",
  Tidrapportering: "Time tracking",
  Fakturering: "Invoicing",
  Support: "Support",
  "Statistik & rapporter": "Statistics & reports",
  Användare: "Users",
  Inställningar: "Settings",
  "Min profil": "My profile",
  "Logga ut": "Log out",
  "Demoläge – ingen inloggning.": "Demo mode – no login.",
  "Kommer snart": "Coming soon",
  "(kommer snart)": "(coming soon)",
  "Öppna menyn": "Open menu",
  "Stäng menyn": "Close menu",
  // Inställningar
  Integrationer: "Integrations",
  Notiser: "Notifications",
  Design: "Design",
  Profilbild: "Profile picture",
  Namn: "Name",
  Språk: "Language",
  Profilinställningar: "Profile settings",
  Spara: "Save",
  "Sparar…": "Saving…",
  Sparat: "Saved",
  "Notiser i Hilltop": "Notifications in Hilltop",
  "Ny kommentar": "New comment",
  "Nya kommentarer": "New comments",
  "På ärenden du är tilldelad, skapat eller kommenterat": "On tasks you are assigned to, created or commented on",
  "Mejl": "Email",
  "Få notiser som mejl": "Get notifications by email",
  "Skickas till din mejladress i Hilltop": "Sent to your email address in Hilltop",
  Påminnelser: "Reminders",
  "Kräver koppling till Claude": "Requires a connection to Claude",
  "Bara för admin": "Admin only",
  "Tilldelad ett ärende": "Assigned a task",
  "När någon ger dig ett ärende": "When someone gives you a task",
  "Nämnd med @": "Mentioned with @",
  "I kommentarer och beskrivningar": "In comments and descriptions",
  "Deadline idag": "Deadline today",
  "På morgonen den dag ett av dina ärenden ska vara klart": "In the morning on the day one of your tasks is due",
  "Ärenden från Claude": "Tasks from Claude",
  "När Claude skapat ett ärende från mejl eller Slack": "When Claude has created a task from email or Slack",
  "Tid att godkänna": "Time to approve",
  "När det finns tidsförslag som väntar på dig": "When there are time suggestions waiting for you",
  "Beslut om ledighet": "Decision on leave",
  "När din ansökan godkänns eller nekas": "When your request is approved or denied",
  "Ansökningar om ledighet": "Leave requests",
  "Admin: när någon ansöker om ledighet eller anmäler sjukdom": "Admin: when someone requests leave or reports sick",
  "Borttagen ledighet": "Removed leave",
  "Admin: när någon tar bort sin ledighet": "Admin: when someone removes their leave",
  "Klicka på bilden för att välja en ny. JPG eller PNG, högst 5 MB.": "Click the picture to choose a new one. JPG or PNG, max 5 MB.",
  "I demoläget går det inte att byta bild.": "You can't change the picture in demo mode.",
  // Admin-inställningar
  "Bokföring och ekonomi – kopplas ihop med Hilltop.": "Accounting and finance – connected to Hilltop.",
  "Globala integrationer": "Global integrations",
  Kopplad: "Connected",
  "Kommer snart – kopplingen är inte byggd än": "Coming soon – the connection isn't built yet",
  "Bara admin kan se inställningarna.": "Only admins can see these settings.",
};

export function t(locale: Locale, text: string): string {
  return locale === "en" ? (en[text] ?? text) : text;
}
