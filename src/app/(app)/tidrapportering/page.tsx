import { Placeholder } from "@/components/Placeholder";

export const metadata = { title: "Tidrapportering · Hilltop" };

export default function Page() {
  return (
    <Placeholder
      title="Tidrapportering"
      description="Rapportera tid – skickas vidare till Severa."
      ideas={[
        "Veckovy med timmar per projekt",
        "Förslag från Veckoplan och Jira-worklogs",
        "Synkstatus mot Severa",
      ]}
    />
  );
}
