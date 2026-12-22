"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Camera, Loader2 } from "lucide-react";
import { setAvatarUrl } from "@/lib/actions/users";
import { IMAGE_MAX_SOURCE_MB, uploadAvatarImage } from "@/lib/imageCrop";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { Avatar } from "./AssigneeMenu";
import { ImageCropDialog } from "./ImageCropDialog";
import { useT } from "./LocaleProvider";
import { safeAction } from "@/lib/safeAction";

/** Profilbild som går att klicka på för att byta. Man beskär själv; bilden krymps och sparas som liten WebP i Supabase Storage (avatars/<användar-id>/…). */
export function AvatarUpload({ userId, name, src, size = "md" }: { userId: string; name: string | null; src?: string | null; size?: "md" | "lg" | "xl" }) {
  const picker = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Demoläge: visa den beskurna bilden lokalt i stället för att spara
  const [preview, setPreview] = useState<string | null>(null);
  const router = useRouter();
  const tr = useT();

  function pick(f: File) {
    if (!f.type.startsWith("image/")) return setError(tr("Välj en bild."));
    if (f.size > IMAGE_MAX_SOURCE_MB * 1024 * 1024) return setError(tr("Bilden får vara högst {n} MB.", { n: IMAGE_MAX_SOURCE_MB }));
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
    const url = await uploadAvatarImage(userId, crypto.randomUUID(), blob, ext);
    if (!url) {
      setBusy(false);
      return setError(tr("Bilden kunde inte laddas upp."));
    }
    const res = await safeAction(setAvatarUrl(userId, url));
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
          <Avatar name={name ?? "?"} src={preview ?? src} size="md" />
        </span>
        <span className="absolute inset-0 grid place-items-center bg-scrim/40 text-on-scrim opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
          {busy ? <Loader2 size={size === "xl" ? 20 : 14} className="animate-spin" /> : <Camera size={size === "xl" ? 20 : 14} />}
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
      {file && <ImageCropDialog file={file} title={tr("Beskär profilbild")} onCancel={() => setFile(null)} onSave={save} />}
      {error && <span role="alert" className="mt-1 text-xs text-alert">{error}</span>}
    </span>
  );
}
