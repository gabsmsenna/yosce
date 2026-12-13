create table cohort (
    tenant_id bigint references institution,
    id bigint default nextval('academic_id_seq'),
    name text not null check (length(btrim(name)) between 1 and 160),
    primary key (tenant_id, id)
);

create unique index cohort_unique_name on cohort (tenant_id, lower(name));

create table cohort_student (
    tenant_id bigint,
    cohort_id bigint,
    student_id bigint,
    primary key (tenant_id, cohort_id, student_id),
    foreign key (tenant_id, cohort_id) references cohort,
    foreign key (tenant_id, student_id) references student
);

create index cohort_student_by_student on cohort_student (tenant_id, student_id);

do $$
declare relation text;
begin
    foreach relation in array array['cohort', 'cohort_student']
    loop
        execute format('alter table %I enable row level security', relation);
        execute format('alter table %I force row level security', relation);
        execute format('create policy institution_scope on %I
            using (tenant_id = nullif(current_setting(''osce.tenant_id'', true), '''')::bigint)', relation);
        execute format('create policy coordinator_insert on %I as restrictive for insert
            with check (current_setting(''osce.coordinator'', true) = ''true'')', relation);
        execute format('create policy coordinator_update on %I as restrictive for update
            using (current_setting(''osce.coordinator'', true) = ''true'')
            with check (current_setting(''osce.coordinator'', true) = ''true'')', relation);
        execute format('create policy coordinator_delete on %I as restrictive for delete
            using (current_setting(''osce.coordinator'', true) = ''true'')', relation);
        execute format('grant select, insert on %I to easyosce_runtime', relation);
    end loop;
end $$;

grant update (name) on cohort to easyosce_runtime;
grant delete on cohort_student to easyosce_runtime;
