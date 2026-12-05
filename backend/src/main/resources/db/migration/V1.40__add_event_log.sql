-- Observations of how the system is used: requests, pipeline results, background jobs. Not state.
-- Rows are written best-effort and pruned after loculus.event-log.retention-days.
-- No foreign keys: an event must outlive the group or entries it mentions.
create table event_log (
    id bigint generated always as identity primary key,
    occurred_at timestamptz not null,
    event_type text not null,
    outcome text,
    request_id text,
    method text,
    route text,
    http_status smallint,
    duration_ms integer,
    bytes_in bigint,
    bytes_out bigint,
    client_ip text,
    client_type text,
    client_product text,
    client_version text,
    channel text,
    auth_method text,
    actor_role text,
    username text,
    organism text,
    group_id integer,
    entry_count integer,
    accessions_sample text[],
    pipeline_version bigint,
    phase text,
    error_code text,
    error_class text,
    error_message text,
    query_params jsonb,
    backend_version text,
    backend_instance text,
    details jsonb not null default '{}'::jsonb
);

create index event_log_occurred_at_idx on event_log (occurred_at);
create index event_log_type_idx on event_log (event_type, occurred_at);
create index event_log_route_idx on event_log (route, occurred_at) where route is not null;
create index event_log_organism_idx on event_log (organism, occurred_at) where organism is not null;
create index event_log_group_idx on event_log (group_id, occurred_at) where group_id is not null;
create index event_log_username_idx on event_log (username, occurred_at) where username is not null;
create index event_log_error_class_idx on event_log (error_class, occurred_at) where error_class is not null;
