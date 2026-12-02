import { Placeholder } from "@/components/Placeholder";

export const metadata = { title: "Mitt arbete · Hilltop" };

export default function Page() {
  return (
    <Placeholder
      title="Mitt arbete"
      description="Mina tasks över alla projekt."
      ideas={[
        "Filtrera på projekt, status och deadline",
        "Synk med Jira-status",
        "Snabb tidrapport direkt från en task",
      ]}
    />
  );
}
