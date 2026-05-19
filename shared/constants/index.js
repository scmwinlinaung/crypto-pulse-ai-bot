/**
 * Shared constants for CryptoPulse services
 */

// Supported blockchain networks (EVM and non-EVM chains)
export const CHAINS = {
  BITCOIN: 'bitcoin',
  ETHEREUM: 'ethereum',
  BASE: 'base',
  POLYGON: 'polygon',
  ARBITRUM: 'arbitrum',
  OPTIMISM: 'optimism',
  AVALANCHE: 'avalanche',
  SOLANA: 'solana',
  POLYGON_MUMBAI: 'polygon_mumbai',
  ARBITRUM_GOERLI: 'arbitrum_goerli',
  OPTIMISM_GOERLI: 'optimism_goerli'
};

// Chain configuration with RPC endpoints
export const CHAIN_CONFIG = {
  [CHAINS.BITCOIN]: {
    name: 'Bitcoin Mainnet',
    rpc: process.env.BITCOIN_RPC_URL || 'http://127.0.0.1:8332',
    rpcUser: process.env.BITCOIN_RPC_USER || 'bitcoin',
    rpcPassword: process.env.BITCOIN_RPC_PASSWORD || 'password',
    chainId: 0,
    nativeToken: 'BTC',
    whaleThreshold: '10' // BTC
  },
  [CHAINS.ETHEREUM]: {
    name: 'Ethereum Mainnet',
    rpc: process.env.ETHEREUM_RPC_URL || 'wss://eth-mainnet.g.alchemy.com/v2/',
    chainId: 1,
    nativeToken: 'ETH',
    whaleThreshold: '10' // ETH
  },
  [CHAINS.BASE]: {
    name: 'Base Mainnet',
    rpc: process.env.BASE_RPC_URL || 'wss://base-mainnet.g.alchemy.com/v2/',
    chainId: 8453,
    nativeToken: 'ETH',
    whaleThreshold: '5' // ETH
  },
  [CHAINS.POLYGON]: {
    name: 'Polygon Mainnet',
    rpc: process.env.POLYGON_RPC_URL || 'wss://polygon-mainnet.g.alchemy.com/v2/',
    chainId: 137,
    nativeToken: 'MATIC',
    whaleThreshold: '10000' // MATIC
  },
  [CHAINS.ARBITRUM]: {
    name: 'Arbitrum One',
    rpc: process.env.ARBITRUM_RPC_URL || 'wss://arb-mainnet.g.alchemy.com/v2/',
    chainId: 42161,
    nativeToken: 'ETH',
    whaleThreshold: '10' // ETH
  },
  [CHAINS.OPTIMISM]: {
    name: 'Optimism',
    rpc: process.env.OPTIMISM_RPC_URL || 'wss://opt-mainnet.g.alchemy.com/v2/',
    chainId: 10,
    nativeToken: 'ETH',
    whaleThreshold: '10' // ETH
  },
  [CHAINS.AVALANCHE]: {
    name: 'Avalanche C-Chain',
    rpc: process.env.AVALANCHE_RPC_URL || 'wss://avalanche-mainnet.g.alchemy.com/v2/',
    chainId: 43114,
    nativeToken: 'AVAX',
    whaleThreshold: '100' // AVAX
  },
  [CHAINS.SOLANA]: {
    name: 'Solana Mainnet',
    rpc: process.env.SOLANA_RPC_URL || 'wss://api.mainnet-beta.solana.com',
    chainId: 0x66, // Solana's chain ID
    nativeToken: 'SOL',
    whaleThreshold: '1000' // SOL (lamports - 1000 SOL = 1 billion lamports)
  }
};

// Redis channels
export const REDIS_CHANNELS = {
  WHALE_ALERT: 'whale:alert',
  MEMPOOL_TX: 'mempool:tx',
  BLOCK_CONFIRMED: 'block:confirmed',
  USER_ALERT_TRIGGER: 'user:alert:trigger'
};

// Redis keys
export const REDIS_KEYS = {
  USER_ALERTS: 'user:alerts', // Hash: telegramId -> JSON alerts
  ACTIVE_SUBSCRIPTIONS: 'active:subscriptions', // Set of telegramIds
  RATE_LIMIT: 'rate:limit:', // rate:limit:{telegramId}
  TX_CACHE: 'tx:cache:' // tx:cache:{txHash}
};

// Alert types
export const ALERT_TYPES = {
  WHALE_TRANSFER: 'whale_transfer',
  TOKEN_PRICE: 'token_price',
  WALLET_ACTIVITY: 'wallet_activity'
};

// Premium tiers
export const PREMIUM_TIERS = {
  FREE: 'free',
  BASIC: 'basic',
  PRO: 'pro',
  ENTERPRISE: 'enterprise'
};

// Tier limits
export const TIER_LIMITS = {
  [PREMIUM_TIERS.FREE]: { maxAlerts: 3, chains: [CHAINS.BITCOIN, CHAINS.ETHEREUM] },
  [PREMIUM_TIERS.BASIC]: { maxAlerts: 10, chains: [CHAINS.BITCOIN, CHAINS.ETHEREUM, CHAINS.BASE] },
  [PREMIUM_TIERS.PRO]: { maxAlerts: 50, chains: [CHAINS.BITCOIN, CHAINS.ETHEREUM, CHAINS.BASE, CHAINS.POLYGON, CHAINS.ARBITRUM, CHAINS.OPTIMISM, CHAINS.AVALANCHE, CHAINS.SOLANA] },
  [PREMIUM_TIERS.ENTERPRISE]: { maxAlerts: -1, chains: [CHAINS.BITCOIN, CHAINS.ETHEREUM, CHAINS.BASE, CHAINS.POLYGON, CHAINS.ARBITRUM, CHAINS.OPTIMISM, CHAINS.AVALANCHE, CHAINS.SOLANA] } // -1 = unlimited
};

// HTTP status codes
export const HTTP_STATUS = {
  OK: 200,
  CREATED: 201,
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  TOO_MANY_REQUESTS: 429,
  INTERNAL_SERVER_ERROR: 500
};

// Environment
export const NODE_ENV = process.env.NODE_ENV || 'development';
export const IS_DEV = NODE_ENV === 'development';
export const IS_PROD = NODE_ENV === 'production';
