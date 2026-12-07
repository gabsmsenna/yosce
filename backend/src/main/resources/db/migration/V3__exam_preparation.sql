create table coordinator_membership (
    account_id uuid references evaluator_account,
    tenant_id bigint references institution,
    active boolean not null default true,
    primary key (account_id, tenant_id)
);

-- Shared sequence for records created by the application. Existing IDs are preserved.
create sequence academic_id_seq start with 1000000;
alter table student alter column id set default nextval('academic_id_seq');
alter table checklist_version alter column id set default nextval('academic_id_seq');
alter table exam alter column id set default nextval('academic_id_seq');
alter table station alter column id set default nextval('academic_id_seq');
alter table station add column weight numeric(6, 2) not null default 1 check (weight > 0);

create table checklist_draft (
    tenant_id bigint references institution,
    id bigint default nextval('academic_id_seq'),
    title text not null,
    criteria jsonb not null,
    published_version_id bigint,
    primary key (tenant_id, id),
    foreign key (tenant_id, published_version_id) references checklist_version
);

alter table checklist_draft enable row level security;
alter table checklist_draft force row level security;
create policy coordinator_draft_scope on checklist_draft
    using (tenant_id = nullif(current_setting('osce.tenant_id', true), '')::bigint
        and current_setting('osce.coordinator', true) = 'true');

do $$
declare relation text;
begin
    foreach relation in array array['student', 'checklist_version', 'criterion', 'criterion_option',
        'exam', 'station', 'station_examiner', 'station_student']
    loop
        execute format('create policy coordinator_insert on %I as restrictive for insert
            with check (current_setting(''osce.coordinator'', true) = ''true'')', relation);
        execute format('grant insert on %I to easyosce_runtime', relation);
    end loop;
end $$;

create policy coordinator_open_exam on exam as restrictive for update
    using (current_setting('osce.coordinator', true) = 'true')
    with check (current_setting('osce.coordinator', true) = 'true');

grant select on coordinator_membership to easyosce_runtime;
grant usage on sequence academic_id_seq to easyosce_runtime;
grant select, insert, update on checklist_draft to easyosce_runtime;
grant update (status) on exam to easyosce_runtime;
