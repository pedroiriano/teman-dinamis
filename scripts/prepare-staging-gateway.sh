#!/bin/sh
set -eu

if [ "$#" -ne 2 ]; then
    printf '%s\n' 'Gunakan prepare-staging-gateway.sh SUMBER TUJUAN' >&2
    exit 2
fi

source_config=$1
staging_config=$2
temporary_config=$(mktemp "${staging_config}.XXXXXX")
trap 'rm -f -- "$temporary_config"' EXIT

# Windows dapat mengarsipkan konfigurasi dengan CRLF. Normalisasi sebelum
# mencari listener agar port HTTPS terpasang persis sekali.
awk '
    {
        sub(/\r$/, "")
        print
    }
    /^[[:space:]]*listen 8080;$/ {
        listeners++
        print "    listen 8443 ssl;"
        print "    ssl_certificate /etc/nginx/td-tls/server.crt;"
        print "    ssl_certificate_key /etc/nginx/td-tls/server.key;"
    }
    /^[[:space:]]*listen[[:space:]]+8443([[:space:]]|;)/ {
        existing_tls++
    }
    END {
        if (listeners != 1 || existing_tls != 0) {
            print "Listener sumber Staging tidak sesuai." > "/dev/stderr"
            exit 1
        }
    }
' "$source_config" >"$temporary_config"

mv -f -- "$temporary_config" "$staging_config"
