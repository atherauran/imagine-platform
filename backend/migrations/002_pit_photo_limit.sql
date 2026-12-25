alter table public.photos
  drop constraint photos_jpeg_check,
  add constraint photos_jpeg_check check(octet_length(jpeg) between 4 and 524288);
