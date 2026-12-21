# Command Post: the web app that runs the agents. See docs/app.md.
FROM node:24-slim
WORKDIR /app
COPY package.json package-lock.json ./
# Install without running the repository's git-hook setup, which has no place in an image.
RUN npm ci --ignore-scripts
COPY . .
ENV HOST=0.0.0.0 PORT=4780
EXPOSE 4780
# Agents' notes, logs and team messages. Keep it on a volume so a restart loses nothing.
VOLUME ["/app/.agent-state"]
CMD ["npx", "tsx", "src/app/server.ts"]
