"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Camera, Loader2 } from "lucide-react";
import { setAvatarUrl } from "@/lib/actions/users";
import { Avatar } from "./AssigneeMenu";
import { useT } from "./LocaleProvider";

const MAX_MB = 5;

/** Profilbild som går att klicka på för att byta. Laddas upp till Supabase Storage (avatars/<användar-id>/…). */
export function AvatarUpload({ userId, name, src, size = "md" }: { userId: string; name: string | null; src?: string | null; size?: "md" | "lg" | "xl" }) {
  const picker = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const tr = useT();

  async function upload(file: File) {
    if (!file.type.startsWith("image/")) return setError(tr("Välj en bild."));
    if (file.size > MAX_MB * 1024 * 1024) return setError(tr("Bilden får vara högst {n} MB.", { n: MAX_MB }));
    setBusy(true);
    setError(null);
    // Databasbiblioteket laddas först när något faktiskt laddas upp, så att det inte följer med varje sida
    const { createClient } = await import("@/lib/supabase/client");
    const supabase = createClient();
    const ext = file.name.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
    const path = `${userId}/${crypto.randomUUID()}.${ext}`;
    const { error: upErr } = await supabase.storage.from("avatars").upload(path, file, { contentType: file.type, upsert: false });
    if (upErr) {
      setBusy(false);
      return setError(tr("Bilden kunde inte laddas upp."));
    }
    const url = supabase.storage.from("avatars").getPublicUrl(path).data.publicUrl;
    const res = await setAvatarUrl(userId, url);
    setBusy(false);
    if (res.error) return setError(res.error);
    router.refresh();
  }

  const dims = size === "xl" ? "size-24" : size === "lg" ? "size-14" : "size-9";
  const initialsText = size === "xl" ? "[&>*]:!text-2xl" : "";
  return (
    <span className="inline-flex flex-col items-start">
      <button
        type="button"
        onClick={() => picker.current?.click()}
        aria-label={tr("Byt profilbild för {name}", { name: name ?? tr("användaren") })}
        title={tr("Byt profilbild")}
        className={`group relative grid ${dims} shrink-0 place-items-center overflow-hidden rounded-full ring-1 ring-ink/10`}
      >
        <span className={`${dims} [&>*]:!size-full ${initialsText}`}>
          <Avatar name={name ?? "?"} src={src} size="md" />
        </span>
        <span className="absolute inset-0 grid place-items-center bg-scrim/40 text-on-scrim opacity-0 transition-opacity group-hover:opacity-100">
          {busy ? <Loader2 size={size === "xl" ? 20 : 14} className="animate-spin" /> : <Camera size={size === "xl" ? 20 : 14} />}
        </span>
      </button>
      <input ref={picker} type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
      {error && <span role="alert" className="mt-1 text-xs text-alert">{error}</span>}
    </span>
  );
}
