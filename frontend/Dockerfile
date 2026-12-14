FROM node:22-bookworm-slim

WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 \
    LARAVEL_URL=http://laravel:8000 \
    TUTOR_URL=http://tutor:8000

COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

CMD ["npm", "start", "--", "--hostname", "0.0.0.0"]
