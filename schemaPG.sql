CREATE TABLE IF NOT EXISTS public.classification_analytics
(
    classification_analytics_id integer NOT NULL DEFAULT nextval('classification_analytics_classification_analytics_id_seq'::regclass),
    date_hour timestamp without time zone,
    classification_type text COLLATE pg_catalog."default",
    total_count integer,
    total_confidence real,
    average_confidence real,
    fallback_count integer,
    created_at timestamp without time zone,
    updated_at timestamp without time zone,
    CONSTRAINT classification_analytics_pkey PRIMARY KEY (classification_analytics_id)
)