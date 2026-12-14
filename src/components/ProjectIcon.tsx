"use client";

import { useT } from "@/components/LocaleProvider";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Camera, Loader2 } from "lucide-react";
import { setProjectIcon } from "@/app/(app)/projekt/actions";

const MAX_MB = 5;
const SIZE = { sm: "size-7 text-xs", md: "size-5 text-[10px]", lg: "size-11 text-base" } as const;

/** Rund projektikon: bilden, eller projektets första bokstav om det inte finns någon. */
export function ProjectIcon({ name, src, size = "sm" }: { name: string; src?: string | null; size?: keyof typeof SIZE }) {
  const dims = SIZE[size];
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element -- bild från Supabase Storage
    return <img src={src} alt="" className={`shrink-0 rounded-full object-cover ring-1 ring-ink/10 ${dims}`} />;
  }
  return (
    <span aria-hidden className={`grid shrink-0 place-items-center rounded-full bg-surface font-medium text-ink-2 ring-1 ring-line ${dims}`}>
      {name.trim().slice(0, 1).toUpperCase() || "?"}
    </span>
  );
}

/** Projektikonen inne på projektet: klicka för att byta bild. Laddas upp till Storage (avatars/<ditt id>/…). */
export function ProjectIconUpload({ projectId, userId, name, src }: { projectId: string; userId: string; name: string; src?: string | null }) {
  const tr = useT();
  const picker = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  async function upload(file: File) {
    if (!file.type.startsWith("image/")) return setError(tr("Välj en bild."));
    if (file.size > MAX_MB * 1024 * 1024) return setError(tr("Bilden får vara högst {mb} MB.", { mb: MAX_MB }));
    setBusy(true);
    setError(null);
    // Databasbiblioteket laddas först när något faktiskt laddas upp, så att det inte följer med varje sida
    const { createClient } = await import("@/lib/supabase/client");
    const supabase = createClient();
    const ext = file.name.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
    const path = `${userId}/projekt-${projectId}-${crypto.randomUUID()}.${ext}`;
    const { error: upErr } = await supabase.storage.from("avatars").upload(path, file, { contentType: file.type, upsert: false });
    if (upErr) {
      setBusy(false);
      return setError(tr("Bilden kunde inte laddas upp."));
    }
    const url = supabase.storage.from("avatars").getPublicUrl(path).data.publicUrl;
    const res = await setProjectIcon(projectId, url);
    setBusy(false);
    if (res.error) return setError(res.error);
    router.refresh();
  }

  return (
    <span className="relative inline-flex shrink-0 flex-col items-start">
      <button
        type="button"
        onClick={() => picker.current?.click()}
        aria-label={tr("Byt ikon för {name}", { name })}
        title={tr("Byt ikon")}
        className="group relative grid place-items-center overflow-hidden rounded-full"
      >
        <ProjectIcon name={name} src={src} size="lg" />
        <span className="absolute inset-0 grid place-items-center rounded-full bg-scrim/40 text-on-scrim opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Camera size={14} />}
        </span>
      </button>
      <input ref={picker} type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
      {error && <span role="alert" className="absolute left-0 top-full mt-1 whitespace-nowrap text-xs text-alert">{error}</span>}
    </span>
  );
}
