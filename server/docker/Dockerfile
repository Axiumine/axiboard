# SPDX-License-Identifier: GPL-3.0-only
# Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
# Axiboard Server in a container, from the tar.gz of a release (.github/workflows/server-image.yml). No agent is in
# the image: they are installed in the home folder, which is a volume and keeps them with the data and the projects.
#
#   docker run -dit --name axiboard -v axiboard:/home/axiboard ghcr.io/axiumine/axiboard-server
#   docker attach axiboard        # leave it with ctrl+p ctrl+q: it goes on running
#
# The build context holds the archives: docker build -f server/docker/Dockerfile <folder with the tar.gz>

FROM debian:13-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979 AS unpack
ARG TARGETARCH
COPY Axiboard-Server-*.tar.gz /tmp/
RUN set -eu; arch=$TARGETARCH; if [ "$arch" = amd64 ]; then arch=x64; fi; \
    mkdir /opt/Axiboard-Server; \
    tar -xzf /tmp/Axiboard-Server-*-linux-"$arch".tar.gz -C /opt/Axiboard-Server --strip-components=1

FROM debian:13-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979
# libatomic1 for the Node of the program; tini reaps the processes that sessions leave behind, as process 1 must.
# curl and the certificates are what the agents' own installers need.
# hadolint ignore=DL3008
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl git libatomic1 openssh-client ripgrep tini tmux \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --create-home --uid 1000 --shell /bin/bash axiboard
COPY --from=unpack /opt/Axiboard-Server /opt/Axiboard-Server
RUN ln -s /opt/Axiboard-Server/bin/axiboard-server /usr/local/bin/axiboard-server

ENV AXIBOARD_SERVER_INSTALL=docker \
    LANG=C.UTF-8 \
    TERM=xterm-256color \
    COLORTERM=truecolor \
    PATH=/home/axiboard/.local/bin:/home/axiboard/.opencode/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
USER axiboard
WORKDIR /home/axiboard
VOLUME ["/home/axiboard"]
ENTRYPOINT ["/usr/bin/tini", "--", "/usr/local/bin/axiboard-server"]
