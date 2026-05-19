/**
 * Wallet Labels Utility
 * Maps known wallet addresses to friendly names for better UX
 *
 * Includes:
 * - Centralized Exchanges (CEX)
 * - Decentralized Exchanges (DEX)
 * - DeFi Protocols
 * - Bridge Contracts
 * - Known Whale Wallets
 */

// Bitcoin Wallet Labels
const BITCOIN_WALLETS = {
  // ===== CENTRALIZED EXCHANGES =====
  '1HY5KrhLdSm4k2QzXqKqMmprRd2CqJ1nff': 'Binance Cold Wallet',
  '3LYJRfc3MBGYHqEXQHVsyYRgMYBJEy11yM': 'Binance Hot Wallet',
  '1NDyJtNTjNWkVy2hK3dJQ6HijZEV3PvYrM': 'Binance',
  '34xp4vRoYJY3cD2UcoxtNt2Fq4mhFRhHUE': 'Binance Cold Wallet',
  '15cUYKfEMGpsWqcuc9ER2DQqsVJDGf1SsB': 'Binance Cold',

  '3QVMXXKey9siaZUJb1YQeNPeGLFSQfWBpU': 'Coinbase',
  '15cUYKfEMGpsWqcuc9ER2DQqsVJDGf1SsB': 'Coinbase Cold',
  '3CUhGjwWJjUGnKkqYsYXV1p8BLpBsrWbz2': 'Kraken',
  '3MZNFL3bk3bcziYcCoLq9e8GxsVicRAfUE': 'Kraken',
  '3Q9hBRBtmFn87u5JqFwDygG8cEzVbvZHv8': 'Bitfinex',
  '1KYiKJEzdJQeFdrKPPrFEYBGLf4CEbN9zi': 'Bitfinex',
  '3HSi9A6eVsMz1LMpyJN5q87cXz8DaHJNEM': 'OKX',
  '33iFbQtapnquJqVg7hARPTCrbH9EZScM5Z': 'OKX',
  '34zTCHydzhFbKDaVmJVDWxQnKQNSZqgr6f': 'Bybit',
  '32fpC9P1iyzH5y6V837k1WcqjT5im5nCWb': 'Gate.io',
  '3LQdyxQegFfmK7dxKthpGhvAAowPh5mSSV': 'Bittrex',

  // ===== KNOWN WHALE WALLETS =====
  '1LQoWist8KkaUXSPKZHNvEyfrEkPHzSsCd': 'Deep Throat Whale',
  '1P5ZEDWTKTFGxQjZphgWPQUpe554WKDfHQ': 'Legendary Whale',
  '1HQ3Go3ggs8pFnXuHVHRytPCq5fGG8Hbhx': 'Satoshi Nakamoto (rumored)',
  '1FeexV6bAHb8ybZiBQR9D9YX8YRcq3z6y': 'Satoshi Era Wallet',
  '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa': 'Satoshi Nakamoto (Genesis)',
};

// Ethereum Mainnet Wallet Labels
const ETHEREUM_WALLETS = {
  // ===== CENTRALIZED EXCHANGES =====
  '0x28C6c06298d514Db089934071355E5743bf21d60': 'Binance',
  '0xF977814e90dA44bFA03b6295A0616a897441aceC': 'Binance',
  '0xdfE5eA54f4fBC1f90F2617518C1561582986fEE6': 'Binance',
  '0x564a6da051A28F27AbCcc4aC6d09b147732F04eF': 'Binance',
  '0x21fF1769d4E69c64375f48672E976C5Ddc0cae9F': 'Binance',

  '0x71660c4005BA85c37ccec55d0C4493E66Fe775d3': 'Coinbase',
  '0x5041f7548eb4e3764754CF254E0169447702CFE4': 'Coinbase',
  '0xfdD6D114609db6f5Bbd29b19dbcF9D9c73BA4519': 'Coinbase',
  '0xBE0eB53F46cd790Cd13851d5EfF43D12404d33E8': 'Coinbase',

  '0x641b1C3C9e6Ce2f384fC812eDa411931668921b8': 'Kraken',
  '0x0A26F8e0E965421628F0392C14d47f08357239A7': 'Kraken',
  '0x0603510C5Bc4B4F946fF447C39A360995B929982': 'Kraken',

  '0xFe9e970E0Fa8bc3F6984CC1F2F7e3C7bC827f75B': 'OKX',
  '0xdea19A6BbC81362313Bf7e4b9F5b4ebE4a5125F7': 'OKX',

  '0x2AA494c8c2c2A777d7C2b5c8D2d2e2d2d2d2d2d2d': 'Bybit',
  '0x425852422376d479283A8E1735edC1fdF8870Bf7': 'Bybit',

  '0x72AA7B2Ba3D9E06b0F6e656008eAf82D861174A9': 'Bitfinex',
  '0x1C5cAc5417d6Ea59A77791A29F6A3225c75aA7464': 'Bitfinex',

  '0x114535c39C8e57FEB2f8E97f169ca9960620211F': 'Gate.io',

  '0xE1b4d34E80581981CcbE85473c11f0a4408BED43': 'Binance.US',

  // ===== DECENTRALIZED EXCHANGES =====
  '0x7a250d5630B4cF539739dF2C5dAcb4c659F2488D': 'Uniswap V2 Router',
  '0xE592427A0AEce92De3Edee1F18E0157C05861564': 'Uniswap V3 Router',
  '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45': 'Uniswap V3 Router',
  '0xEf1c6E67703c7BD7103eed67005E2c57E60eADeD': 'Kyber Network',
  '0x1b02dA8Cb0d097eB8D57A175b88c7D8b47997506': 'SushiSwap Router',
  '0xd9e1cE17f2641f24aE83637ab66a2cca9C378B9F': 'SushiSwap Router',
  '0xDef1C0ded9bec7F1a1670819833240f027b25EfF': '0x Protocol (Matcha)',
  '0x6600000000000000000000000000000000000007': 'Curve Metapool Factory',

  // ===== DEFI PROTOCOLS =====
  '0x7d2768dE32b0b80b7a3454c06BdAc94A69DDc7A9': 'Aave V2 Lending Pool',
  '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2': 'Aave V3 Pool',
  '0x3d9819210A31b4961b30EF54bE2aeD79B9c9Cd3B': 'Compound Comptroller',
  '0xc00e94Cb662C3520282E6f5717214004A7f26888': 'Compound Token',
  '0x2F891d3Ad8Ad6C794cf4dD80FBc9F2B5cBAFd36E': 'Balancer Vault',
  '0xBA12222222228d8Ba445958a75a0704d566BF2C8': 'Balancer Vault',
  '0xE6354ed5bC4b393a5Aad09f21E884B623B95930e': 'Yearn Vault',
  '0x19caa4885609faeb181a83375cd86d093aa85a29': 'Yearn Vault',

  // ===== BRIDGE CONTRACTS =====
  '0x49048044D57e1C92A77f7D88f513616a0B0FB8D5': 'Wormhole Token Bridge',
  '0x3EE18B2A52555FBc475AEfF7b1742fECD5B11435': 'Wormhole Token Bridge',
  '0x88E0920D199590Ea7963b05Df936FCdf0C2d65A8': 'Celer cBridge',
  '0x0000000000000000000000000000000000000000': 'Zero Address',

  // ===== WHALE WALLETS =====
  '0xF977814e90dA44bFA03b6295A0616a897441aceC': 'Deep Throat Whale',
  '0x489ee077994B6658eAfA855C308275EAd8097C4A': 'DYdX Trading',
  '0x253487078F71A14FF7E93C39ebAD53c279A4dA34': 'Seven Seas Whale',
  '0xBE0eB53F46cd790Cd13851d5EfF43D12404d33E8': 'Anchor Whale',
  '0x3f5CE5FBFe3E9af3971dD833D26bA9b5C936f0bE': 'Binance Cold Wallet',
  '0x2FAF487A4414Fe77eE7609E4267858247D866230': 'Binance Hot Wallet',

  // ===== STABLECOIN ISSUERS =====
  '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48': 'USDC (Circle)',
  '0xdAC17F958D2ee523a2206206994597C13D831ec7': 'USDT (Tether)',
  '0x4F3F9350aa0565d7f873F2b1763FC8751Bc9b099': 'USDP (Paxos)',
};

// Base Mainnet Wallet Labels
const BASE_WALLETS = {
  '0x4e6425283F36E2f7079b92186C07Ffc3971b14a9': 'Binance',
  '0x8d6F50B0CC49CD7Ad82af6F0AcBb90d45f5d2DE7': 'Coinbase',
  '0x66A2F65Aa5774299772AcC9C9FC60fbF88d03C65': 'Coinbase',
  '0x22F63DD33F7A63Bb0F61F2FA6f1E96E2464C321f': 'Base Bridge',
  '0x3154Cf16ccf4C678692029f2beDf4CDCacB297fb': 'Base Bridge',
  '0x8235Ec75783Eb9D9E3e21d3C7dB3feb7fC4F1834': 'Uniswap V3 Router',
  '0x327Dc1bE86D406987506C35D9585B4FB9aFcB375': 'Aerodrome Router',
};

// Polygon Mainnet Wallet Labels
const POLYGON_WALLETS = {
  '0x84E9699AbEc0c15B01d5470C568c45AFdc7F3744': 'Binance',
  '0x0B4753b0d3cA65de8594C02639C277Bc4a7353C6': 'Coinbase',
  '0xa5B55A1D2947578624f3e08C5C97EB6b9A0544E3': 'Kraken',
  '0x1C4bA2Da1a9963F9c57b4D05A9c4CB3ACA8A33F4': 'QuickSwap Router',
  '0xE592427A0AEce92De3Edee1F18E0157C05861564': 'Uniswap V3 Router',
  '0xdF1D05C7bbcc4C07Ca9D6B661e90688C71F9b78': 'QuickSwap',
  '0x2796317b0F5947F5Aa06f01913c6cb39414F8Df0': 'Polygon Bridge',
};

// Arbitrum One Wallet Labels
const ARBITRUM_WALLETS = {
  '0x4e6425283F36E2f7079b92186C07Ffc3971b14a9': 'Binance',
  '0x8d6F50B0CC49CD7Ad82af6F0AcBb90d45f5d2DE7': 'Coinbase',
  '0x641b1C3C9e6Ce2f384fC812eDa411931668921b8': 'Kraken',
  '0xE592427A0AEce92De3Edee1F18E0157C05861564': 'Uniswap V3 Router',
  '0x1b02dA8Cb0d097eB8D57A175b88c7D8b47997506': 'SushiSwap Router',
  '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1': 'Arbitrum Bridge',
  '0x8315157a85e9e8fe4f1222bc6296423662edcae0': 'Arbitrum Bridge',
};

// Optimism Wallet Labels
const OPTIMISM_WALLETS = {
  '0x4e6425283F36E2f7079b92186C07Ffc3971b14a9': 'Binance',
  '0x8d6F50B0CC49CD7Ad82af6F0AcBb90d45f5d2DE7': 'Coinbase',
  '0x641b1C3C9e6Ce2f384fC812eDa411931668921b8': 'Kraken',
  '0xE592427A0AEce92De3Edee1F18E0157C05861564': 'Uniswap V3 Router',
  '0x4200000000000000000000000000000000000010': 'Optimism Bridge',
  '0x99C9fc46f92E8a1c38deAD6e19A5A7E07DEF1efb': 'Optimism Bridge',
  '0x25ace71c97B33Cc4729CF772ae0787464d3C0Fd8': 'Synapse Bridge',
};

// Avalanche C-Chain Wallet Labels
const AVALANCHE_WALLETS = {
  '0x4e6425283F36E2f7079b92186C07Ffc3971b14a9': 'Binance',
  '0x8d6F50B0CC49CD7Ad82af6F0AcBb90d45f5d2DE7': 'Coinbase',
  '0x641b1C3C9e6Ce2f384fC812eDa411931668921b8': 'Kraken',
  '0xE592427A0AEce92De3Edee1F18E0157C05861564': 'Trader Joe',
  '0x60aE616a2155Ee3d9A68541Ba4544862310933d4': 'Pangolin',
  '0x49D5c2BdFfac6CE2BFdB6640F4F80f226bc10bAB': 'Avalanche Bridge',
  '0x75FAb26e24586CA6763ab9493Fb7c147cDaA4618': 'Avalanche Bridge',
};

// Solana Wallet Labels
const SOLANA_WALLETS = {
  // ===== CENTRALIZED EXCHANGES =====
  '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM': 'Binance',
  'D12FYV8HWCNmGbJwVxE38LD8jjDNscQaRhL4RWpXRhSG': 'FTX (Defunct)',
  '3v5CaFjDKfNeKhEZYvmhYcGQ5oCkKsu4jJgSScPqY91g': 'Coinbase',
  '2dSWS峚7NgH39WNQkFccjAHkrVWcKfkUZbGbgHFvHp': 'Kraken',
  'HjMkKsKV3zp2mUfJJXfpWNwNr8YTHsrFJHY7wKAiATQS': 'OKX',
  '5K5DBQCe6FZNQk7gmC7RVb8uyjMwPy3hVqKdjQCyYMvv': 'Bybit',
  'FiUDHwCYpZPyusLBWSuhd8SpraXpEkaPrUaZ7svsxZaG': 'Gate.io',
  'AQ2tKzkUffZyFVgPxRVjFFJeU7cCsdcYXKPxnABAqvQp': 'FTX US (Defunct)',

  // ===== DEX PROTOCOLS =====
  '9qvG1zUp8xF1Bi4m6UdRNby1BAAuaDrUHWhviaGMDokx': 'Raydium Pool',
  'EURHFcUsBPcRaFnH3oNHtX1WWnqD3NHB7m3hSAxSyhMs': 'Raydium Liquidity',
  'srmqPiKfTpkFhjWSDNbzuuRFjoM1PsFMJoL6ooEjPRu': 'Serum DEX',
  'EUr7UqHv1EeghWbP2kwhfwwBv1k2cY3uMZtjuyyEjvA': 'Orca Whirlpool',
  'whirLbMiicVdio4qvUfXi5YExQmN1ZhCg6VBB3QtvJc': 'Orca Whirlpool',
  'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4': 'Jupiter Aggregator',
  'DjVE6JiYRQ7JkYarXfPTuqgBHidC4V5KkwE6afDCwnCz': 'Meteora DLMM',

  // ===== DEFI PROTOCOLS =====
  '7sLLPQ2uTUJCWjPcBTnHqyXjoHNrNzBhowaTFF6n9yP': 'Marinade Finance',
  'MarsomscELs9ayHUXYqNBVPPrDEjtmah1SbQcX8FAgs': 'Marinade Finance',
  'StakezqzygkShVFhYgVNCTTUQdoFdMe4sSXD6QEtrzEQ': 'Marinade Stake',
  'HcoSy9hH6W3fNV4Mj7mLP1CsBxVWtdYAQfYp1WtGzi9': 'Solend Pool',
  '7So25y1BZHjBsGRjtVAWpWfACWxT6NnsHYd4wcu1vfL': 'Lending Protocol',
  'HvwJ9G169C7A2TwftGnbx8GPaE7iedeNF8UQXc9QbGf': 'Tulip Protocol',

  // ===== BRIDGE CONTRACTS =====
  '9vD8UcMAmHao8PnNhqKDdUs3RmCktskJqvhxhZJYEDoE': 'Wormhole',
  'DP7aHmVeq1PjqAQ4Fky5ZqwpQBocPa6YmXHsyLrbV4D2': 'Wormhole Token Bridge',
  'bridgeoSOL' : 'Solana Bridge',
  'CExCCChQyfMJzdJBi4Ei4hm9QfNhPq4mHY2eurBHrYV9': 'Allbridge',
  '3V9TrP6YdkcsvHk3q9YJPvfkTkK5d5HpkZVk7HqNxcDa': 'Mayan Swap',

  // ===== STABLECOIN ISSUERS =====
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v': 'USDC',
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB': 'USDT',
  '7dHbWXmci3dT8UFYWYZweBLXgycu7Y3iL6trKn1Y7ARj': 'USDT (Legacy)',

  // ===== NFT MARKETPLACES =====
  'CJsLwbP1iu5DuUikBEJ5SnVgBXM7vMcyYncv5TkynSuu': 'Magic Eden',
  'HZaWnd6WgwMNYxL3XfcjkKjiDFfFvBNtYjqUE5cHpEp': 'Tensor',
};

// Combine all wallet labels by chain
const WALLET_LABELS = {
  bitcoin: BITCOIN_WALLETS,
  ethereum: ETHEREUM_WALLETS,
  base: BASE_WALLETS,
  polygon: POLYGON_WALLETS,
  arbitrum: ARBITRUM_WALLETS,
  optimism: OPTIMISM_WALLETS,
  avalanche: AVALANCHE_WALLETS,
  solana: SOLANA_WALLETS,
};

// Case-insensitive lookup map (for EVM addresses)
const NORMALIZED_LABELS = {};

// Build normalized lookup (lowercase for EVM, original for Solana)
for (const [chain, wallets] of Object.entries(WALLET_LABELS)) {
  NORMALIZED_LABELS[chain] = {};
  for (const [address, label] of Object.entries(wallets)) {
    if (chain === 'solana') {
      NORMALIZED_LABELS[chain][address] = label;
    } else {
      NORMALIZED_LABELS[chain][address.toLowerCase()] = label;
    }
  }
}

/**
 * Get wallet label for an address
 * @param {string} address - Wallet address
 * @param {string} chain - Blockchain chain (ethereum, base, polygon, etc.)
 * @returns {string} - Label or shortened address if not found
 */
export function getWalletLabel(address, chain = 'ethereum') {
  if (!address) return 'Unknown';

  // Normalize address based on chain
  const normalizedAddress = chain === 'solana' ? address : address.toLowerCase();

  // Get labels for this chain
  const chainLabels = NORMALIZED_LABELS[chain];

  if (!chainLabels) {
    return shortenAddress(address);
  }

  // Check if address has a label
  const label = chainLabels[normalizedAddress];
  if (label) {
    return label;
  }

  // Return shortened address if no label found
  return shortenAddress(address);
}

/**
 * Shorten wallet address for display
 * @param {string} address - Full wallet address
 * @returns {string} - Shortened address (e.g., "0x742d...Cc66")
 */
export function shortenAddress(address) {
  if (!address) return 'Unknown';

  if (address.length < 10) return address;

  // EVM addresses
  if (address.startsWith('0x')) {
    return `${address.slice(0, 6)}...${address.slice(-4)}`;
  }

  // Solana / other addresses
  return `${address.slice(0, 4)}...${address.slice(-4)}`;
}

/**
 * Get wallet label with shortened address fallback
 * If address is known, returns the label; otherwise returns shortened address
 * @param {string} address - Wallet address
 * @param {string} chain - Blockchain chain
 * @returns {string} - Formatted wallet label
 */
export function formatWalletAddress(address, chain = 'ethereum') {
  const label = getWalletLabel(address, chain);

  // If it's a shortened address, format it
  if (label.includes('...')) {
    return `\`${label}\``;
  }

  // Return the label without backticks for named wallets
  return label;
}

/**
 * Add custom wallet labels
 * Useful for user-linked wallets or custom additions
 * @param {string} chain - Blockchain chain
 * @param {Object} labels - Object mapping addresses to labels
 */
export function addWalletLabels(chain, labels) {
  if (!NORMALIZED_LABELS[chain]) {
    NORMALIZED_LABELS[chain] = {};
  }

  for (const [address, label] of Object.entries(labels)) {
    const normalizedAddress = chain === 'solana' ? address : address.toLowerCase();
    NORMALIZED_LABELS[chain][normalizedAddress] = label;
  }
}

export default {
  getWalletLabel,
  shortenAddress,
  formatWalletAddress,
  addWalletLabels,
  WALLET_LABELS,
};
