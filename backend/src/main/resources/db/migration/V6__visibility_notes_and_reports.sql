alter table assessment add column notes text;

create table institution_report_policy (
    tenant_id bigint primary key references institution,
    show_criteria boolean not null default true,
    show_weights boolean not null default true,
    show_observations boolean not null default true,
    updated_by uuid references evaluator_account (id),
    updated_at timestamptz not null default current_timestamp
);

alter table institution_report_policy enable row level security;
alter table institution_report_policy force row level security;

create policy coordinator_scope on institution_report_policy
    using (tenant_id = nullif(current_setting('osce.tenant_id', true), '')::bigint
        and current_setting('osce.coordinator', true) = 'true')
    with check (tenant_id = nullif(current_setting('osce.tenant_id', true), '')::bigint
        and current_setting('osce.coordinator', true) = 'true');

grant select, insert, update on institution_report_policy to easyosce_runtime;
