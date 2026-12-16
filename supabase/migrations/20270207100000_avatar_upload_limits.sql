-- Profilbilder och projektikoner beskärs och komprimeras i webbläsaren (256×256 WebP, oftast 5–20 kB).
-- Storage stoppar nu allt som är större än 512 kB eller inte är en bild, även om någon går runt appen.
-- Befintliga bilder påverkas inte. Skrivrättigheter (RLS) för bucketen finns redan i workflow_pack.
update storage.buckets
set file_size_limit = 524288,
    allowed_mime_types = array['image/webp', 'image/jpeg', 'image/png', 'image/avif']
where id = 'avatars';
