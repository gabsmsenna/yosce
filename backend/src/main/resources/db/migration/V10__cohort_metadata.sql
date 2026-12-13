alter table cohort add column academic_term text not null default '2026.2'
    check (length(btrim(academic_term)) between 1 and 32);
alter table cohort add column course_period smallint not null default 1
    check (course_period between 1 and 12);
alter table cohort add column code text
    check (code is null or length(btrim(code)) between 1 and 32);
alter table cohort add column clinical_area text
    check (clinical_area is null or length(btrim(clinical_area)) between 1 and 120);
alter table cohort add column subgroup text
    check (subgroup is null or length(btrim(subgroup)) between 1 and 40);
alter table cohort add column notes text
    check (notes is null or length(btrim(notes)) <= 500);

grant update (name, academic_term, course_period, code, clinical_area, subgroup, notes)
    on cohort to easyosce_runtime;
