create table assessment_offline_submission (
    tenant_id bigint not null,
    station_id bigint not null,
    student_id bigint not null,
    submission_id uuid not null,
    account_id uuid not null references evaluator_account (id),
    examiner_id bigint not null,
    checklist_id bigint not null,
    content_hash text not null,
    applied_revision bigint not null check (applied_revision >= 0),
    client_finalized_at timestamptz,
    finalized_at timestamptz not null,
    score numeric(4, 2) not null check (score between 0 and 10),
    primary key (tenant_id, station_id, student_id, submission_id),
    foreign key (tenant_id, station_id, student_id) references assessment on delete cascade,
    foreign key (tenant_id, station_id, examiner_id) references station_examiner
);

alter table assessment_offline_submission enable row level security;
alter table assessment_offline_submission force row level security;

create policy institution_scope on assessment_offline_submission
    using (tenant_id = nullif(current_setting('osce.tenant_id', true), '')::bigint)
    with check (tenant_id = nullif(current_setting('osce.tenant_id', true), '')::bigint);

grant select, insert on assessment_offline_submission to easyosce_runtime;

create policy evaluator_read_scope on station_student_occurrence
    for select
    using (tenant_id = nullif(current_setting('osce.tenant_id', true), '')::bigint);
