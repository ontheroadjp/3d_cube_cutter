FROM node:24-trixie-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
CMD ["npm", "run", "build", "--", "--watch", "--preserveWatchOutput"]
