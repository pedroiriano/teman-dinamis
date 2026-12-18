FROM docker.io/library/golang:1.27.5-alpine@sha256:116c17d8c68fa18fe4d06e6701246279c4640780f2b45d91282fa33b3bc8e3b1 AS builder
WORKDIR /src
COPY contracts/ /contracts/
COPY services/form-schema-service/go.mod services/form-schema-service/go.sum ./
RUN go mod edit -replace=teman-dinamis/contracts=/contracts
RUN go mod download
COPY services/form-schema-service/cmd/ ./cmd/
COPY services/form-schema-service/internal/ ./internal/
RUN go test ./... && CGO_ENABLED=0 go build -trimpath -o /out/form-schema ./cmd/server

FROM scratch
COPY --from=builder /out/form-schema /form-schema
COPY --from=builder /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
USER 65532:65532
ENTRYPOINT ["/form-schema"]
