-- An update's history also shows when it was held, and what a person decided.
alter table attempts drop constraint attempts_result_check;
alter table attempts add constraint attempts_result_check check (result in ('ok', 'down', 'refused', 'unclear', 'skipped', 'held', 'person'));
