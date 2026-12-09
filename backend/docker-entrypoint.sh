#!/bin/sh
set -e

# Only the web container runs migrations / collectstatic. Celery and other
# commands pass straight through so they don't race the web container.
if [ "$1" = "gunicorn" ]; then
  echo "Running migrations..."
  python manage.py migrate --noinput
  python manage.py collectstatic --noinput
fi

exec "$@"
