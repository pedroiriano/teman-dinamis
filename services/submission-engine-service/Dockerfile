FROM docker.io/library/golang:1.27.5-alpine@sha256:116c17d8c68fa18fe4d06e6701246279c4640780f2b45d91282fa33b3bc8e3b1 AS builder
WORKDIR /src
COPY contracts/ /contracts/
COPY services/submission-engine-service/go.mod services/submission-engine-service/go.sum ./
RUN go mod edit -replace=teman-dinamis/contracts=/contracts
RUN go mod download
COPY services/submission-engine-service/cmd/ ./cmd/
COPY services/submission-engine-service/internal/ ./internal/
COPY services/form-schema-service/internal/schema/testdata/f22.json services/form-schema-service/internal/schema/testdata/r32.json /fixtures/
RUN SCHEMA_FIXTURE_DIR=/fixtures go test ./... && CGO_ENABLED=0 go build -trimpath -o /out/submission-engine ./cmd/server

FROM scratch
COPY --from=builder /out/submission-engine /submission-engine
USER 65532:65532
ENTRYPOINT ["/submission-engine"]
