alter table exam drop constraint exam_status_check;
alter table exam add constraint exam_status_check
    check (status in ('PREPARATION', 'OPEN', 'CLOSED', 'PUBLISHED'));

create table station_student_occurrence (
    tenant_id bigint not null,
    station_id bigint not null,
    student_id bigint not null,
    kind text not null check (kind in ('ABSENT', 'CANCELLED')),
    reason text not null,
    recorded_by uuid not null references evaluator_account (id),
    recorded_at timestamptz not null default current_timestamp,
    primary key (tenant_id, station_id, student_id),
    foreign key (tenant_id, station_id, student_id) references station_student
);

create table assessment_rectification (
    tenant_id bigint not null,
    id bigint not null default nextval('academic_id_seq'),
    station_id bigint not null,
    student_id bigint not null,
    previous_score numeric(4, 2) not null check (previous_score between 0 and 10),
    new_score numeric(4, 2) not null check (new_score between 0 and 10),
    previous_answers jsonb not null,
    new_answers jsonb not null,
    reason text not null,
    rectified_by uuid not null references evaluator_account (id),
    rectified_at timestamptz not null default current_timestamp,
    primary key (tenant_id, id),
    foreign key (tenant_id, station_id, student_id) references assessment
);

create table exam_publication (
    tenant_id bigint not null,
    exam_id bigint not null,
    version int not null check (version > 0),
    published_by uuid not null references evaluator_account (id),
    published_at timestamptz not null default current_timestamp,
    revoked_at timestamptz,
    snapshot jsonb not null,
    primary key (tenant_id, exam_id, version),
    foreign key (tenant_id, exam_id) references exam
);

create table audit_log (
    tenant_id bigint not null references institution,
    id bigint not null default nextval('academic_id_seq'),
    event_type text not null,
    actor_account_id uuid not null references evaluator_account (id),
    exam_id bigint,
    station_id bigint,
    student_id bigint,
    details jsonb not null default '{}'::jsonb,
    occurred_at timestamptz not null default current_timestamp,
    primary key (tenant_id, id)
);

do $$
declare relation text;
begin
    foreach relation in array array[
        'station_student_occurrence',
        'assessment_rectification',
        'exam_publication',
        'audit_log'
    ]
    loop
        execute format('alter table %I enable row level security', relation);
        execute format('alter table %I force row level security', relation);
        execute format(
            'create policy coordinator_scope on %I
                using (tenant_id = nullif(current_setting(''osce.tenant_id'', true), '''')::bigint
                    and current_setting(''osce.coordinator'', true) = ''true'')
                with check (tenant_id = nullif(current_setting(''osce.tenant_id'', true), '''')::bigint
                    and current_setting(''osce.coordinator'', true) = ''true'')',
            relation
        );
    end loop;
end $$;

grant select, insert, update, delete on station_student_occurrence to easyosce_runtime;
grant select, insert on assessment_rectification to easyosce_runtime;
grant select, insert on exam_publication to easyosce_runtime;
grant update (revoked_at) on exam_publication to easyosce_runtime;
grant select, insert on audit_log to easyosce_runtime;
