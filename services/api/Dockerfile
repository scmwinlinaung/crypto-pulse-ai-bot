# Base image
FROM node:20-alpine

# Set working directory
WORKDIR /app

# Copy root package files for workspace configuration
COPY package*.json ./
COPY services/api/package*.json ./services/api/

# Install dependencies
RUN npm ci --workspaces --include=workspace:@crypto-pulse/api

# Copy service source code preserving monorepo structure
COPY services/api ./services/api
COPY services/api/public ./services/api/public
COPY shared ./shared

# Create logs directory and shared symlink for imports
RUN mkdir -p logs && ln -sf /app/shared /app/services/shared

# Expose port
EXPOSE 3000

# Health check
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD node -e "require('http').get('http://localhost:3000/health', (r) => process.exit(r.statusCode === 200 ? 0 : 1))"

# Start the application
CMD ["node", "services/api/src/server.js"]
