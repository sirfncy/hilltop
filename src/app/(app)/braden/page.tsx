import { Placeholder } from "@/components/Placeholder";

export const metadata = { title: "Bräden · Workhub" };

export default function Page() {
  return (
    <Placeholder
      title="Bräden"
      description="Kanban-bräden per projekt, synkade med Jira."
      ideas={[
        "Kolumner mappade mot Jira-statusar",
        "Drag-and-drop",
        "Filtrera per person",
      ]}
    />
  );
}
