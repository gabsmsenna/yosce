create table institution (
    id bigint primary key,
    name text not null
);

create table examiner (
    tenant_id bigint references institution,
    id bigint,
    name text not null,
    primary key (tenant_id, id)
);

create table student (
    tenant_id bigint references institution,
    id bigint,
    registration text not null,
    name text not null,
    primary key (tenant_id, id),
    unique (tenant_id, registration)
);

create table exam (
    tenant_id bigint references institution,
    id bigint,
    title text not null,
    status text not null check (status in ('PREPARATION', 'OPEN', 'CLOSED')),
    primary key (tenant_id, id)
);

-- This table represents published snapshots. The application exposes no writes to them.
create table checklist_version (
    tenant_id bigint references institution,
    id bigint,
    title text not null,
    version int not null check (version > 0),
    primary key (tenant_id, id)
);

create table criterion (
    tenant_id bigint,
    checklist_id bigint,
    position int check (position > 0),
    label text not null,
    primary key (tenant_id, checklist_id, position),
    foreign key (tenant_id, checklist_id) references checklist_version
);

create table criterion_option (
    tenant_id bigint,
    checklist_id bigint,
    position int,
    option_id int,
    label text not null,
    points numeric(8, 2) not null check (points >= 0),
    primary key (tenant_id, checklist_id, position, option_id),
    foreign key (tenant_id, checklist_id, position) references criterion
);

create table station (
    tenant_id bigint,
    id bigint,
    exam_id bigint not null,
    checklist_id bigint not null,
    title text not null,
    calculation_rule text not null check (calculation_rule = 'NORMALIZED_10_V1'),
    primary key (tenant_id, id),
    unique (tenant_id, id, checklist_id),
    foreign key (tenant_id, exam_id) references exam,
    foreign key (tenant_id, checklist_id) references checklist_version
);

create table station_examiner (
    tenant_id bigint,
    station_id bigint,
    examiner_id bigint,
    primary key (tenant_id, station_id, examiner_id),
    foreign key (tenant_id, station_id) references station,
    foreign key (tenant_id, examiner_id) references examiner
);

create table station_student (
    tenant_id bigint,
    station_id bigint,
    student_id bigint,
    primary key (tenant_id, station_id, student_id),
    foreign key (tenant_id, station_id) references station,
    foreign key (tenant_id, student_id) references student
);

create table assessment (
    tenant_id bigint,
    station_id bigint,
    student_id bigint,
    examiner_id bigint not null,
    checklist_id bigint not null,
    finalized_at timestamptz,
    score numeric(4, 2) check (score between 0 and 10),
    check ((score is null) = (finalized_at is null)),
    primary key (tenant_id, station_id, student_id),
    unique (tenant_id, station_id, student_id, checklist_id),
    foreign key (tenant_id, station_id, student_id) references station_student,
    foreign key (tenant_id, station_id, examiner_id) references station_examiner,
    foreign key (tenant_id, station_id, checklist_id) references station (tenant_id, id, checklist_id)
);

create table assessment_answer (
    tenant_id bigint,
    station_id bigint,
    student_id bigint,
    checklist_id bigint not null,
    position int,
    option_id int not null,
    primary key (tenant_id, station_id, student_id, position),
    foreign key (tenant_id, station_id, student_id, checklist_id) references assessment
        (tenant_id, station_id, student_id, checklist_id),
    foreign key (tenant_id, checklist_id, position, option_id) references criterion_option
);
