-- Deleting an incident was blocked by the notifications FK (no ON DELETE action).
-- Notifications about a deleted incident are meaningless, so cascade them.
alter table notifications drop constraint notifications_incident_id_fkey;
alter table notifications add constraint notifications_incident_id_fkey
  foreign key (incident_id) references fire_incidents(id) on delete cascade;

-- Same gap for the tables keyed to an incident that are not cascade-protected yet.
alter table incident_assignments drop constraint incident_assignments_incident_id_fkey;
alter table incident_assignments add constraint incident_assignments_incident_id_fkey
  foreign key (incident_id) references fire_incidents(id) on delete cascade;

alter table incident_status_history drop constraint incident_status_history_incident_id_fkey;
alter table incident_status_history add constraint incident_status_history_incident_id_fkey
  foreign key (incident_id) references fire_incidents(id) on delete cascade;
