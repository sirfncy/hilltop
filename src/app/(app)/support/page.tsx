import { Placeholder } from "@/components/Placeholder";

export const metadata = { title: "Support · Hilltop" };

export default function Page() {
  return (
    <Placeholder
      title="Support"
      description="Supportärenden från kunder."
      ideas={[
        "Ärenden kopplade till Jira Service Management",
        "Prioritet och SLA",
        "Koppla tid till ärendet",
      ]}
    />
  );
}
