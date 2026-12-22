"use client";

import { useT } from "@/components/LocaleProvider";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Camera, Loader2 } from "lucide-react";
import { setProjectIcon } from "@/app/(app)/kunder/actions";
import { IMAGE_MAX_SOURCE_MB, uploadAvatarImage } from "@/lib/imageCrop";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { ImageCropDialog } from "./ImageCropDialog";
import { safeAction } from "@/lib/safeAction";
const SIZE = { sm: "size-7 text-xs", md: "size-5 text-[10px]", lg: "size-11 text-base" } as const;

/** Rund projektikon: bilden, eller projektets första bokstav om det inte finns någon. */
export function ProjectIcon({ name, src, size = "sm" }: { name: string; src?: string | null; size?: keyof typeof SIZE }) {
  const dims = SIZE[size];
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element -- bild från Supabase Storage
    return <img src={src} alt="" className={`shrink-0 rounded-full bg-surface object-cover ring-1 ring-ink/10 ${dims}`} />;
  }
  return (
    <span aria-hidden className={`grid shrink-0 place-items-center rounded-full bg-surface font-medium text-ink-2 ring-1 ring-line ${dims}`}>
      {name.trim().slice(0, 1).toUpperCase() || "?"}
    </span>
  );
}

/** Projektikonen inne på projektet: klicka för att byta bild. Man beskär själv; bilden krymps och sparas som liten WebP i Storage (avatars/<ditt id>/…). */
export function ProjectIconUpload({ projectId, userId, name, src }: { projectId: string; userId: string; name: string; src?: string | null }) {
  const tr = useT();
  const picker = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Demoläge: visa den beskurna bilden lokalt i stället för att spara
  const [preview, setPreview] = useState<string | null>(null);
  const router = useRouter();

  function pick(f: File) {
    if (!f.type.startsWith("image/")) return setError(tr("Välj en bild."));
    if (f.size > IMAGE_MAX_SOURCE_MB * 1024 * 1024) return setError(tr("Bilden får vara högst {mb} MB.", { mb: IMAGE_MAX_SOURCE_MB }));
    setError(null);
    setFile(f);
  }

  async function save(blob: Blob, ext: string) {
    if (!isSupabaseConfigured) {
      if (preview) URL.revokeObjectURL(preview);
      setPreview(URL.createObjectURL(blob));
      setFile(null);
      return;
    }
    setBusy(true);
    setFile(null);
    const url = await uploadAvatarImage(userId, `projekt-${projectId}-${crypto.randomUUID()}`, blob, ext);
    if (!url) {
      setBusy(false);
      return setError(tr("Bilden kunde inte laddas upp."));
    }
    const res = await safeAction(setProjectIcon(projectId, url));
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
        <ProjectIcon name={name} src={preview ?? src} size="lg" />
        <span className="absolute inset-0 grid place-items-center rounded-full bg-scrim/40 text-on-scrim opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Camera size={14} />}
        </span>
      </button>
      <input
        ref={picker}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          if (e.target.files?.[0]) pick(e.target.files[0]);
          e.target.value = "";
        }}
      />
      {file && <ImageCropDialog file={file} title={tr("Beskär ikon")} logo onCancel={() => setFile(null)} onSave={save} />}
      {error && <span role="alert" className="absolute left-0 top-full mt-1 whitespace-nowrap text-xs text-alert">{error}</span>}
    </span>
  );
}
