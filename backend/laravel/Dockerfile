FROM composer:2 AS dependencies

WORKDIR /app
COPY composer.json composer.lock ./
RUN composer install --no-dev --no-interaction --no-progress --prefer-dist --no-scripts --no-autoloader
COPY . .
RUN composer dump-autoload --no-dev --no-interaction

FROM php:8.4-cli

WORKDIR /app
ENV APP_NAME=matematyka.ai \
    APP_ENV=local \
    DB_DATABASE=/var/lib/matematyka-ai/database.sqlite \
    LOG_CHANNEL=stderr

COPY . .
COPY --from=dependencies /app/vendor ./vendor
COPY --from=dependencies /app/bootstrap/cache/ ./bootstrap/cache/
RUN mkdir -p /var/lib/matematyka-ai storage/app/private storage/app/public storage/framework/cache/data \
    storage/framework/sessions storage/framework/views storage/logs

CMD ["sh", "docker/start.sh"]
