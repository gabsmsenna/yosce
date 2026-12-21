create table exam_cohort (
    tenant_id bigint not null,
    exam_id bigint not null,
    cohort_id bigint not null,
    primary key (tenant_id, exam_id, cohort_id),
    foreign key (tenant_id, exam_id) references exam,
    foreign key (tenant_id, cohort_id) references cohort
);

create index exam_cohort_by_cohort on exam_cohort (tenant_id, cohort_id, exam_id);

alter table exam_cohort enable row level security;
alter table exam_cohort force row level security;
create policy coordinator_scope on exam_cohort
    using (tenant_id = nullif(current_setting('osce.tenant_id', true), '')::bigint
        and current_setting('osce.coordinator', true) = 'true')
    with check (tenant_id = nullif(current_setting('osce.tenant_id', true), '')::bigint
        and current_setting('osce.coordinator', true) = 'true');

grant select, insert on exam_cohort to easyosce_runtime;

drop table station_cohort;
