import { Placeholder } from "@/components/Placeholder";

export const metadata = { title: "Statistik & rapporter · Workhub" };

export default function Page() {
  return (
    <Placeholder
      title="Statistik & rapporter"
      description="Nyckeltal för byrån."
      ideas={[
        "Debiteringsgrad per person",
        "Lönsamhet per projekt och kund",
        "Export till Excel/PDF",
      ]}
    />
  );
}
