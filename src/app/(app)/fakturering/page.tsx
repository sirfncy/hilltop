import { Placeholder } from "@/components/Placeholder";

export const metadata = { title: "Fakturering · Hilltop" };

export default function Page() {
  return (
    <Placeholder
      title="Fakturering"
      description="Underlag för fakturering per kund och projekt."
      ideas={[
        "Fakturerbar tid per period",
        "Status: utkast, skickad, betald",
        "Skapa faktura i Severa",
      ]}
    />
  );
}
