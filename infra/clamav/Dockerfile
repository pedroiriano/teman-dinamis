FROM docker.io/clamav/clamav:1.5.5@sha256:46eb6eaa5c37f92e472b9347090a5bb09f6d2ed57a0fce36af0843ddea98eddd

# Preserve the upstream entrypoint and bundled signatures while fixing CVE-2026-86144 and CVE-2026-124747.
RUN apk add --no-cache --upgrade 'libxml2>=2.13.9-r3' \
    'busybox>=1.38.0-r12' 'busybox-binsh>=1.38.0-r12' 'ssl_client>=1.38.0-r12'
