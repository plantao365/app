update plugin_packages set signature = ''::bytea where signature is null;
alter table plugin_packages alter column signature set not null;
