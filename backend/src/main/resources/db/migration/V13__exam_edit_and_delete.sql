create policy coordinator_delete on exam as restrictive for delete
    using (current_setting('osce.coordinator', true) = 'true');
grant update (title), delete on exam to easyosce_runtime;

grant delete on exam_cohort to easyosce_runtime;

create policy coordinator_delete on station as restrictive for delete
    using (current_setting('osce.coordinator', true) = 'true');
grant delete on station to easyosce_runtime;

create policy coordinator_delete on station_examiner as restrictive for delete
    using (current_setting('osce.coordinator', true) = 'true');
grant delete on station_examiner to easyosce_runtime;
