# SPDX-License-Identifier: GPL-3.0-only
# Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
# Axiboard Server in a container, from the tar.gz of a release (.github/workflows/server-image.yml). No agent is in
# the image: they are installed in the home folder, which is a volume and keeps them with the data and the projects.
#
#   docker run -d --name axiboard --stop-timeout 30 -v axiboard:/home/axiboard ghcr.io/axiumine/axiboard-server
#   docker exec -it axiboard axiboard     # leave with ctrl+\ then d: it goes on running
#
# For the access from a phone, add --network host to docker run: the server then listens on the host's own addresses
# (port 47200 by default), which the pairing code holds (docs/guide.md, SECURITY.md).
#
# The build context holds the archives, and the files of this folder come as a context of their own:
#   docker build -f server/docker/Dockerfile --build-context docker=server/docker <folder with the tar.gz>

FROM debian:13-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979 AS unpack
ARG TARGETARCH
COPY Axiboard-Server-*.tar.gz /tmp/
RUN set -eu; arch=$TARGETARCH; if [ "$arch" = amd64 ]; then arch=x64; fi; \
    mkdir /opt/Axiboard-Server; \
    tar -xzf /tmp/Axiboard-Server-*-linux-"$arch".tar.gz -C /opt/Axiboard-Server --strip-components=1

FROM debian:13-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979
# libatomic1 for the Node of the program, procps for the Processes view; tini reaps the processes that sessions leave
# behind, as process 1 must. curl and the certificates are what the agents' own installers need.
# hadolint ignore=DL3008
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl git libatomic1 openssh-client procps ripgrep tini tmux \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --create-home --uid 1000 --shell /bin/bash axiboard
COPY --from=unpack /opt/Axiboard-Server /opt/Axiboard-Server
COPY --from=docker --chmod=755 entrypoint.sh /usr/local/lib/axiboard/entrypoint
COPY --from=docker --chmod=755 run.sh /usr/local/lib/axiboard/run
COPY --from=docker --chmod=644 tmux.conf /usr/local/lib/axiboard/tmux.conf
COPY --from=docker --chmod=755 axiboard.sh /usr/local/bin/axiboard
COPY --from=docker --chmod=644 profile.sh /etc/profile.d/axiboard.sh
RUN ln -s /opt/Axiboard-Server/bin/axiboard-server /usr/local/bin/axiboard-server

# A folder that PATH adds here goes in profile.sh too, for the login shells.
ENV AXIBOARD_SERVER_INSTALL=docker \
    LANG=C.UTF-8 \
    TERM=xterm-256color \
    COLORTERM=truecolor \
    PATH=/home/axiboard/.local/bin:/home/axiboard/.opencode/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
USER axiboard
WORKDIR /home/axiboard
VOLUME ["/home/axiboard"]
ENTRYPOINT ["/usr/bin/tini", "--", "/usr/local/lib/axiboard/entrypoint"]
