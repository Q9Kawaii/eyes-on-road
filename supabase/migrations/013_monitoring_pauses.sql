-- MONITORING_PAUSED: a stretch of a trip without detection (app in the background, a possible call, the camera or
-- the detector not responding), stored when detection comes back by itself or the trip ends. Its metrics say why
-- and which recovery steps the app took.
-- APP_UNFOCUSED: the app stayed on screen but lost focus for a few seconds, for example to a call banner or the
-- notification shade.
alter table public.events drop constraint if exists events_type_check;
alter table public.events add constraint events_type_check check (type in ('EYES_CLOSED','MICROSLEEP','FATIGUE','YAWN','HEAD_NOD','LOOK_AWAY','PHONE_USE','NO_FACE','CAMERA_BLOCKED','LOW_LIGHT','TAMPER_APP_HIDDEN','CAMERA_LOST','DEVICE_REMOVED','LOOKING_AT_PHONE','OFFLINE','PHONE_CALL','APP_CLOSED','MONITORING_PAUSED','APP_UNFOCUSED'));
