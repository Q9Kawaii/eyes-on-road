alter table public.events drop constraint if exists events_type_check;
alter table public.events add constraint events_type_check check (type in ('EYES_CLOSED','MICROSLEEP','FATIGUE','YAWN','HEAD_NOD','LOOK_AWAY','PHONE_USE','NO_FACE','CAMERA_BLOCKED','LOW_LIGHT','TAMPER_APP_HIDDEN','CAMERA_LOST','DEVICE_REMOVED'));
