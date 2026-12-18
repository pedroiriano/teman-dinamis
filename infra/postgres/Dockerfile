ARG POSTGRES_BASE=docker.io/library/postgres:18.7-alpine3.24@sha256:ac1095d3d8f13389d89c7e136adc59e9052b550bb5be1cd5f32348e81502a35a

FROM ${POSTGRES_BASE}
LABEL org.opencontainers.image.description="PostgreSQL 18.7 Alpine 3.24 hardened runtime with su-exec for Teman Dinamis"

# Pertahankan privilege drop serta perbaikan libxml2, BusyBox, dan krb5 dari cabang Alpine resmi.
RUN set -eux; \
    apk add --no-cache --upgrade su-exec 'libxml2>=2.13.9-r3' \
        'busybox>=1.37.0-r35' 'busybox-binsh>=1.37.0-r35' 'ssl_client>=1.37.0-r35' \
        'krb5-libs>=1.22.4-r0'; \
    entrypoint=/usr/local/bin/docker-entrypoint.sh; \
    test "$(grep -Fc 'exec gosu postgres "$BASH_SOURCE" "$@"' "$entrypoint")" = 1; \
    sed -i 's/exec gosu postgres /exec su-exec postgres /' "$entrypoint"; \
    rm /usr/local/bin/gosu; \
    test "$(su-exec postgres id -un)" = postgres; \
    bash -n "$entrypoint"; \
    postgres --version
