FROM eclipse-temurin:21-jdk-alpine AS build

WORKDIR /app

COPY gradlew build.gradle settings.gradle ./
COPY gradle ./gradle

RUN chmod +x ./gradlew

RUN --mount=type=cache,id=coms-backend-gradle,target=/root/.gradle,sharing=locked \
    for attempt in 1 2 3 4 5; do \
      if ./gradlew --version --no-daemon; then exit 0; fi; \
      sleep $((attempt * 15)); \
    done; \
    exit 1

COPY src ./src

RUN --mount=type=cache,id=coms-backend-gradle,target=/root/.gradle,sharing=locked \
    for attempt in 1 2 3 4 5; do \
      if ./gradlew clean test --tests com.coms.backend.MigrationVersionTest bootJar --no-daemon; then exit 0; fi; \
      # Maven Central answers 429 for a minute or more at a time: three tries inside one minute all met it.
      # Files already fetched stay in the cache mount, so each try has less left to download. A real failure fails five times.
      [ "$attempt" = 5 ] || sleep $((attempt * 45)); \
    done; \
    exit 1


FROM eclipse-temurin:21-jre-alpine

WORKDIR /app

# gid 101 on purpose: the study runner's socket (/run/coms-study/run.sock, mode 0660) belongs to group 101, and the
# app asks it how many algorithm problems a member solved. su-exec drops docker's group_add, so the app user's own
# group has to be 101. If the base image ever takes gid 101, this line fails the build instead of failing silently.
# BACKUP_READ_GID: spring also joins a dedicated group that may read the daily DB dumps (read-only mount in
# docker-compose.yml) for the encrypted backup mail. Baked in because su-exec drops group_add. It is the same
# value scripts/db-backup.sh chgrps the dumps to (COMS_BACKUP_READ_GID); changing it means rebuilding the image.
# gid 64990 = the host's coms-labd group (labd/deploy/README.md): CTF live labs, labd.sock (0660) and the shared secret
# /etc/coms-labd/labd-secret (0640), both mounted read-only in docker-compose.yml. Baked in for the same su-exec reason.
ARG BACKUP_READ_GID=23117
RUN apk add --no-cache su-exec && \
    addgroup -S -g 101 spring && adduser -S spring -G spring && \
    addgroup -S -g "$BACKUP_READ_GID" backupread && addgroup spring backupread && \
    addgroup -S -g 64990 coms-labd && addgroup spring coms-labd

COPY --from=build /app/build/libs/*.jar app.jar
COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

RUN mkdir -p /app/data /app/uploads && chown -R spring:spring /app/data

EXPOSE 8080

ENTRYPOINT ["/entrypoint.sh"]
