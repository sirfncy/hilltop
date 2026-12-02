import { Placeholder } from "@/components/Placeholder";

export const metadata = { title: "Allokering · Hilltop" };

export default function Page() {
  return (
    <Placeholder
      title="Allokering"
      description="Vem jobbar med vad, vecka för vecka."
      ideas={[
        "Kapacitet vs. bokade timmar per person",
        "Över-/underbeläggning markerad",
        "Planera timmar per projekt och vecka",
      ]}
    />
  );
}
