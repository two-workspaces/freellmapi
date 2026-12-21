FROM ghcr.io/tashfeenahmed/freellmapi:v0.16.80
COPY railway-start.mjs /app/railway-start.mjs
CMD ["node", "/app/railway-start.mjs"]
