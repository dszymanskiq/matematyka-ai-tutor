#!/bin/sh
set -eu

if [ -z "${APP_KEY:-}" ] && [ ! -f .env ]; then
    env_path=/var/lib/matematyka-ai/.env
    if [ ! -s "$env_path" ]; then
        app_key=$(php artisan key:generate --show --no-ansi)
        (umask 077; printf 'APP_KEY=%s\n' "$app_key" > "$env_path")
    fi
    ln -s "$env_path" .env
fi

php artisan migrate --force --no-interaction

if [ -n "${DEMO_EMAIL:-}${DEMO_PASSWORD:-}" ]; then
    php artisan db:seed --force --no-interaction
fi

exec php artisan serve --host=0.0.0.0 --port=8000 --no-reload
