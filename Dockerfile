FROM node:24-trixie-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg python3-venv ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
RUN chown node:node /app
USER node
ENV PATH=/home/node/venv/bin:$PATH NODE_ENV=production
RUN python3 -m venv /home/node/venv && pip install --no-cache-dir "yt-dlp[default]"
COPY --chown=node:node package*.json ./
RUN npm ci --omit=dev
COPY --chown=node:node src ./src
# YouTube changes break old yt-dlp versions, so every start updates it; a failed update is not fatal.
CMD ["sh", "-c", "pip install -q --no-cache-dir -U 'yt-dlp[default]'; exec node src/index.js"]
