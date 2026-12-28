# Gleiche Hauptversion wie die Datenbank. Kein Paketmanager und keine zusätzlichen Netzwerkdienste.
FROM restic/restic:0.20.0@sha256:93999df80d4ac6cb148e82d2ef1fe6a81996f17ff535e772723538211b31555a AS restic
FROM postgres:18
COPY --from=restic /usr/bin/restic /usr/local/bin/restic
COPY apps/api/drizzle/meta /opt/infralink/schema
COPY apps/api/migration-proof.sql /opt/infralink/migration-proof.sql
COPY deploy/recovery-roles.sql /opt/infralink/recovery-roles.sql
COPY deploy/backup.sh /usr/local/bin/infralink-backup
RUN install -d -m 0700 -o postgres -g postgres /repository
USER postgres
ENTRYPOINT ["bash","/usr/local/bin/infralink-backup"]
CMD ["save"]
