-- Profilbilder och projektikoner beskärs och komprimeras i webbläsaren (512×512 WebP, oftast 20–80 kB).
-- Storage stoppar nu allt som är större än 1 MB eller inte är en bild, även om någon går runt appen.
-- Befintliga bilder påverkas inte. Skrivrättigheter (RLS) för bucketen finns redan i workflow_pack.
update storage.buckets
set file_size_limit = 1048576,
    allowed_mime_types = array['image/webp', 'image/jpeg', 'image/png', 'image/avif']
where id = 'avatars';
