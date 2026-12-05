-- 0005 — Accommodation details get their own table with the same restriction as guardian contacts.
-- Interviewers and department leads see only the short summary on the profile; the free-text
-- detail is readable by the applicant, the coordinator and the President (RLS + app encryption).

set role hub_owner;

create table hub.applicant_accommodations (
  applicant_user_id uuid primary key references hub.applicant_profiles(user_id) on delete cascade,
  detail_enc        text not null,
  updated_at        timestamptz not null default now()
);

reset role;

insert into hub.applicant_accommodations (applicant_user_id, detail_enc)
select user_id, accommodation_detail_enc from hub.applicant_profiles where accommodation_detail_enc is not null;
alter table hub.applicant_profiles drop column accommodation_detail_enc;

alter table hub.applicant_accommodations enable row level security;
alter table hub.applicant_accommodations force row level security;

grant all on hub.applicant_accommodations to hub_definer;
grant select on hub.applicant_accommodations to hub_backup_ro;
grant select, insert, update on hub.applicant_accommodations to hub_applicant_rt;
grant select on hub.applicant_accommodations to hub_staff_rt;

create policy accommodations_own on hub.applicant_accommodations for all to hub_applicant_rt
  using (applicant_user_id = hub.uid()) with check (applicant_user_id = hub.uid());
create policy accommodations_staff on hub.applicant_accommodations for select to hub_staff_rt
  using (hub.has_any_role(array['president', 'coordinator'])
         and exists (select 1 from hub.applications a where a.applicant_user_id = applicant_accommodations.applicant_user_id
                     and a.chapter_id = hub.chapter()));
