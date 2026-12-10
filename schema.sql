--
-- PostgreSQL database dump
--

\restrict Ji5QvwPm60TqIoZSIsdqRgInE0eLruhRsSjjolDgXzzfF0wsrrUjaMZkDJahgQk

-- Dumped from database version 18.7
-- Dumped by pg_dump version 18.7

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: bucards; Type: TABLE; Schema: public; Owner: avnadmin
--

CREATE TABLE public.bucards (
    id integer,
    name character varying,
    mv integer,
    color_identity character varying,
    types character varying,
    oracle_text character varying,
    image_url character varying,
    backside_image_url character varying,
    draft_pool character varying
);


ALTER TABLE public.bucards OWNER TO avnadmin;

--
-- Name: cards; Type: TABLE; Schema: public; Owner: avnadmin
--

CREATE TABLE public.cards (
    id integer NOT NULL,
    name character varying NOT NULL,
    mv integer NOT NULL,
    color_identity character varying NOT NULL,
    types character varying NOT NULL,
    oracle_text character varying NOT NULL,
    image_url character varying NOT NULL,
    backside_image_url character varying,
    draft_pool character varying NOT NULL,
    active boolean DEFAULT true
);


ALTER TABLE public.cards OWNER TO avnadmin;

--
-- Name: cards_id_seq; Type: SEQUENCE; Schema: public; Owner: avnadmin
--

CREATE SEQUENCE public.cards_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.cards_id_seq OWNER TO avnadmin;

--
-- Name: cards_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: avnadmin
--

ALTER SEQUENCE public.cards_id_seq OWNED BY public.cards.id;


--
-- Name: commanders; Type: TABLE; Schema: public; Owner: avnadmin
--

CREATE TABLE public.commanders (
    card_id integer NOT NULL
);


ALTER TABLE public.commanders OWNER TO avnadmin;

--
-- Name: drafts; Type: TABLE; Schema: public; Owner: avnadmin
--

CREATE TABLE public.drafts (
    draft_id character varying(4) NOT NULL,
    card_id integer NOT NULL,
    seat character varying(4) NOT NULL,
    username character varying(16) NOT NULL
);


ALTER TABLE public.drafts OWNER TO avnadmin;

--
-- Name: picked_commander_packs; Type: TABLE; Schema: public; Owner: avnadmin
--

CREATE TABLE public.picked_commander_packs (
    id integer NOT NULL,
    pick1 integer,
    pick2 integer,
    pick3 integer,
    pick4 integer,
    pick5 integer
);


ALTER TABLE public.picked_commander_packs OWNER TO avnadmin;

--
-- Name: picked_commander_packs_id_seq; Type: SEQUENCE; Schema: public; Owner: avnadmin
--

CREATE SEQUENCE public.picked_commander_packs_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.picked_commander_packs_id_seq OWNER TO avnadmin;

--
-- Name: picked_commander_packs_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: avnadmin
--

ALTER SEQUENCE public.picked_commander_packs_id_seq OWNED BY public.picked_commander_packs.id;


--
-- Name: picked_packs; Type: TABLE; Schema: public; Owner: avnadmin
--

CREATE TABLE public.picked_packs (
    id integer NOT NULL,
    pick1 integer,
    pick2 integer,
    pick3 integer,
    pick4 integer,
    pick5 integer,
    pick6 integer,
    pick7 integer,
    pick8 integer,
    pick9 integer,
    pick10 integer,
    pick11 integer,
    pick12 integer,
    pick13 integer,
    pick14 integer,
    pick15 integer
);


ALTER TABLE public.picked_packs OWNER TO avnadmin;

--
-- Name: picked_packs_id_seq; Type: SEQUENCE; Schema: public; Owner: avnadmin
--

CREATE SEQUENCE public.picked_packs_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.picked_packs_id_seq OWNER TO avnadmin;

--
-- Name: picked_packs_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: avnadmin
--

ALTER SEQUENCE public.picked_packs_id_seq OWNED BY public.picked_packs.id;


--
-- Name: picks; Type: TABLE; Schema: public; Owner: avnadmin
--

CREATE TABLE public.picks (
    id integer NOT NULL,
    card_id integer,
    pick_number integer,
    commander_pick_number integer
);


ALTER TABLE public.picks OWNER TO avnadmin;

--
-- Name: picks_id_seq; Type: SEQUENCE; Schema: public; Owner: avnadmin
--

CREATE SEQUENCE public.picks_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.picks_id_seq OWNER TO avnadmin;

--
-- Name: picks_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: avnadmin
--

ALTER SEQUENCE public.picks_id_seq OWNED BY public.picks.id;


--
-- Name: test; Type: TABLE; Schema: public; Owner: avnadmin
--

CREATE TABLE public.test (
    id integer NOT NULL,
    num integer,
    data character varying
);


ALTER TABLE public.test OWNER TO avnadmin;

--
-- Name: test_id_seq; Type: SEQUENCE; Schema: public; Owner: avnadmin
--

CREATE SEQUENCE public.test_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.test_id_seq OWNER TO avnadmin;

--
-- Name: test_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: avnadmin
--

ALTER SEQUENCE public.test_id_seq OWNED BY public.test.id;


--
-- Name: cards id; Type: DEFAULT; Schema: public; Owner: avnadmin
--

ALTER TABLE ONLY public.cards ALTER COLUMN id SET DEFAULT nextval('public.cards_id_seq'::regclass);


--
-- Name: picked_commander_packs id; Type: DEFAULT; Schema: public; Owner: avnadmin
--

ALTER TABLE ONLY public.picked_commander_packs ALTER COLUMN id SET DEFAULT nextval('public.picked_commander_packs_id_seq'::regclass);


--
-- Name: picked_packs id; Type: DEFAULT; Schema: public; Owner: avnadmin
--

ALTER TABLE ONLY public.picked_packs ALTER COLUMN id SET DEFAULT nextval('public.picked_packs_id_seq'::regclass);


--
-- Name: picks id; Type: DEFAULT; Schema: public; Owner: avnadmin
--

ALTER TABLE ONLY public.picks ALTER COLUMN id SET DEFAULT nextval('public.picks_id_seq'::regclass);


--
-- Name: test id; Type: DEFAULT; Schema: public; Owner: avnadmin
--

ALTER TABLE ONLY public.test ALTER COLUMN id SET DEFAULT nextval('public.test_id_seq'::regclass);


--
-- Name: cards cards_name_key; Type: CONSTRAINT; Schema: public; Owner: avnadmin
--

ALTER TABLE ONLY public.cards
    ADD CONSTRAINT cards_name_key UNIQUE (name);


--
-- Name: cards cards_pkey; Type: CONSTRAINT; Schema: public; Owner: avnadmin
--

ALTER TABLE ONLY public.cards
    ADD CONSTRAINT cards_pkey PRIMARY KEY (id);


--
-- Name: commanders commanders_pkey; Type: CONSTRAINT; Schema: public; Owner: avnadmin
--

ALTER TABLE ONLY public.commanders
    ADD CONSTRAINT commanders_pkey PRIMARY KEY (card_id);


--
-- Name: drafts drafts_pkey; Type: CONSTRAINT; Schema: public; Owner: avnadmin
--

ALTER TABLE ONLY public.drafts
    ADD CONSTRAINT drafts_pkey PRIMARY KEY (draft_id, card_id, seat);


--
-- Name: picked_commander_packs picked_commander_packs_pkey; Type: CONSTRAINT; Schema: public; Owner: avnadmin
--

ALTER TABLE ONLY public.picked_commander_packs
    ADD CONSTRAINT picked_commander_packs_pkey PRIMARY KEY (id);


--
-- Name: picked_packs picked_packs_pkey; Type: CONSTRAINT; Schema: public; Owner: avnadmin
--

ALTER TABLE ONLY public.picked_packs
    ADD CONSTRAINT picked_packs_pkey PRIMARY KEY (id);


--
-- Name: picks picks_pkey; Type: CONSTRAINT; Schema: public; Owner: avnadmin
--

ALTER TABLE ONLY public.picks
    ADD CONSTRAINT picks_pkey PRIMARY KEY (id);


--
-- Name: test test_pkey; Type: CONSTRAINT; Schema: public; Owner: avnadmin
--

ALTER TABLE ONLY public.test
    ADD CONSTRAINT test_pkey PRIMARY KEY (id);


--
-- Name: commanders commanders_card_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: avnadmin
--

ALTER TABLE ONLY public.commanders
    ADD CONSTRAINT commanders_card_id_fkey FOREIGN KEY (card_id) REFERENCES public.cards(id);


--
-- Name: drafts drafts_card_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: avnadmin
--

ALTER TABLE ONLY public.drafts
    ADD CONSTRAINT drafts_card_id_fkey FOREIGN KEY (card_id) REFERENCES public.cards(id);


--
-- Name: picks picks_card_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: avnadmin
--

ALTER TABLE ONLY public.picks
    ADD CONSTRAINT picks_card_id_fkey FOREIGN KEY (card_id) REFERENCES public.cards(id);


--
-- Name: SCHEMA public; Type: ACL; Schema: -; Owner: pg_database_owner
--

GRANT USAGE ON SCHEMA public TO cubeuser;


--
-- Name: TABLE bucards; Type: ACL; Schema: public; Owner: avnadmin
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.bucards TO cubeuser;


--
-- Name: TABLE cards; Type: ACL; Schema: public; Owner: avnadmin
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.cards TO cubeuser;


--
-- Name: SEQUENCE cards_id_seq; Type: ACL; Schema: public; Owner: avnadmin
--

GRANT SELECT,USAGE ON SEQUENCE public.cards_id_seq TO cubeuser;


--
-- Name: TABLE commanders; Type: ACL; Schema: public; Owner: avnadmin
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.commanders TO cubeuser;


--
-- Name: TABLE drafts; Type: ACL; Schema: public; Owner: avnadmin
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.drafts TO cubeuser;


--
-- Name: TABLE picked_commander_packs; Type: ACL; Schema: public; Owner: avnadmin
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.picked_commander_packs TO cubeuser;


--
-- Name: SEQUENCE picked_commander_packs_id_seq; Type: ACL; Schema: public; Owner: avnadmin
--

GRANT SELECT,USAGE ON SEQUENCE public.picked_commander_packs_id_seq TO cubeuser;


--
-- Name: TABLE picked_packs; Type: ACL; Schema: public; Owner: avnadmin
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.picked_packs TO cubeuser;


--
-- Name: SEQUENCE picked_packs_id_seq; Type: ACL; Schema: public; Owner: avnadmin
--

GRANT SELECT,USAGE ON SEQUENCE public.picked_packs_id_seq TO cubeuser;


--
-- Name: TABLE picks; Type: ACL; Schema: public; Owner: avnadmin
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.picks TO cubeuser;


--
-- Name: SEQUENCE picks_id_seq; Type: ACL; Schema: public; Owner: avnadmin
--

GRANT SELECT,USAGE ON SEQUENCE public.picks_id_seq TO cubeuser;


--
-- Name: TABLE test; Type: ACL; Schema: public; Owner: avnadmin
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.test TO cubeuser;


--
-- Name: SEQUENCE test_id_seq; Type: ACL; Schema: public; Owner: avnadmin
--

GRANT SELECT,USAGE ON SEQUENCE public.test_id_seq TO cubeuser;


--
-- Name: DEFAULT PRIVILEGES FOR SEQUENCES; Type: DEFAULT ACL; Schema: public; Owner: avnadmin
--

ALTER DEFAULT PRIVILEGES FOR ROLE avnadmin IN SCHEMA public GRANT SELECT,USAGE ON SEQUENCES TO cubeuser;


--
-- Name: DEFAULT PRIVILEGES FOR TABLES; Type: DEFAULT ACL; Schema: public; Owner: avnadmin
--

ALTER DEFAULT PRIVILEGES FOR ROLE avnadmin IN SCHEMA public GRANT SELECT,INSERT,DELETE,UPDATE ON TABLES TO cubeuser;


--
-- PostgreSQL database dump complete
--

\unrestrict Ji5QvwPm60TqIoZSIsdqRgInE0eLruhRsSjjolDgXzzfF0wsrrUjaMZkDJahgQk

