-- Migration to add dashboard_config to profiles

ALTER TABLE public.profiles
ADD COLUMN dashboard_config JSONB DEFAULT NULL;
