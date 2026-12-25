# The rolling paper (롤링 페이퍼), made by club member 서영민 and served under
# /snowdrop/. The jar is built from our own copy of the source, attached to a release of this repository, and pinned here
# by checksum: a release asset that changes afterwards fails the build. How to update it: docs/rolling-paper.md.
FROM eclipse-temurin:21-jre-alpine

# Before ADD on purpose: newer BuildKit (the server's 0.34) gives a directory that ADD creates the --chmod of the file,
# and nobody but root can enter a 644 directory.
WORKDIR /app
ADD --checksum=sha256:8e9da4222964d44453e1eec737f5d2794abda30e19cb0b808920547726b5df99 --chmod=644 \
    https://github.com/kw-coms/coms-website/releases/download/snowdrop-coms-v9/server-all.jar /app/server.jar

# The three volumes of docker-compose.yml. Docker gives an empty volume the owner of the directory it is mounted on.
# Group 101 is the backend's app user (backend/Dockerfile): the app writes its login secret 0640, for that group to read.
RUN addgroup -S -g 101 site && adduser -S -D -H -u 10020 -G site snowdrop && \
    mkdir -p /data /sso /backup && chown snowdrop:site /data /sso /backup && chmod 700 /data /backup && chmod 750 /sso

USER snowdrop
# Fails the build, not the start, when the app's user cannot read the jar.
RUN test -r /app/server.jar
EXPOSE 8080
ENTRYPOINT ["java", "-Xmx256m", "-XX:+ExitOnOutOfMemoryError", "-jar", "/app/server.jar"]
