alter table assessment add column revision bigint not null default 0 check (revision >= 0);

create table assessment_draft_operation (
    tenant_id bigint,
    station_id bigint,
    student_id bigint,
    operation_id uuid,
    base_revision bigint not null check (base_revision >= 0),
    position int not null,
    option_id int not null,
    applied_revision bigint not null check (applied_revision = base_revision + 1),
    primary key (tenant_id, station_id, student_id, operation_id),
    foreign key (tenant_id, station_id, student_id) references assessment on delete cascade
);

alter table assessment_draft_operation enable row level security;
alter table assessment_draft_operation force row level security;
create policy institution_scope on assessment_draft_operation
    using (tenant_id = nullif(current_setting('osce.tenant_id', true), '')::bigint)
    with check (tenant_id = nullif(current_setting('osce.tenant_id', true), '')::bigint);
grant select, insert on assessment_draft_operation to easyosce_runtime;
