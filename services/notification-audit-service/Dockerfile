FROM docker.io/library/golang:1.27.5-alpine@sha256:116c17d8c68fa18fe4d06e6701246279c4640780f2b45d91282fa33b3bc8e3b1 AS builder
WORKDIR /src
COPY contracts/ /contracts/
COPY services/notification-audit-service/go.mod services/notification-audit-service/go.sum ./
RUN go mod edit -replace=teman-dinamis/contracts=/contracts && go mod download
COPY services/notification-audit-service/cmd/ ./cmd/
RUN go test ./... && CGO_ENABLED=0 go build -trimpath -o /out/notification ./cmd/server

FROM scratch
COPY --from=builder /out/notification /notification
COPY --from=builder /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
USER 65532:65532
ENTRYPOINT ["/notification"]
