/**
 * Solana Service
 * Handles WebSocket provider connections for Solana with auto-reconnection
 *
 * Features:
 * - Automatic reconnection with exponential backoff
 * - SOL and SPL token transfer monitoring for whale tracking
 * - Account activity monitoring
 * - Block confirmation tracking
 */

import { Connection, PublicKey, clusterApiUrl } from '@solana/web3.js';
import pino from 'pino';

const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  transport: process.env.NODE_ENV === 'development' ? {
    target: 'pino-pretty',
    options: { colorize: true }
  } : undefined
});

// SOL decimals (9 decimals for Solana)
const SOL_DECIMALS = 9;
const LAMPORTS_PER_SOL = 1_000_000_000;

// Whale transaction thresholds in lamports (adjustable)
const WHALE_THRESHOLD_SOL = 1000 * LAMPORTS_PER_SOL; // 1000 SOL
const WHALE_THRESHOLD_TOKEN = 100_000_000; // 100 tokens (assuming ~6 decimals)

// Known whale wallets on Solana (exchanges, large holders)
const KNOWN_WHALE_WALLETS = new Set([
  // Binance
  '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM',
  // FTX/FTX US (if still active)
  'D12FYV8HWCNmGbJwVxE38LD8jjDNscQaRhL4RWpXRhSG',
  // Coinbase
  '3v5CaFjDKfNeKhEZYvmhYcGQ5oCkKsu4jJgSScPqY91g',
  // Kraken
  '2dSWS峚7NgH39WNQkFccjAHkrVWcKfkUZbGbgHFvHp',
  // Add more as needed
]);

// Token program IDs
const TOKEN_PROGRAM_ID = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
const TOKEN_2022_PROGRAM_ID = new PublicKey('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb');

class SolanaService {
  constructor(chain, config, redisPublisher) {
    this.chain = chain;
    this.chainId = config.chainId;
    this.rpcUrl = config.rpc;
    this.nativeToken = config.nativeToken || 'SOL';
    this.whaleThreshold = config.whaleThreshold
      ? parseFloat(config.whaleThreshold) * LAMPORTS_PER_SOL
      : WHALE_THRESHOLD_SOL;

    this.redisPublisher = redisPublisher;

    // Connection state
    this.connection = null;
    this.isConnected = false;
    this.isConnecting = false;
    this.shouldReconnect = true;

    // Reconnection state
    this.retryCount = 0;
    this.maxRetries = 10;
    this.baseReconnectDelay = 1000; // 1 second
    this.maxReconnectDelay = 60000; // 1 minute

    // Subscription state
    this.subscriptionId = null;
    this.accountSubscriptions = new Map();

    // Statistics
    this.stats = {
      transactionsMonitored: 0,
      whaleAlerts: 0,
      blocksProcessed: 0,
      reconnections: 0,
      lastError: null,
      lastSlotNumber: null
    };

    logger.info({ chain, chainId: this.chainId }, 'SolanaService initialized');
  }

  /**
   * Connect to the Solana WebSocket endpoint
   */
  async connect() {
    if (this.isConnected || this.isConnecting) {
      return;
    }

    this.isConnecting = true;

    try {
      logger.info({ chain: this.chain }, `Connecting to ${this.chain} WebSocket...`);

      // Create Solana connection with WebSocket endpoint
      this.connection = new Connection(this.rpcUrl, {
        wsEndpoint: this.rpcUrl,
        commitment: 'confirmed',
        confirmTransactionInitialTimeout: 60000
      });

      // Test connection by getting version
      const version = await this.connection.getVersion();
      logger.info({
        chain: this.chain,
        version: version['solana-core']
      }, 'Connected to Solana successfully');

      this.isConnected = true;
      this.isConnecting = false;
      this.retryCount = 0;

      logger.info({ chain: this.chain }, `Connected to ${this.chain} WebSocket`);

      // Set up event handlers
      this._setupEventHandlers();

      // Start monitoring
      await this._startMonitoring();

      return true;
    } catch (error) {
      this.isConnecting = false;
      this.isConnected = false;

      logger.error({
        chain: this.chain,
        error: error.message,
        retryCount: this.retryCount
      }, `Failed to connect to ${this.chain} WebSocket`);

      await this._scheduleReconnect();
      return false;
    }
  }

  /**
   * Set up connection event handlers
   */
  _setupEventHandlers() {
    if (!this.connection) return;

    // Monitor connection state
    this.connection.on('error', (error) => {
      logger.error({
        chain: this.chain,
        error: error.message
      }, 'Connection error');

      this.stats.lastError = {
        message: error.message,
        timestamp: new Date().toISOString()
      };

      // Schedule reconnection
      this._handleDisconnection();
    });

    // Handle close
    this.connection.on('close', () => {
      logger.warn({ chain: this.chain }, 'Connection closed');
      this._handleDisconnection();
    });
  }

  /**
   * Start monitoring Solana transactions and blocks
   */
  async _startMonitoring() {
    if (!this.connection) return;

    try {
      // Get current slot
      const slot = await this.connection.getSlot();
      this.stats.lastSlotNumber = slot;

      logger.info({
        chain: this.chain,
        slot
      }, 'Starting Solana monitoring');

      // Set up log monitoring for transactions
      await this._setupLogMonitoring();

      // Set up slot monitoring
      await this._setupSlotMonitoring();

      // Log whale threshold
      logger.info({
        chain: this.chain,
        threshold: this.whaleThreshold / LAMPORTS_PER_SOL
      }, `Whale threshold set to ${this.whaleThreshold / LAMPORTS_PER_SOL} SOL`);

    } catch (error) {
      logger.error({
        chain: this.chain,
        error: error.message
      }, 'Failed to start monitoring');
      throw error;
    }
  }

  /**
   * Set up log monitoring for SOL transfers
   */
  async _setupLogMonitoring() {
    if (!this.connection) return;

    // Monitor logs for transfer instructions
    // Using the 'logsSubscribe' RPC method
    try {
      this.connection.onLogs(
        'all',
        (logs, context) => {
          this._processLogs(logs, context);
        }
      );

      logger.info({ chain: this.chain }, 'Log monitoring started');
    } catch (error) {
      logger.error({
        chain: this.chain,
        error: error.message
      }, 'Failed to set up log monitoring');
    }
  }

  /**
   * Process logs for whale activity
   */
  async _processLogs(logs, context) {
    if (!logs || !logs.logs) return;

    try {
      this.stats.transactionsMonitored++;

      // Look for transfer-related logs
      const signature = context.signature;
      const error = logs.err;
      const logMessages = logs.logs;

      // Skip failed transactions
      if (error) return;

      // Get transaction details
      const tx = await this.connection.getParsedTransaction(signature, {
        maxSupportedTransactionVersion: 0
      });

      if (!tx || !tx.transaction) return;

      // Analyze transaction for whale activity
      await this._analyzeTransaction(tx, signature);

    } catch (error) {
      logger.debug({
        chain: this.chain,
        error: error.message
      }, 'Error processing logs');
    }
  }

  /**
   * Analyze a Solana transaction for whale activity
   */
  async _analyzeTransaction(tx, signature) {
    if (!tx || !tx.transaction || !tx.transaction.message) return;

    const message = tx.transaction.message;
    const meta = tx.meta;

    // Check for native SOL transfers
    if (meta && meta.preBalances && meta.postBalances) {
      const accountKeys = message.accountKeys;

      for (let i = 0; i < meta.preBalances.length; i++) {
        const preBalance = meta.preBalances[i];
        const postBalance = meta.postBalances[i];

        if (!preBalance || !postBalance) continue;

        const balanceChange = postBalance - preBalance;

        // Check for large outgoing SOL transfer
        if (balanceChange < 0 && Math.abs(balanceChange) >= this.whaleThreshold) {
          const fromAddress = accountKeys[i]?.pubkey?.toString() || accountKeys[i];
          const toAddress = accountKeys.find((key, idx) =>
            idx !== i && meta.postBalances[idx] > meta.preBalances[idx]
          );
          const toAddressStr = toAddress?.pubkey?.toString() || toAddress || 'Unknown';

          // Filter out system transactions and DEX noise
          if (this._isWhaleTransaction(fromAddress, toAddressStr, Math.abs(balanceChange))) {
            await this._publishWhaleAlert({
              type: 'native_transfer',
              chain: this.chain,
              txHash: signature,
              from: fromAddress,
              to: toAddressStr,
              value: Math.abs(balanceChange).toString(),
              formattedValue: (Math.abs(balanceChange) / LAMPORTS_PER_SOL).toFixed(4),
              symbol: 'SOL'
            });
          }
        }
      }
    }

    // Check for SPL token transfers
    if (meta && meta.preTokenBalances && meta.postTokenBalances) {
      await this._analyzeTokenTransfers(message, meta, signature);
    }
  }

  /**
   * Analyze SPL token transfers for whale activity
   */
  async _analyzeTokenTransfers(message, meta, signature) {
    const preTokenBalances = meta.preTokenBalances || [];
    const postTokenBalances = meta.postTokenBalances || [];

    // Map account index to balance changes
    const balanceChanges = new Map();

    for (const preBalance of preTokenBalances) {
      const accountIndex = preBalance.accountIndex;
      const mint = preBalance.mint;
      const amount = preBalance.uiTokenAmount?.amount || '0';

      balanceChanges.set(`${accountIndex}-${mint}`, {
        accountIndex,
        mint,
        preAmount: BigInt(amount),
        postAmount: 0n,
        decimals: preBalance.uiTokenAmount?.decimals || 0
      });
    }

    for (const postBalance of postTokenBalances) {
      const accountIndex = postBalance.accountIndex;
      const mint = postBalance.mint;
      const amount = postBalance.uiTokenAmount?.amount || '0';
      const decimals = postBalance.uiTokenAmount?.decimals || 0;

      const key = `${accountIndex}-${mint}`;
      if (balanceChanges.has(key)) {
        const existing = balanceChanges.get(key);
        existing.postAmount = BigInt(amount);
      } else {
        balanceChanges.set(key, {
          accountIndex,
          mint,
          preAmount: 0n,
          postAmount: BigInt(amount),
          decimals
        });
      }
    }

    // Check for large token transfers
    for (const [key, change] of balanceChanges.entries()) {
      const amountDiff = change.postAmount - change.preAmount;

      // Large outgoing token transfer
      if (amountDiff < 0 && Math.abs(Number(amountDiff)) > WHALE_THRESHOLD_TOKEN) {
        const accountIndex = change.accountIndex;
        const accountKey = message.accountKeys[accountIndex];
        const fromAddress = accountKey?.pubkey?.toString() || accountKey || 'Unknown';

        // Find recipient (heuristic: account with balance increase)
        let toAddress = 'Unknown';
        for (const [otherKey, otherChange] of balanceChanges.entries()) {
          if (otherKey !== key && otherChange.mint === change.mint && otherChange.postAmount > otherChange.preAmount) {
            const otherAccountIndex = otherChange.accountIndex;
            const otherAccountKey = message.accountKeys[otherAccountIndex];
            toAddress = otherAccountKey?.pubkey?.toString() || otherAccountKey;
            break;
          }
        }

        const formattedAmount = (Math.abs(Number(amountDiff)) / Math.pow(10, change.decimals)).toFixed(4);

        await this._publishWhaleAlert({
          type: 'token_transfer',
          chain: this.chain,
          txHash: signature,
          from: fromAddress,
          to: toAddress,
          tokenAddress: change.mint,
          value: Math.abs(Number(amountDiff)).toString(),
          formattedValue: formattedAmount,
          symbol: 'TOKEN' // Will be resolved by API service
        });
      }
    }
  }

  /**
   * Filter whale transactions from noise
   */
  _isWhaleTransaction(from, to, amount) {
    // Skip very small amounts (below threshold)
    if (amount < this.whaleThreshold) return false;

    // Known exchange wallets
    if (KNOWN_WHALE_WALLETS.has(from) || KNOWN_WHALE_WALLETS.has(to)) {
      return true;
    }

    // Large transfers are considered whale activity
    return amount >= this.whaleThreshold;
  }

  /**
   * Set up slot monitoring (Solana's equivalent of block monitoring)
   */
  async _setupSlotMonitoring() {
    if (!this.connection) return;

    try {
      this.connection.onSlotChange((slot) => {
        this.stats.blocksProcessed++;
        this.stats.lastSlotNumber = slot;

        // Publish slot confirmation event
        this._publishSlotConfirmed(slot);
      });

      logger.info({ chain: this.chain }, 'Slot monitoring started');
    } catch (error) {
      logger.error({
        chain: this.chain,
        error: error.message
      }, 'Failed to set up slot monitoring');
    }
  }

  /**
   * Publish a slot confirmation event
   */
  async _publishSlotConfirmed(slot) {
    try {
      await this.redisPublisher.publish('block:confirmed', JSON.stringify({
        chain: this.chain,
        blockNumber: slot.toString(),
        blockHash: `slot-${slot}`,
        timestamp: Date.now(),
        txCount: 0
      }));
    } catch (error) {
      logger.error({ error: error.message }, 'Failed to publish slot event');
    }
  }

  /**
   * Publish a whale alert to Redis
   */
  async _publishWhaleAlert(data) {
    try {
      this.stats.whaleAlerts++;

      await this.redisPublisher.publish('whale:alert', JSON.stringify(data));

      logger.info({
        chain: this.chain,
        type: data.type,
        txHash: data.txHash,
        value: data.formattedValue,
        symbol: data.symbol
      }, 'Whale alert published');

    } catch (error) {
      logger.error({
        chain: this.chain,
        error: error.message,
        data
      }, 'Failed to publish whale alert');
    }
  }

  /**
   * Handle disconnection
   */
  _handleDisconnection() {
    this.isConnected = false;

    if (this.shouldReconnect) {
      this._scheduleReconnect();
    }
  }

  /**
   * Schedule reconnection with exponential backoff
   */
  async _scheduleReconnect() {
    if (!this.shouldReconnect) {
      logger.info({ chain: this.chain }, 'Reconnection disabled, not reconnecting');
      return;
    }

    if (this.retryCount >= this.maxRetries) {
      logger.error({
        chain: this.chain,
        retryCount: this.retryCount
      }, 'Max reconnection attempts reached, giving up');

      this.shouldReconnect = false;
      return;
    }

    // Calculate delay with exponential backoff
    const delay = Math.min(
      this.baseReconnectDelay * Math.pow(2, this.retryCount),
      this.maxReconnectDelay
    );

    this.retryCount++;
    this.stats.reconnections++;

    logger.info({
      chain: this.chain,
      retryCount: this.retryCount,
      delayMs: delay
    }, `Scheduling reconnection in ${delay}ms (attempt ${this.retryCount}/${this.maxRetries})`);

    await new Promise(resolve => setTimeout(resolve, delay));

    // Clean up old connection
    if (this.connection) {
      try {
        // Connection will be replaced
      } catch (error) {
        // Ignore cleanup errors
      }
    }

    // Attempt reconnection
    await this.connect();
  }

  /**
   * Get service statistics
   */
  getStats() {
    return {
      chain: this.chain,
      isConnected: this.isConnected,
      isConnecting: this.isConnecting,
      retryCount: this.retryCount,
      shouldReconnect: this.shouldReconnect,
      ...this.stats
    };
  }

  /**
   * Gracefully disconnect from Solana
   */
  async disconnect() {
    logger.info({ chain: this.chain }, 'Disconnecting from Solana...');

    this.shouldReconnect = false;

    // Close account subscriptions
    for (const [account, subscriptionId] of this.accountSubscriptions.entries()) {
      try {
        await this.connection.removeAccountChangeListener(subscriptionId);
      } catch (error) {
        // Ignore
      }
    }
    this.accountSubscriptions.clear();

    if (this.connection) {
      try {
        // Solana's Connection doesn't have an explicit close method for WebSocket
        // The connection will be garbage collected
        this.connection = null;
      } catch (error) {
        logger.error({
          chain: this.chain,
          error: error.message
        }, 'Error during disconnect');
      }
    }

    this.isConnected = false;
    this.isConnecting = false;

    logger.info({ chain: this.chain }, 'Disconnected from Solana');
  }
}

export default SolanaService;
