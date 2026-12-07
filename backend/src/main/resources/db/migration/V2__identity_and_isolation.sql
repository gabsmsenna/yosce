alter table student add column identification_code text not null default upper(gen_random_uuid()::text);
alter table student add constraint student_identification_code_unique unique (tenant_id, identification_code);

create table evaluator_account (
    id uuid default gen_random_uuid() primary key,
    email text not null unique check (email = lower(email)),
    password_hash text not null,
    active boolean not null default true
);

-- Identity directory used before entering the academic transaction scope.
create table evaluator_membership (
    account_id uuid references evaluator_account,
    tenant_id bigint,
    examiner_id bigint not null,
    active boolean not null default true,
    primary key (account_id, tenant_id),
    unique (tenant_id, examiner_id),
    foreign key (tenant_id, examiner_id) references examiner
);

create table evaluator_session (
    id uuid primary key,
    account_id uuid not null references evaluator_account,
    expires_at timestamptz not null,
    revoked_at timestamptz,
    current_hash text not null
);

create table evaluator_refresh_token (
    token_hash text primary key,
    session_id uuid not null references evaluator_session on delete cascade
);

do $$
declare relation text;
begin
    if not exists (select from pg_roles where rolname = 'easyosce_runtime') then
        create role easyosce_runtime nologin nosuperuser nobypassrls;
    end if;
    foreach relation in array array['institution', 'examiner', 'student', 'exam', 'checklist_version',
        'criterion', 'criterion_option', 'station', 'station_examiner', 'station_student',
        'assessment', 'assessment_answer']
    loop
        execute format('alter table %I enable row level security', relation);
        execute format('alter table %I force row level security', relation);
        execute format(
            'create policy institution_scope on %I using (%s = nullif(current_setting(''osce.tenant_id'', true), '''')::bigint)
            with check (%s = nullif(current_setting(''osce.tenant_id'', true), '''')::bigint)',
            relation,
            case when relation = 'institution' then 'id' else 'tenant_id' end,
            case when relation = 'institution' then 'id' else 'tenant_id' end
        );
        execute format('grant select on %I to easyosce_runtime', relation);
    end loop;
end $$;

grant select (id, email, password_hash, active) on evaluator_account to easyosce_runtime;
grant select on evaluator_membership to easyosce_runtime;
grant select, insert, update on evaluator_session to easyosce_runtime;
grant select, insert on evaluator_refresh_token to easyosce_runtime;
grant insert, update on assessment, assessment_answer to easyosce_runtime;
