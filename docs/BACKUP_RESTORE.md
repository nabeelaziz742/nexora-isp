# Database backup and restore

## What runs
The `db-backup` service in `deploy/docker-compose.yml` dumps the Postgres database
every day at 21:00 UTC (02:00 Pakistan time), plus once when it starts if today has
no dump. Files go to `/opt/nexora/backups/nexora_YYYYMMDD_HHMMSS.dump` on the server.
Dumps older than 14 days are deleted (`BACKUP_KEEP_DAYS`).

These backups live on the same server. Copy them somewhere else now and then
(your computer, Google Drive) until an off-site copy is automated.

## Check it is working
```
cd /opt/nexora
docker compose ps db-backup
docker compose logs db-backup --tail 20     # expect "[backup] ok ..."
ls -lh backups/
```

## Copy the latest backup to your computer
From your computer (needs SSH to the server):
```
scp root@159.65.148.212:/opt/nexora/backups/nexora_*.dump .
```
Without SSH: DigitalOcean > Droplet > Access > Launch Droplet Console, then
`ls -lh /opt/nexora/backups/`.

## Restore (replaces ALL current data with the backup)
Take a fresh backup first so you can undo:
```
cd /opt/nexora
docker compose exec db-backup sh -c 'pg_dump -Fc -f /backups/before_restore.dump'
```
Stop the app so nothing writes during the restore:
```
docker compose stop backend celery celery-beat
```
Restore (pick the file you want):
```
docker compose exec db-backup sh -c 'pg_restore --clean --if-exists --no-owner -d "$PGDATABASE" /backups/nexora_YYYYMMDD_HHMMSS.dump'
```
Start the app again:
```
docker compose start backend celery celery-beat
```
