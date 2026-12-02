"use server";

import { revalidatePath } from "next/cache";
import { createMeeting } from "@/lib/google";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export type MeetingInput = {
  title: string;
  date: string; // YYYY-MM-DD
  start: string; // HH:MM
  end: string; // HH:MM
  attendees: string[];
  description: string;
  online: boolean;
  location: string;
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Svensk lokal tid → ISO med rätt tidszon (sommar/vintertid). */
function stockholmISO(date: string, time: string) {
  const guess = new Date(`${date}T${time}:00Z`);
  const local = new Date(guess.toLocaleString("en-US", { timeZone: "Europe/Stockholm" }));
  const utc = new Date(guess.toLocaleString("en-US", { timeZone: "UTC" }));
  return new Date(guess.getTime() - (local.getTime() - utc.getTime())).toISOString();
}

/** Skapar mötet i Google Kalender och skickar inbjudan. Digitalt = Google Meet-länk. */
export async function sendMeetingInvite(input: MeetingInput): Promise<{ error?: string; meet?: string; link?: string }> {
  if (!input.title.trim()) return { error: "Ge mötet en titel." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) || !/^\d{2}:\d{2}$/.test(input.start) || !/^\d{2}:\d{2}$/.test(input.end)) {
    return { error: "Välj dag och tid." };
  }
  if (input.end <= input.start) return { error: "Mötet måste sluta efter att det börjar." };
  const attendees = [...new Set(input.attendees.map((a) => a.trim().toLowerCase()).filter(Boolean))];
  const bad = attendees.find((a) => !EMAIL.test(a));
  if (bad) return { error: `”${bad}” är ingen e-postadress.` };
  if (attendees.length === 0) return { error: "Lägg till minst en deltagare." };
  if (!isSupabaseConfigured) return { error: "Demoläge – inga möten skickas." };

  const res = await createMeeting({
    title: input.title.trim(),
    start: stockholmISO(input.date, input.start),
    end: stockholmISO(input.date, input.end),
    attendees,
    description: input.description.trim(),
    location: input.location.trim(),
    online: input.online,
  });
  if (!res.error) revalidatePath("/veckoplan");
  return res;
}
