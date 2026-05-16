# CryptoPulse - Multi-Chain DeFi Monitoring Bot

A production-ready, micro-service based DeFi whale tracking bot that monitors Ethereum, Base, Polygon, and Arbitrum mempools for large transactions and alerts users via Telegram.

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────────────┐
│                         CryptoPulse Ecosystem                       │
├─────────────────────────────────────────────────────────────────────┤
│                                                                      │
│  ┌──────────────────────┐         ┌──────────────────────┐         │
│  │   Worker Service     │         │   API/Bot Service    │         │
│  │                      │         │                      │         │
│  │  • WebSocket Listens │         │  • Express.js API    │         │
│  │  • Ethereum Mempool  │────────▶│  • Telegraf Bot      │         │
│  │  • Base Mempool      │  Redis  │  • User Management   │         │
│  │  • Polygon/Arbitrum  │  Pub/Sub│  • Alert Delivery    │         │
│  │  • Whale Detection   │         │                      │         │
│  └──────────────────────┘         └──────────────────────┘         │
│            ▲                                                    ▲   │
│            │                                                    │   │
│            ▼                                                    ▼   │
│  ┌──────────────────────┐         ┌──────────────────────┐         │
│  │     Alchemy RPC      │         │     MongoDB          │         │
│  │   (WebSocket nodes)  │         │   • User Data        │         │
│  └──────────────────────┘         │   • Alert Configs    │         │
│                                   └──────────────────────┘         │
│                                                                      │
└─────────────────────────────────────────────────────────────────────┘
```

## Project Structure

```
crypto-pulse-ai-bot/
├── services/
│   ├── worker/                    # Blockchain monitoring service
│   │   ├── src/
│   │   │   ├── index.js          # Worker entry point
│   │   │   └── services/
│   │   │       ├── blockchain.service.js   # Provider management
│   │   │       └── redis.publisher.js      # Redis pub/sub
│   │   └── package.json
│   │
│   └── api/                       # API and Bot service
│       ├── src/
│       │   ├── server.js          # API entry point
│       │   ├── config/
│       │   │   ├── database.js    # MongoDB singleton
│       │   │   └── redis.js       # Redis singleton
│       │   ├── models/
│       │   │   └── User.model.js  # Mongoose User schema
│       │   ├── repositories/
│       │   │   └── user.repository.js
│       │   ├── services/
│       │   │   ├── user.service.js
│       │   │   └── bot.service.js  # Telegraf bot + Redis subscriber
│       │   ├── controllers/
│       │   │   └── user.controller.js
│       │   ├── middleware/
│       │   │   └── telegramAuth.js  # HMAC-SHA256 validation
│       │   └── routes/
│       │       └── index.js
│       └── package.json
│
├── shared/
│   └── constants/
│       └── index.js               # Shared constants
│
├── .env.example                    # Environment template
├── package.json                    # Monorepo root
└── README.md
```

## Features

### Worker Service
- **Multi-chain support**: Ethereum, Base, Polygon, Arbitrum
- **WebSocket monitoring**: Real-time mempool listening
- **Whale detection**: Configurable thresholds per chain
- **Auto-reconnection**: Exponential backoff on connection drops
- **Redis pub/sub**: Publishes alerts to API service

### API/Bot Service
- **Express.js API**: RESTful endpoints for Mini App
- **Telegraf Bot**: Command-based user interaction
- **Redis subscriptions**: O(1) alert lookup via Hashes
- **Secure authentication**: Telegram Mini App HMAC-SHA256 validation
- **Premium tiers**: Free, Basic, Pro, Enterprise with different limits

## Quick Start

### Prerequisites
- Node.js >= 20.0.0
- MongoDB >= 6.0
- Redis >= 7.0
- Telegram Bot Token
- Alchemy API Key (or other WebSocket RPC provider)

### Installation

1. Clone the repository:
```bash
git clone <repository-url>
cd crypto-pulse-ai-bot
```

2. Install dependencies:
```bash
npm run install:all
```

3. Configure environment:
```bash
cp .env.example .env
# Edit .env with your configuration
```

4. Start services:

**Terminal 1 - Worker Service:**
```bash
npm run dev:worker
```

**Terminal 2 - API/Bot Service:**
```bash
npm run dev:api
```

## Configuration

### Required Environment Variables

| Variable | Description | Example |
|----------|-------------|---------|
| `TELEGRAM_BOT_TOKEN` | Your Telegram bot token | `123456:ABC-DEF...` |
| `MONGODB_URI` | MongoDB connection string | `mongodb://localhost:27017/cryptopulse` |
| `REDIS_URL` | Redis connection string | `redis://localhost:6379` |
| `ETHEREUM_RPC_URL` | Ethereum WebSocket RPC | `wss://eth-mainnet.g.alchemy.com/v2/...` |
| `BASE_RPC_URL` | Base WebSocket RPC | `wss://base-mainnet.g.alchemy.com/v2/...` |

### Optional Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | 3000 | API service port |
| `NODE_ENV` | development | Environment |
| `LOG_LEVEL` | info | Logging level |
| `ENABLED_CHAINS` | ethereum,base | Comma-separated chains to monitor |
| `MINI_APP_URL` | - | Telegram Mini App URL |

## API Endpoints

All endpoints require Telegram Mini App authentication via `X-Telegram-Init-Data` header or `initData` body field.

### User Profile
- `GET /api/user/profile` - Get user profile
- `PATCH /api/user/preferences` - Update preferences

### Alerts
- `GET /api/user/alerts` - List user alerts
- `POST /api/user/alerts` - Create new alert
- `PUT /api/user/alerts/:alertId` - Update alert
- `DELETE /api/user/alerts/:alertId` - Delete alert
- `PATCH /api/user/alerts/:alertId/toggle` - Toggle alert status

### Wallet
- `POST /api/user/wallet` - Link wallet address

### Health
- `GET /health` - Service health check

## Bot Commands

| Command | Description |
|---------|-------------|
| `/start` | Start the bot and register user |
| `/alerts` | View your alerts |
| `/newalert` | Create a new alert (redirects to Mini App) |
| `/wallet` | View/link your wallet |
| `/premium` | View premium plans |
| `/stats` | View your statistics |
| `/help` | Get help information |

## Premium Tiers

| Tier | Price | Alerts | Chains |
|------|-------|--------|--------|
| Free | $0 | 3 | Ethereum |
| Basic | $5/mo | 10 | Ethereum, Base |
| Pro | $15/mo | 50 | All chains |
| Enterprise | Custom | Unlimited | All chains |

## Security

### Telegram Mini App Authentication

The API uses HMAC-SHA256 signature verification to authenticate requests from the Telegram Mini App:

1. Client sends `initData` from Telegram WebApp
2. Server validates using bot token as secret key
3. Checks auth date to prevent replay attacks (24h window)
4. Uses constant-time comparison for hash verification

Implementation in `services/api/src/middleware/telegramAuth.js`.

### Rate Limiting

- IP-based rate limiting: 100 requests per 15 minutes
- Per-endpoint rate limiting for alert operations
- Redis-based rate limiting for authenticated users

## Deployment

### Using Docker

```bash
# Build and run with Docker Compose
docker-compose up -d
```

### Manual Deployment

1. Set up MongoDB and Redis (or use managed services)
2. Configure environment variables
3. Deploy worker and api services separately

```bash
# Worker service
cd services/worker
npm install
npm start

# API service
cd services/api
npm install
npm start
```

### Recommended Hosting

- **Worker**: Close to blockchain nodes (AWS us-east-1, etc.)
- **API**: Close to users or Telegram servers
- **MongoDB**: MongoDB Atlas
- **Redis**: Redis Cloud or AWS ElastiCache

## Monitoring

### Health Checks

- API: `GET /health`
- Returns: Database, Redis, Bot status

### Logging

Uses `pino` for structured logging. Configure `LOG_LEVEL` environment variable.

### Metrics

The worker logs statistics every 60 seconds:
- Transactions monitored
- Whale alerts detected
- Blocks processed
- Reconnection count

## License

MIT License - See LICENSE file for details

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Submit a pull request

## Support

For issues and questions, please open a GitHub issue or contact support.
