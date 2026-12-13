-- Give the legacy Horizonte fixture its own login, keeping its examiner and assessments.
insert into evaluator_account (email, password_hash, active)
select 'avaliador.horizonte@example.test', account.password_hash, account.active
from evaluator_account account
join evaluator_membership membership on membership.account_id = account.id
where account.email = 'avaliador@example.test'
  and membership.tenant_id = 2 and membership.examiner_id = 2
on conflict (email) do nothing;

update evaluator_membership membership
set account_id = horizon.id
from evaluator_account legacy, evaluator_account horizon
where membership.account_id = legacy.id
  and legacy.email = 'avaliador@example.test'
  and horizon.email = 'avaliador.horizonte@example.test'
  and membership.tenant_id = 2 and membership.examiner_id = 2;

alter table evaluator_membership
    add constraint evaluator_membership_single_institution unique (account_id);
