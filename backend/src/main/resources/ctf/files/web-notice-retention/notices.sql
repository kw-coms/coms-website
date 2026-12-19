--
-- PostgreSQL database dump
--

SET statement_timeout = 0;
SET client_encoding = 'UTF8';

CREATE TABLE public.notices (
    id integer NOT NULL,
    token character varying(40) NOT NULL,
    title text NOT NULL,
    published_on date NOT NULL,
    expires_on date NOT NULL,
    archived boolean DEFAULT false NOT NULL
);

COPY public.notices (id, token, title, published_on, expires_on, archived) FROM stdin;
1	notice_done	12월 정기 모임 안내	2026-12-01	2026-12-08	t
2	notice_due	스터디실 이용 규칙 개정	2026-12-02	2026-12-09	f
3	notice_future	기말 대회 일정	2026-12-05	2026-12-10	f
4	notice_old_a	가을 MT 후기 모집	2026-10-01	2026-10-15	t
5	notice_later	신년 행사 사전 신청	2026-12-06	2026-12-31	f
6	notice_old_b	동아리방 청소 당번	2026-11-01	2026-11-20	t
\.

ALTER TABLE ONLY public.notices
    ADD CONSTRAINT notices_pkey PRIMARY KEY (id);

--
-- PostgreSQL database dump complete
--
