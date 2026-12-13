update student set identification_code = 'OSCE-A7K9' where tenant_id = 1 and id = 1;
update student set identification_code = 'OSCE-K4P8' where tenant_id = 1 and id = 2;

insert into institution values (2, 'Instituição Horizonte') on conflict do nothing;
insert into examiner values (2, 2, 'Avaliador Horizonte'), (2, 3, 'Avaliador visitante') on conflict do nothing;
insert into student (tenant_id, id, registration, name, identification_code)
values (2, 101, 'DEMO-001', 'Rafael Duarte', 'OSCE-B6M2') on conflict do nothing;
insert into exam values (2, 2, 'Avaliação prática de demonstração', 'OPEN') on conflict do nothing;
insert into checklist_version values (2, 2, 'Comunicação e acolhimento', 1) on conflict do nothing;
insert into criterion
select 2, 2, position, label from criterion where tenant_id = 1 and checklist_id = 1 on conflict do nothing;
insert into criterion_option
select 2, 2, position, option_id, label, points from criterion_option
where tenant_id = 1 and checklist_id = 1 on conflict do nothing;
insert into station values (2, 2, 2, 2, 'Comunicação clínica', 'NORMALIZED_10_V1') on conflict do nothing;
insert into station_examiner values (2, 2, 2), (2, 2, 3) on conflict do nothing;
insert into station_student values (2, 2, 101) on conflict do nothing;

insert into cohort (tenant_id, id, name, academic_term, course_period, code, clinical_area, subgroup)
values (1, 1, 'Turma Demonstração', '2026.2', 6, 'MED-6P-A', 'Clínica Médica', 'Subgrupo A') on conflict do nothing;
insert into cohort_student (tenant_id, cohort_id, student_id) values (1, 1, 1) on conflict do nothing;
insert into station_cohort (tenant_id, station_id, cohort_id) values (1, 1, 1) on conflict do nothing;

insert into cohort (tenant_id, id, name, academic_term, course_period, code, clinical_area, subgroup)
values (2, 2, 'Turma Horizonte', '2026.2', 7, 'MED-7P-A', 'Semiologia', 'Subgrupo A') on conflict do nothing;
insert into cohort_student (tenant_id, cohort_id, student_id) values (2, 2, 101) on conflict do nothing;
insert into station_cohort (tenant_id, station_id, cohort_id) values (2, 2, 2) on conflict do nothing;
