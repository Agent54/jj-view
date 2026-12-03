# syntax=docker/dockerfile:1

FROM ubuntu:26.04 AS web-build
ARG NODE_VERSION=24.22.2
ARG PNPM_VERSION=11
ARG TARGETARCH
ENV DEBIAN_FRONTEND=noninteractive
RUN set -eux; \
    apt-get update; \
    apt-get install -y --no-install-recommends \
        ca-certificates curl git xz-utils libatomic1 libstdc++6; \
    rm -rf /var/lib/apt/lists/*
# Install Node.js 24 (matching xe-agent-base.Dockerfile on ubuntu:26.04).
RUN set -eux; \
    case "${TARGETARCH:-$(dpkg --print-architecture)}" in \
        amd64) node_arch=x64 ;; \
        arm64) node_arch=arm64 ;; \
        *) echo "Unsupported architecture: ${TARGETARCH:-$(dpkg --print-architecture)}" >&2; exit 1 ;; \
    esac; \
    archive="node-v${NODE_VERSION}-linux-${node_arch}.tar.xz"; \
    curl -fsSLO --retry 3 "https://nodejs.org/dist/v${NODE_VERSION}/${archive}"; \
    curl -fsSLO --retry 3 "https://nodejs.org/dist/v${NODE_VERSION}/SHASUMS256.txt"; \
    grep " ${archive}$" SHASUMS256.txt | sha256sum --check -; \
    tar -xJf "$archive" -C /usr/local --strip-components=1; \
    rm -f "$archive" SHASUMS256.txt; \
    npm install --global "pnpm@${PNPM_VERSION}"; \
    npm cache clean --force; \
    node --version; pnpm --version
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY web/package.json ./web/package.json
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY . .
RUN pnpm prepare && pnpm build:web:prod

FROM golang:1.25-bookworm AS server-build
WORKDIR /app
COPY go.mod go.sum ./
RUN go mod download
COPY --from=web-build /app/cmd ./cmd
COPY internal ./internal
COPY scripts ./scripts
COPY --from=web-build /app/web ./web
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/jj-view ./cmd/jj-view

FROM ubuntu:26.04 AS runtime
ARG JJ_VERSION=0.47.1
ARG TARGETARCH
ENV DEBIAN_FRONTEND=noninteractive
LABEL org.opencontainers.image.source="https://github.com/brychanrobot/jj-view"
RUN set -eux; \
    apt-get update; \
    apt-get install -y --no-install-recommends \
        ca-certificates curl git openssh-client; \
    rm -rf /var/lib/apt/lists/*
# Pin jj and verify the official Linux release for each architecture.
RUN set -eux; \
    case "${TARGETARCH:-$(dpkg --print-architecture)}" in \
        amd64) arch=x86_64; checksum=d4b657f622ee50929c8916466dfa3d6a6c17a0a32b50e7b2c793707ec9ebcad7 ;; \
        arm64) arch=aarch64; checksum=0f300e1576de8dabe0a9dedf0b87ae44f8accea5cf54d9a342a51061c1fb1bcd ;; \
        *) echo "Unsupported architecture: ${TARGETARCH:-$(dpkg --print-architecture)}" >&2; exit 1 ;; \
    esac; \
    curl -fsSL --retry 3 \
        "https://github.com/jj-vcs/jj/releases/download/v${JJ_VERSION}/jj-v${JJ_VERSION}-${arch}-unknown-linux-musl.tar.gz" \
        -o /tmp/jj.tar.gz; \
    echo "${checksum}  /tmp/jj.tar.gz" | sha256sum -c -; \
    mkdir -p /tmp/jj; \
    tar -xzf /tmp/jj.tar.gz -C /tmp/jj; \
    install -m 0755 /tmp/jj/jj /usr/local/bin/jj; \
    rm -rf /tmp/jj /tmp/jj.tar.gz; \
    git config --system safe.directory '*'; \
    jj --version
COPY --from=server-build /out/jj-view /usr/local/bin/jj-view
# Reuse UID/GID 1000 (Ubuntu 26.04 ships UID 1000 as `ubuntu`) as `jj-view`
# so ownership matches the VM's /storage/workspaces directory (1000:1000).
RUN set -eux; \
    if getent group 1000 >/dev/null; then \
        existing_group="$(getent group 1000 | cut -d: -f1)"; \
        [ "$existing_group" = "jj-view" ] || groupmod -n jj-view "$existing_group"; \
    else \
        groupadd --gid 1000 jj-view; \
    fi; \
    if getent passwd 1000 >/dev/null; then \
        existing_user="$(getent passwd 1000 | cut -d: -f1)"; \
        [ "$existing_user" = "jj-view" ] || usermod -l jj-view -d /home/jj-view -m -s /bin/bash "$existing_user"; \
    else \
        useradd --uid 1000 --gid 1000 --home-dir /home/jj-view --create-home --shell /bin/bash jj-view; \
    fi; \
    install -d -o jj-view -g jj-view /home/jj-view/.config/jj-view /home/jj-view/.config/jj /workspace /stacks; \
    printf '[git]\ncolocate = true\n' > /home/jj-view/.config/jj/config.toml; \
    chown -R jj-view:jj-view /home/jj-view
ENV HOME=/home/jj-view \
    XE_WORKSPACE_ROOT=/workspace
USER jj-view
WORKDIR /workspace
EXPOSE 8080
ENTRYPOINT ["jj-view"]
CMD ["--repo=/workspace", "--host=0.0.0.0", "--no-open", "--user-data-dir=/home/jj-view/.config/jj-view", "--session-token-file=/home/jj-view/.config/jj-view/session-token"]
