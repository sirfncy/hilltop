import { Placeholder } from "@/components/Placeholder";

export const metadata = { title: "Inbox · Workhub" };

export default function Page() {
  return (
    <Placeholder
      title="Inbox"
      description="Allt nytt som behöver sorteras: Jira-ärenden, mejl och förfrågningar."
      ideas={[
        "Nya Jira-ärenden tilldelade mig",
        "Flaggade mejl från Gmail",
        "Dra till Veckoplan för att planera",
      ]}
    />
  );
}
