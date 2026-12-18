#!/bin/sh
set -eu

config=/etc/nginx/conf.d/default.conf
cp /td-nginx-default.conf "$config"
# Podman mendaftarkan alias layanan di DNS jaringan kontainer. Ambil alamat
# resolver dari jaringan aktual agar pergantian IP upstream tetap dideteksi.
resolver=$(awk '$1 == "nameserver" && $2 ~ /^[0-9.]+$/ {print $2; exit}' /etc/resolv.conf)
[ -n "$resolver" ]
sed -Ei "s/(resolver )[0-9.]+( valid=5s ipv6=off;)/\1${resolver}\2/" "$config"

port=${TD_LOCAL_PORT:?Port lokal diperlukan}
case "$port" in *[!0-9]*|??????*) exit 1 ;; esac
[ "$port" -ge 1 ] && [ "$port" -le 65535 ] || exit 1
mkdir -p /etc/nginx/td-origin
# Pertahankan pemeriksaan Origin layanan. Hanya permintaan same-origin dari
# alias persis yang dipetakan ke origin kanonis. Tolak silang kedua alamat.
printf '"localhost:%s|http://localhost:%s" "http://127.0.0.1:%s";\n"localhost:%s|http://127.0.0.1:%s" "";\n' \
    "$port" "$port" "$port" "$port" "$port" > /etc/nginx/td-origin/local.conf
nginx -t
exec /docker-entrypoint.sh "$@"
