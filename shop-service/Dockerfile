FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-lxml ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /srv/shop
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY *.mjs xsd.py ./
COPY public/ public/
COPY hosting/ hosting/
USER 1000:1000
ENV HOSTING_DIR=/data/stores
EXPOSE 3081
CMD ["node","ha.mjs"]
