# The rolling paper (롤링 페이퍼), made by club member 서영민 (github.com/ym2413-opll/snowdrop) and served under
# /snowdrop/. The jar is built from the `coms` branch of our fork, https://github.com/kw-coms/snowdrop, and pinned here
# by checksum: a release asset that changes afterwards fails the build. How to update it: docs/rolling-paper.md.
FROM eclipse-temurin:21-jre-alpine

# Before ADD on purpose: newer BuildKit (the server's 0.34) gives a directory that ADD creates the --chmod of the file,
# and nobody but root can enter a 644 directory.
WORKDIR /app
ADD --checksum=sha256:14acdbcf4f6e6f186b637513c3833b18519ddffb96a452ae049c25e55196253b --chmod=644 \
    https://github.com/kw-coms/snowdrop/releases/download/coms-v7/server-all.jar /app/server.jar

# The three volumes of docker-compose.yml. Docker gives an empty volume the owner of the directory it is mounted on.
# Group 101 is the backend's app user (backend/Dockerfile): the app writes its login secret 0640, for that group to read.
RUN addgroup -S -g 101 site && adduser -S -D -H -u 10020 -G site snowdrop && \
    mkdir -p /data /sso /backup && chown snowdrop:site /data /sso /backup && chmod 700 /data /backup && chmod 750 /sso

USER snowdrop
# Fails the build, not the start, when the app's user cannot read the jar.
RUN test -r /app/server.jar
EXPOSE 8080
ENTRYPOINT ["java", "-Xmx256m", "-XX:+ExitOnOutOfMemoryError", "-jar", "/app/server.jar"]
