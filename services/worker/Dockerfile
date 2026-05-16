# Base image
FROM node:20-alpine

# Set working directory
WORKDIR /app

# Copy root package files for workspace configuration
COPY package*.json ./
COPY services/worker/package*.json ./services/worker/

# Install dependencies
RUN npm ci --workspaces --include=workspace:@crypto-pulse/worker

# Copy service source code preserving monorepo structure
COPY services/worker ./services/worker
COPY shared ./shared

# Create logs directory and shared symlink for imports
RUN mkdir -p logs && ln -sf /app/shared /app/services/shared

# Health check
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD node -e "process.exit(0)"

# Start the application
CMD ["node", "services/worker/src/index.js"]
