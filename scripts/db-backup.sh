#!/bin/sh
# Daily PostgreSQL backup loop for the db-backup service in docker-compose.yml.
#
# Runs inside a postgres:16-alpine container. Connection settings come from the standard
# libpq variables (PGHOST, PGUSER, PGPASSWORD, PGDATABASE) set by docker-compose.yml.
# Each dump is written in pg_dump's custom format (compressed, restorable with pg_restore)
# to /backups, which is a host directory outside the repository checkout.
#
# Restore steps are in docs/operations/backup-and-rollback.md.
set -eu

# Dumps hold member names, student numbers and phone numbers: owner-only permissions.
umask 077

keep_days="${BACKUP_KEEP_DAYS:-14}"
interval="${BACKUP_INTERVAL_SECONDS:-86400}"
backup_dir=/backups

# Hand finished files to whoever owns the backup directory (the deploy user), so they can be
# copied off the server without sudo.
owner="$(stat -c '%u:%g' "$backup_dir")"

# The backend (supplementary group BACKUP_READ_GID, group_add in docker-compose.yml) reads the daily dumps through a read-only mount to
# mail an encrypted copy off the server: let that group list this directory and read the dump files.
read_gid="${BACKUP_READ_GID:-23117}"
chgrp "$read_gid" "$backup_dir" && chmod 750 "$backup_dir" ||
  echo "db-backup: could not give group $read_gid access to $backup_dir; the backup mail cannot read dumps" >&2

until pg_isready -q; do
  echo "db-backup: waiting for the database"
  sleep 5
done

while :; do
  stamp="$(date +%Y%m%dT%H%M%S)"
  partial="$backup_dir/.daily-$stamp.dump.partial"
  final="$backup_dir/daily-$stamp.dump"

  if pg_dump --format=custom --file="$partial" && [ -s "$partial" ]; then
    # Owner and mode are set before the rename so the final name never exists unreadable for the group.
    # A local backup is never lost for the mail feature's sake: if the group or mode cannot be set, the dump
    # is kept owner-only (600) under its final name and only the backup mail is affected.
    chown "$owner" "$partial" 2>/dev/null || true
    if ! { chgrp "$read_gid" "$partial" && chmod 640 "$partial"; }; then
      chmod 600 "$partial" 2>/dev/null || true
      echo "db-backup: could not set group $read_gid / mode 640 on $(basename "$final"); the backup mail will not be able to read this dump" >&2
    fi
    mv "$partial" "$final"
    echo "db-backup: wrote $(basename "$final") ($(du -h "$final" | cut -f1))"
  else
    rm -f "$partial"
    echo "db-backup: backup FAILED at $stamp" >&2
  fi

  # Keep two weeks by default. Pre-deploy dumps (predeploy-*.dump) are pruned by the deploy.
  find "$backup_dir" -maxdepth 1 -type f -name 'daily-*.dump' -mtime +"$keep_days" -delete

  # Uploaded files (post images, archive files) are not in the database. Archive them too, but
  # only while the disk has room for three more copies: a full disk would take the site down,
  # which is worse than a missed upload archive. Only the two newest archives are kept.
  if [ -d /uploads ]; then
    need_kb="$(du -sk /uploads | cut -f1)"
    free_kb="$(df -Pk "$backup_dir" | awk 'NR==2 {print $4}')"
    if [ "$((need_kb * 3))" -lt "$free_kb" ]; then
      partial="$backup_dir/.uploads-$stamp.tar.gz.partial"
      if tar czf "$partial" -C /uploads .; then
        mv "$partial" "$backup_dir/uploads-$stamp.tar.gz"
        chown "$owner" "$backup_dir/uploads-$stamp.tar.gz" 2>/dev/null || true
        echo "db-backup: wrote uploads-$stamp.tar.gz"
      else
        rm -f "$partial"
        echo "db-backup: uploads archive FAILED at $stamp" >&2
      fi
      ls -1t "$backup_dir"/uploads-*.tar.gz 2>/dev/null | tail -n +3 | xargs -r rm -f
    else
      echo "db-backup: skipped the uploads archive, not enough free disk space" >&2
    fi
  fi

  # The judge runner keeps member-written problems, tournaments, battles and solve history as
  # JSON files on its own volume, not in the database. They are small, so they are archived
  # every run without a free-space check and kept as long as the dumps.
  if [ -d /runner-state ]; then
    partial="$backup_dir/.runner-state-$stamp.tar.gz.partial"
    # The runner writes each file as <name>.tmp and renames it. A rename during the archive can make
    # tar exit non-zero ("file changed" or a vanished file), so leave the temporaries out and try once more.
    if tar czf "$partial" --exclude '*.tmp' -C /runner-state . ||
      { sleep 5; tar czf "$partial" --exclude '*.tmp' -C /runner-state .; }; then
      mv "$partial" "$backup_dir/runner-state-$stamp.tar.gz"
      chown "$owner" "$backup_dir/runner-state-$stamp.tar.gz" 2>/dev/null || true
      echo "db-backup: wrote runner-state-$stamp.tar.gz"
    else
      rm -f "$partial"
      echo "db-backup: runner state archive FAILED at $stamp" >&2
    fi
    find "$backup_dir" -maxdepth 1 -type f -name 'runner-state-*.tar.gz' -mtime +"$keep_days" -delete
  fi

  # The rolling paper (coms-snowdrop) keeps its letters in its own SQLite file and writes a consistent copy of it here
  # every hour. Letters are private: owner-only, like the archives above.
  if [ -s /snowdrop-backup/snowdrop.db ]; then
    partial="$backup_dir/.snowdrop-$stamp.db.partial"
    if cp /snowdrop-backup/snowdrop.db "$partial" && chmod 600 "$partial" && mv "$partial" "$backup_dir/snowdrop-$stamp.db"; then
      chown "$owner" "$backup_dir/snowdrop-$stamp.db" 2>/dev/null || true
      echo "db-backup: wrote snowdrop-$stamp.db"
      # Only next to a new copy: these letters are nowhere else, so failing runs must not age the last good one away.
      find "$backup_dir" -maxdepth 1 -type f -name 'snowdrop-*.db' -mtime +"$keep_days" -delete
    else
      rm -f "$partial"
      echo "db-backup: rolling paper copy FAILED at $stamp" >&2
    fi
  fi

  sleep "$interval"
done
