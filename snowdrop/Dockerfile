# The rolling paper (롤링 페이퍼), made by club member 서영민 (github.com/ym2413-opll/snowdrop) and served under
# /snowdrop/. The jar is built from the `coms` branch of our fork, https://github.com/kw-coms/snowdrop, and pinned here
# by checksum: a release asset that changes afterwards fails the build. How to update it: docs/rolling-paper.md.
FROM eclipse-temurin:21-jre-alpine

ADD --checksum=sha256:0000000000000000000000000000000000000000000000000000000000000000 --chmod=644 \
    https://github.com/kw-coms/snowdrop/releases/download/coms-v1/server-all.jar /app/server.jar

# The three volumes of docker-compose.yml. Docker gives an empty volume the owner of the directory it is mounted on.
# Group 101 is the backend's app user (backend/Dockerfile): the app writes its login secret 0640, for that group to read.
RUN addgroup -S -g 101 site && adduser -S -D -H -u 10020 -G site snowdrop && \
    mkdir -p /data /sso /backup && chown snowdrop:site /data /sso /backup && chmod 700 /data /backup && chmod 750 /sso

USER snowdrop
WORKDIR /app
EXPOSE 8080
ENTRYPOINT ["java", "-Xmx256m", "-XX:+ExitOnOutOfMemoryError", "-jar", "/app/server.jar"]
