create table station_cohort (
    tenant_id bigint not null,
    station_id bigint not null,
    cohort_id bigint not null,
    primary key (tenant_id, station_id, cohort_id),
    foreign key (tenant_id, station_id) references station,
    foreign key (tenant_id, cohort_id) references cohort
);

alter table station_cohort enable row level security;
alter table station_cohort force row level security;
create policy coordinator_scope on station_cohort
    using (tenant_id = nullif(current_setting('osce.tenant_id', true), '')::bigint
        and current_setting('osce.coordinator', true) = 'true')
    with check (tenant_id = nullif(current_setting('osce.tenant_id', true), '')::bigint
        and current_setting('osce.coordinator', true) = 'true');

grant select, insert on station_cohort to easyosce_runtime;
grant delete on cohort to easyosce_runtime;

create policy coordinator_update on student as restrictive for update
    using (current_setting('osce.coordinator', true) = 'true')
    with check (current_setting('osce.coordinator', true) = 'true');
grant update (name, registration) on student to easyosce_runtime;

create policy coordinator_delete on station_student as restrictive for delete
    using (current_setting('osce.coordinator', true) = 'true');
grant delete on station_student to easyosce_runtime;
