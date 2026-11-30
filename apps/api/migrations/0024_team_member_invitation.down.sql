drop index if exists team_members_user_status_idx;
alter table team_members
  drop column responded_at,
  drop column invited_at,
  drop column joined_at,
  drop column status;
