insert into institution values (1, 'Uniosce') on conflict do nothing;
update institution set name = 'Uniosce' where id = 1 and name = 'Faculdade demonstração';
insert into examiner values (1, 1, 'Examinador de demonstração') on conflict do nothing;
insert into student values (1, 1, 'DEMO-001', 'Marina Costa'), (1, 2, 'DEMO-002', 'Lucas Melo') on conflict do nothing;
insert into exam values (1, 1, 'Avaliação prática de demonstração', 'OPEN') on conflict do nothing;
insert into checklist_version values (1, 1, 'Comunicação e acolhimento', 1) on conflict do nothing;
insert into criterion values
    (1, 1, 1, 'Apresenta-se e confirma a identidade da pessoa atendida.'),
    (1, 1, 2, 'Explica o objetivo do atendimento em linguagem clara.'),
    (1, 1, 3, 'Verifica se a pessoa tem dúvidas antes de prosseguir.')
on conflict do nothing;
insert into criterion_option
select 1, 1, position, option_id, options.label, points
from criterion
cross join (values (1, 'Não realizou', 0), (2, 'Realizou parcialmente', 1), (3, 'Realizou', 2))
    as options(option_id, label, points)
where tenant_id = 1 and checklist_id = 1
on conflict do nothing;
insert into station values (1, 1, 1, 1, 'Acolhimento inicial', 'NORMALIZED_10_V1') on conflict do nothing;
insert into station_examiner values (1, 1, 1) on conflict do nothing;
insert into station_student values (1, 1, 1) on conflict do nothing;

insert into cohort (tenant_id, id, name, academic_term, course_period, code, clinical_area, subgroup)
values (1, 1, 'Turma Demonstração', '2026.2', 6, 'MED-6P-A', 'Clínica Médica', 'Subgrupo A') on conflict do nothing;
insert into cohort_student (tenant_id, cohort_id, student_id) values (1, 1, 1) on conflict do nothing;
insert into exam_cohort (tenant_id, exam_id, cohort_id) values (1, 1, 1) on conflict do nothing;
