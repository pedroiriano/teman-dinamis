FROM docker.io/library/node:26.15.0-alpine@sha256:86e5f875d14818ce8131f24a3e8936c20694140045b8f03b645e60534852424e AS web-build
WORKDIR /web
COPY web-client/package*.json ./
RUN npm ci
COPY web-client/ ./
COPY services/form-schema-service/internal/schema/registry.json /services/form-schema-service/internal/schema/registry.json
RUN npm run build

FROM docker.io/library/nginx:1.31.10-alpine-slim@sha256:c293b28729906d97fa5302fce3bd79bd27a3ea9a5d9604e21c6ff0ebf14549fc
# Terapkan perbaikan BusyBox dan OpenSSL dari cabang Alpine yang sama.
RUN apk add --no-cache --upgrade \
    'busybox>=1.37.0-r35' 'busybox-binsh>=1.37.0-r35' 'ssl_client>=1.37.0-r35' \
    'libcrypto3>=3.5.10-r0' 'libssl3>=3.5.10-r0'

# Gateway hanya memakai modul bawaan yang sudah disediakan image slim.
COPY infra/nginx/default.conf /etc/nginx/conf.d/default.conf
COPY --from=web-build /web/dist/ /usr/share/nginx/html/
# Pastikan aset statis dari web-client/public selalu terbaca worker nginx meski host memakai umask 077.
RUN chmod -R a+rX /usr/share/nginx/html && chmod a+r /etc/nginx/conf.d/default.conf

# Periksa sintaks gateway sebelum menggantikan image lokal yang sehat.
RUN nginx -t
