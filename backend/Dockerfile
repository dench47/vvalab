# Прод-сборка: фронт (Vite) + бэкенд (Go) → один бинарник с вшитым SPA.
FROM node:20-alpine AS ui
WORKDIR /ui
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM golang:1.25-alpine AS build
WORKDIR /src
COPY backend/go.mod backend/go.sum ./
RUN go mod download
COPY backend/ ./
COPY --from=ui /ui/dist ./internal/web/dist
RUN CGO_ENABLED=0 go build -o /valschool ./cmd/server \
 && CGO_ENABLED=0 go build -o /create-teacher ./cmd/create-teacher

FROM alpine:3.20
RUN apk add --no-cache python3 py3-pip ffmpeg ca-certificates \
 && pip3 install --no-cache-dir --break-system-packages edge-tts
WORKDIR /srv
COPY --from=build /valschool .
COPY --from=build /create-teacher .
EXPOSE 8585
ENTRYPOINT ["./valschool"]
