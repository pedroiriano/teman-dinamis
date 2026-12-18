FROM docker.io/library/golang:1.27.5-alpine@sha256:116c17d8c68fa18fe4d06e6701246279c4640780f2b45d91282fa33b3bc8e3b1 AS builder
WORKDIR /src
COPY contracts/ /contracts/
COPY services/analytics-aggregation-service/go.mod services/analytics-aggregation-service/go.sum ./
RUN go mod edit -replace=teman-dinamis/contracts=/contracts && go mod download
COPY services/analytics-aggregation-service/cmd/ ./cmd/
RUN go test ./... && CGO_ENABLED=0 go build -trimpath -o /out/analytics ./cmd/server

FROM scratch
COPY --from=builder /out/analytics /analytics
COPY --from=builder /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
USER 65532:65532
ENTRYPOINT ["/analytics"]
