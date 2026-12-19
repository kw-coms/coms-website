-- documents dump, 2026-09-10
SET client_encoding = 'UTF8';

CREATE TABLE public.documents (
    doc_id text PRIMARY KEY,
    revision integer NOT NULL,
    updated_at timestamptz NOT NULL
);

INSERT INTO public.documents (doc_id, revision, updated_at) VALUES ('d_10', 2, '2026-08-30 03:00:00+00');
INSERT INTO public.documents (doc_id, revision, updated_at) VALUES ('d_11', 4, '2026-09-04 11:00:00+00');
INSERT INTO public.documents (doc_id, revision, updated_at) VALUES ('d_12', 4, '2026-09-05 21:00:00+09');
INSERT INTO public.documents (doc_id, revision, updated_at) VALUES ('d_13', 8, '2026-09-06 12:00:00+00');
INSERT INTO public.documents (doc_id, revision, updated_at) VALUES ('d_14', 7, '2026-09-07 17:00:00+09');
INSERT INTO public.documents (doc_id, revision, updated_at) VALUES ('d_15', 8, '2026-09-09 02:00:00+00');
INSERT INTO public.documents (doc_id, revision, updated_at) VALUES ('d_16', 3, '2026-09-09 23:30:00+00');
