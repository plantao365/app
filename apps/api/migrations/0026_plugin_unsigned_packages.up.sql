-- v1 instala pacote sem assinatura. A coluna e plugin_trusted_keys ficam para o marketplace.
alter table plugin_packages alter column signature drop not null;
