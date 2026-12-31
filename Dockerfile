# Build: install everything and produce Next's self-contained server.
FROM node:24-alpine AS build
WORKDIR /app
# toolchain for better-sqlite3, in case no prebuilt binary fits
RUN apk add --no-cache python3 make g++
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

# Run: just the standalone server, its static files and the migrations.
FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
COPY --from=build /app/drizzle ./drizzle
COPY --from=build /app/scripts ./scripts
# import-recipes.mjs reads amounts the way the site does
COPY --from=build /app/src/features/recipes/lib/recipe-measurements.mjs ./src/features/recipes/lib/
EXPOSE 3000
CMD ["node", "server.js"]
