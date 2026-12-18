FROM docker.io/library/golang:1.27.5-alpine@sha256:116c17d8c68fa18fe4d06e6701246279c4640780f2b45d91282fa33b3bc8e3b1 AS builder
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY cmd/ ./cmd/
COPY internal/ ./internal/
RUN go test ./... && CGO_ENABLED=0 go build -trimpath -o /out/iam ./cmd/server

FROM scratch
COPY --from=builder /out/iam /iam
USER 65532:65532
ENTRYPOINT ["/iam"]
