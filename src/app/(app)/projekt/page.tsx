import { Placeholder } from "@/components/Placeholder";

export const metadata = { title: "Projekt · Hilltop" };

export default function Page() {
  return (
    <Placeholder
      title="Projekt"
      description="Alla projekt med koppling till Jira-projekt och Severa-case."
      ideas={[
        "Budget vs. utfall (timmar och kr)",
        "Projektmedlemmar och roller",
        "Länk till Jira-board och Severa",
      ]}
    />
  );
}
