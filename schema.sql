-- Table: public.classification_analytics

-- DROP TABLE IF EXISTS public.classification_analytics;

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

TABLESPACE pg_default;

ALTER TABLE IF EXISTS public.classification_analytics
    OWNER to neuralninjasteam;-- Table: public.popular_questions

-- DROP TABLE IF EXISTS public.popular_questions;

CREATE TABLE IF NOT EXISTS public.popular_questions
(
    question_id integer NOT NULL DEFAULT nextval('popular_questions_question_id_seq'::regclass),
    question_text text COLLATE pg_catalog."default",
    response_text text COLLATE pg_catalog."default",
    ask_count integer DEFAULT 1,
    categories text[] COLLATE pg_catalog."default",
    regulation_parts text[] COLLATE pg_catalog."default",
    first_asked_at timestamp without time zone,
    last_asked_at timestamp without time zone,
    normalized_question text COLLATE pg_catalog."default",
    most_common_classification text COLLATE pg_catalog."default",
    average_classification_confidence real,
    CONSTRAINT popular_questions_pkey PRIMARY KEY (question_id)
)

TABLESPACE pg_default;

ALTER TABLE IF EXISTS public.popular_questions
    OWNER to neuralninjasteam;-- Table: public.rawscrapeddata

-- DROP TABLE IF EXISTS public.rawscrapeddata;

CREATE TABLE IF NOT EXISTS public.rawscrapeddata
(
    rawscrapeddata_id integer NOT NULL DEFAULT nextval('rawscrapeddata_rawscrapeddata_id_seq'::regclass),
    source_url character varying(2048) COLLATE pg_catalog."default" NOT NULL,
    page_title character varying(512) COLLATE pg_catalog."default" NOT NULL,
    raw_content text COLLATE pg_catalog."default" NOT NULL,
    content_length integer,
    scraping_method character varying(50) COLLATE pg_catalog."default",
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    metadata_json jsonb,
    CONSTRAINT rawscrapeddata_pkey PRIMARY KEY (rawscrapeddata_id),
    CONSTRAINT rawscrapeddata_source_url_key UNIQUE (source_url)
)

TABLESPACE pg_default;

ALTER TABLE IF EXISTS public.rawscrapeddata
    OWNER to neuralninjasteam;
-- Index: idx_rawscrapeddata_created_at

-- DROP INDEX IF EXISTS public.idx_rawscrapeddata_created_at;

CREATE INDEX IF NOT EXISTS idx_rawscrapeddata_created_at
    ON public.rawscrapeddata USING btree
    (created_at ASC NULLS LAST)
    TABLESPACE pg_default;
-- Index: idx_rawscrapeddata_source_url

-- DROP INDEX IF EXISTS public.idx_rawscrapeddata_source_url;

CREATE INDEX IF NOT EXISTS idx_rawscrapeddata_source_url
    ON public.rawscrapeddata USING btree
    (source_url COLLATE pg_catalog."default" ASC NULLS LAST)
    TABLESPACE pg_default;-- Table: public.classification_analytics

-- DROP TABLE IF EXISTS public.classification_analytics;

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

TABLESPACE pg_default;

ALTER TABLE IF EXISTS public.classification_analytics
    OWNER to neuralninjasteam;-- Table: public.popular_questions

-- DROP TABLE IF EXISTS public.popular_questions;

CREATE TABLE IF NOT EXISTS public.popular_questions
(
    question_id integer NOT NULL DEFAULT nextval('popular_questions_question_id_seq'::regclass),
    question_text text COLLATE pg_catalog."default",
    response_text text COLLATE pg_catalog."default",
    ask_count integer DEFAULT 1,
    categories text[] COLLATE pg_catalog."default",
    regulation_parts text[] COLLATE pg_catalog."default",
    first_asked_at timestamp without time zone,
    last_asked_at timestamp without time zone,
    normalized_question text COLLATE pg_catalog."default",
    most_common_classification text COLLATE pg_catalog."default",
    average_classification_confidence real,
    CONSTRAINT popular_questions_pkey PRIMARY KEY (question_id)
)

TABLESPACE pg_default;

ALTER TABLE IF EXISTS public.popular_questions
    OWNER to neuralninjasteam;-- Table: public.rawscrapeddata

-- DROP TABLE IF EXISTS public.rawscrapeddata;

CREATE TABLE IF NOT EXISTS public.rawscrapeddata
(
    rawscrapeddata_id integer NOT NULL DEFAULT nextval('rawscrapeddata_rawscrapeddata_id_seq'::regclass),
    source_url character varying(2048) COLLATE pg_catalog."default" NOT NULL,
    page_title character varying(512) COLLATE pg_catalog."default" NOT NULL,
    raw_content text COLLATE pg_catalog."default" NOT NULL,
    content_length integer,
    scraping_method character varying(50) COLLATE pg_catalog."default",
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    metadata_json jsonb,
    CONSTRAINT rawscrapeddata_pkey PRIMARY KEY (rawscrapeddata_id),
    CONSTRAINT rawscrapeddata_source_url_key UNIQUE (source_url)
)

TABLESPACE pg_default;

ALTER TABLE IF EXISTS public.rawscrapeddata
    OWNER to neuralninjasteam;
-- Index: idx_rawscrapeddata_created_at

-- DROP INDEX IF EXISTS public.idx_rawscrapeddata_created_at;

CREATE INDEX IF NOT EXISTS idx_rawscrapeddata_created_at
    ON public.rawscrapeddata USING btree
    (created_at ASC NULLS LAST)
    TABLESPACE pg_default;
-- Index: idx_rawscrapeddata_source_url

-- DROP INDEX IF EXISTS public.idx_rawscrapeddata_source_url;

CREATE INDEX IF NOT EXISTS idx_rawscrapeddata_source_url
    ON public.rawscrapeddata USING btree
    (source_url COLLATE pg_catalog."default" ASC NULLS LAST)
    TABLESPACE pg_default;-- Table: public.classification_analytics

-- DROP TABLE IF EXISTS public.classification_analytics;

CREATE TABLE IF NOT EXISTS public.classification_analytics
(
    classification_analytics_id integer NOT NULL DEFAULT nextval('classification_analytics_classification_analytics_i-- Table: public.scrapeddataembedding

-- DROP TABLE IF EXISTS public.scrapeddataembedding;

CREATE TABLE IF NOT EXISTS public.scrapeddataembedding
(
    embedding_id integer NOT NULL DEFAULT nextval('scrapeddataembedding_embedding_id_seq'::regclass),
    final_chunk_id integer,
    final_chunk_identifier character varying(50) COLLATE pg_catalog."default" NOT NULL,
    embedding vector(1536),
    embedding_model character varying(100) COLLATE pg_catalog."default" DEFAULT 'text-embedding-3-small'::character varying,
    embedding_dimensions integer DEFAULT 1536,
    source_url character varying(2048) COLLATE pg_catalog."default" NOT NULL,
    content_preview text COLLATE pg_catalog."default",
    embedding_created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    embedding_cost_estimate real,
    embedding_processing_time real,
    embedding_magnitude real,
    metadata_json jsonb,
    CONSTRAINT scrapeddataembedding_pkey PRIMARY KEY (embedding_id),
    CONSTRAINT scrapeddataembedding_final_chunk_id_key UNIQUE (final_chunk_id),
    CONSTRAINT scrapeddataembedding_final_chunk_id_fkey FOREIGN KEY (final_chunk_id)
        REFERENCES public.scrapeddatafinalchunk (final_chunk_id) MATCH SIMPLE
        ON UPDATE NO ACTION
        ON DELETE CASCADE
)

TABLESPACE pg_default;

ALTER TABLE IF EXISTS public.scrapeddataembedding
    OWNER to neuralninjasteam;
-- Index: idx_scrapeddataembedding_embedding

-- DROP INDEX IF EXISTS public.idx_scrapeddataembedding_embedding;

CREATE INDEX IF NOT EXISTS idx_scrapeddataembedding_embedding
    ON public.scrapeddataembedding USING ivfflat
    (embedding vector_cosine_ops)
    WITH (lists=100)
    TABLESPACE pg_default;
-- Index: idx_scrapeddataembedding_final_chunk_id

-- DROP INDEX IF EXISTS public.idx_scrapeddataembedding_final_chunk_id;

CREATE INDEX IF NOT EXISTS idx_scrapeddataembedding_final_chunk_id
    ON public.scrapeddataembedding USING btree
    (final_chunk_id ASC NULLS LAST)
    TABLESPACE pg_default;
-- Index: idx_scrapeddataembedding_final_chunk_identifier

-- DROP INDEX IF EXISTS public.idx_scrapeddataembedding_final_chunk_identifier;

CREATE INDEX IF NOT EXISTS idx_scrapeddataembedding_final_chunk_identifier
    ON public.scrapeddataembedding USING btree
    (final_chunk_identifier COLLATE pg_catalog."default" ASC NULLS LAST)
    TABLESPACE pg_default;
-- Index: idx_scrapeddataembedding_source_url

-- DROP INDEX IF EXISTS public.idx_scrapeddataembedding_source_url;

CREATE INDEX IF NOT EXISTS idx_scrapeddataembedding_source_url
    ON public.scrapeddataembedding USING btree
    (source_url COLLATE pg_catalog."default" ASC NULLS LAST)
    TABLESPACE pg_default;-- Table: public.scrapeddatafinalchunk

-- DROP TABLE IF EXISTS public.scrapeddatafinalchunk;

CREATE TABLE IF NOT EXISTS public.scrapeddatafinalchunk
(
    final_chunk_id integer NOT NULL DEFAULT nextval('scrapeddatafinalchunk_final_chunk_id_seq'::regclass),
    rawscrapeddata_id integer,
    final_chunk_identifier character varying(50) COLLATE pg_catalog."default" NOT NULL,
    combined_content text COLLATE pg_catalog."default" NOT NULL,
    combined_sections_info jsonb NOT NULL,
    source_initial_chunk_ids integer[] NOT NULL,
    initial_chunks_count integer NOT NULL,
    source_url character varying(2048) COLLATE pg_catalog."default" NOT NULL,
    page_title character varying(512) COLLATE pg_catalog."default" NOT NULL,
    final_chunk_index integer NOT NULL,
    total_final_chunks integer NOT NULL,
    primary_content_type character varying(50) COLLATE pg_catalog."default" NOT NULL,
    content_types_included character varying(200) COLLATE pg_catalog."default",
    has_tables boolean DEFAULT false,
    has_images boolean DEFAULT false,
    section_headers_included text COLLATE pg_catalog."default",
    final_token_count integer NOT NULL,
    final_char_count integer NOT NULL,
    final_word_count integer NOT NULL,
    content_density real,
    semantic_coherence_score real,
    content_categories_included character varying(200) COLLATE pg_catalog."default",
    regulation_parts_included character varying(200) COLLATE pg_catalog."default",
    combination_strategy character varying(50) COLLATE pg_catalog."default" DEFAULT 'size_optimization'::character varying,
    size_before_combination integer,
    size_after_combination integer,
    combination_efficiency real,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    metadata_json jsonb,
    CONSTRAINT scrapeddatafinalchunk_pkey PRIMARY KEY (final_chunk_id),
    CONSTRAINT scrapeddatafinalchunk_final_chunk_identifier_key UNIQUE (final_chunk_identifier),
    CONSTRAINT scrapeddatafinalchunk_rawscrapeddata_id_fkey FOREIGN KEY (rawscrapeddata_id)
        REFERENCES public.rawscrapeddata (rawscrapeddata_id) MATCH SIMPLE
        ON UPDATE NO ACTION
        ON DELETE CASCADE
)

TABLESPACE pg_default;

ALTER TABLE IF EXISTS public.scrapeddatafinalchunk
    OWNER to neuralninjasteam;
-- Index: idx_scrapeddatafinalchunk_combination_strategy

-- DROP INDEX IF EXISTS public.idx_scrapeddatafinalchunk_combination_strategy;

CREATE INDEX IF NOT EXISTS idx_scrapeddatafinalchunk_combination_strategy
    ON public.scrapeddatafinalchunk USING btree
    (combination_strategy COLLATE pg_catalog."default" ASC NULLS LAST)
    TABLESPACE pg_default;
-- Index: idx_scrapeddatafinalchunk_final_chunk_identifier

-- DROP INDEX IF EXISTS public.idx_scrapeddatafinalchunk_final_chunk_identifier;

CREATE INDEX IF NOT EXISTS idx_scrapeddatafinalchunk_final_chunk_identifier
    ON public.scrapeddatafinalchunk USING btree
    (final_chunk_identifier COLLATE pg_catalog."default" ASC NULLS LAST)
    TABLESPACE pg_default;
-- Index: idx_scrapeddatafinalchunk_final_token_count

-- DROP INDEX IF EXISTS public.idx_scrapeddatafinalchunk_final_token_count;

CREATE INDEX IF NOT EXISTS idx_scrapeddatafinalchunk_final_token_count
    ON public.scrapeddatafinalchunk USING btree
    (final_token_count ASC NULLS LAST)
    TABLESPACE pg_default;
-- Index: idx_scrapeddatafinalchunk_rawscrapeddata_id

-- DROP INDEX IF EXISTS public.idx_scrapeddatafinalchunk_rawscrapeddata_id;

CREATE INDEX IF NOT EXISTS idx_scrapeddatafinalchunk_rawscrapeddata_id
    ON public.scrapeddatafinalchunk USING btree
    (rawscrapeddata_id ASC NULLS LAST)
    TABLESPACE pg_default;
-- Index: idx_scrapeddatafinalchunk_source_initial_chunk_ids

-- DROP INDEX IF EXISTS public.idx_scrapeddatafinalchunk_source_initial_chunk_ids;

CREATE INDEX IF NOT EXISTS idx_scrapeddatafinalchunk_source_initial_chunk_ids
    ON public.scrapeddatafinalchunk USING gin
    (source_initial_chunk_ids)
    TABLESPACE pg_default;
-- Index: idx_scrapeddatafinalchunk_source_url

-- DROP INDEX IF EXISTS public.idx_scrapeddatafinalchunk_source_url;

CREATE INDEX IF NOT EXISTS idx_scrapeddatafinalchunk_source_url
    ON public.scrapeddatafinalchunk USING btree
    (source_url COLLATE pg_catalog."default" ASC NULLS LAST)
    TABLESPACE pg_default;-- Table: public.scrapeddatainitialchunk

-- DROP TABLE IF EXISTS public.scrapeddatainitialchunk;

CREATE TABLE IF NOT EXISTS public.scrapeddatainitialchunk
(
    initial_chunk_id integer NOT NULL DEFAULT nextval('scrapeddatainitialchunk_initial_chunk_id_seq'::regclass),
    rawscrapeddata_id integer,
    chunk_id character varying(50) COLLATE pg_catalog."default" NOT NULL,
    chunk_content text COLLATE pg_catalog."default" NOT NULL,
    section_header character varying(1024) COLLATE pg_catalog."default",
    section_level integer,
    source_url character varying(2048) COLLATE pg_catalog."default" NOT NULL,
    page_title character varying(512) COLLATE pg_catalog."default" NOT NULL,
    chunk_index integer NOT NULL,
    total_initial_chunks integer NOT NULL,
    content_type character varying(50) COLLATE pg_catalog."default" NOT NULL,
    part_number character varying(20) COLLATE pg_catalog."default",
    contains_table boolean DEFAULT false,
    contains_image boolean DEFAULT false,
    token_count integer NOT NULL,
    char_count integer NOT NULL,
    word_count integer NOT NULL,
    content_category character varying(100) COLLATE pg_catalog."default",
    regulation_part character varying(100) COLLATE pg_catalog."default",
    section_start_position integer,
    section_end_position integer,
    is_header_only boolean DEFAULT false,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    metadata_json jsonb,
    CONSTRAINT scrapeddatainitialchunk_pkey PRIMARY KEY (initial_chunk_id),
    CONSTRAINT scrapeddatainitialchunk_chunk_id_key UNIQUE (chunk_id),
    CONSTRAINT scrapeddatainitialchunk_rawscrapeddata_id_fkey FOREIGN KEY (rawscrapeddata_id)
        REFERENCES public.rawscrapeddata (rawscrapeddata_id) MATCH SIMPLE
        ON UPDATE NO ACTION
        ON DELETE CASCADE
)

TABLESPACE pg_default;

ALTER TABLE IF EXISTS public.scrapeddatainitialchunk
    OWNER to neuralninjasteam;
-- Index: idx_scrapeddatainitialchunk_chunk_id

-- DROP INDEX IF EXISTS public.idx_scrapeddatainitialchunk_chunk_id;

CREATE INDEX IF NOT EXISTS idx_scrapeddatainitialchunk_chunk_id
    ON public.scrapeddatainitialchunk USING btree
    (chunk_id COLLATE pg_catalog."default" ASC NULLS LAST)
    TABLESPACE pg_default;
-- Index: idx_scrapeddatainitialchunk_content_category

-- DROP INDEX IF EXISTS public.idx_scrapeddatainitialchunk_content_category;

CREATE INDEX IF NOT EXISTS idx_scrapeddatainitialchunk_content_category
    ON public.scrapeddatainitialchunk USING btree
    (content_category COLLATE pg_catalog."default" ASC NULLS LAST)
    TABLESPACE pg_default;
-- Index: idx_scrapeddatainitialchunk_is_header_only

-- DROP INDEX IF EXISTS public.idx_scrapeddatainitialchunk_is_header_only;

CREATE INDEX IF NOT EXISTS idx_scrapeddatainitialchunk_is_header_only
    ON public.scrapeddatainitialchunk USING btree
    (is_header_only ASC NULLS LAST)
    TABLESPACE pg_default;
-- Index: idx_scrapeddatainitialchunk_rawscrapeddata_id

-- DROP INDEX IF EXISTS public.idx_scrapeddatainitialchunk_rawscrapeddata_id;

CREATE INDEX IF NOT EXISTS idx_scrapeddatainitialchunk_rawscrapeddata_id
    ON public.scrapeddatainitialchunk USING btree
    (rawscrapeddata_id ASC NULLS LAST)
    TABLESPACE pg_default;
-- Index: idx_scrapeddatainitialchunk_source_url

-- DROP INDEX IF EXISTS public.idx_scrapeddatainitialchunk_source_url;

CREATE INDEX IF NOT EXISTS idx_scrapeddatainitialchunk_source_url
    ON public.scrapeddatainitialchunk USING btree
    (source_url COLLATE pg_catalog."default" ASC NULLS LAST)
    TABLESPACE pg_default;
-- Index: idx_scrapeddatainitialchunk_token_count

-- DROP INDEX IF EXISTS public.idx_scrapeddatainitialchunk_token_count;

CREATE INDEX IF NOT EXISTS idx_scrapeddatainitialchunk_token_count
    ON public.scrapeddatainitialchunk USING btree
    (token_count ASC NULLS LAST)
    TABLESPACE pg_default;-- Table: public.session_messages

-- DROP TABLE IF EXISTS public.session_messages;

CREATE TABLE IF NOT EXISTS public.session_messages
(
    message_id uuid NOT NULL,
    session_id text COLLATE pg_catalog."default",
    role text COLLATE pg_catalog."default",
    content text COLLATE pg_catalog."default",
    token_count integer,
    created_at timestamp without time zone,
    updated_at timestamp without time zone,
    metadata_json jsonb,
    retrieved_chunk_ids text[] COLLATE pg_catalog."default",
    user_id uuid,
    classification_type text COLLATE pg_catalog."default",
    classification_confidence real,
    response_type text COLLATE pg_catalog."default",
    CONSTRAINT session_messages_pkey PRIMARY KEY (message_id)
)

TABLESPACE pg_default;

ALTER TABLE IF EXISTS public.session_messages
    OWNER to neuralninjasteam;