import type { AssetType } from '@invest/shared';

export interface CatalogItem {
  symbol: string;
  name: string;
  assetType: AssetType;
}

export interface CatalogCategory {
  id: 'etfs' | 'tech' | 'finance' | 'healthcare' | 'consumer';
  items: CatalogItem[];
}

export const US_MARKET_CATALOG: CatalogCategory[] = [
  {
    id: 'etfs',
    items: [
      { symbol: 'SPY', name: 'SPDR S&P 500 ETF Trust', assetType: 'ETF' },
      { symbol: 'VOO', name: 'Vanguard S&P 500 ETF', assetType: 'ETF' },
      { symbol: 'QQQ', name: 'Invesco QQQ Trust (Nasdaq-100)', assetType: 'ETF' },
      { symbol: 'VTI', name: 'Vanguard Total Stock Market ETF', assetType: 'ETF' },
      { symbol: 'DIA', name: 'SPDR Dow Jones Industrial Average ETF', assetType: 'ETF' },
      { symbol: 'IWM', name: 'iShares Russell 2000 ETF', assetType: 'ETF' },
      { symbol: 'SCHD', name: 'Schwab US Dividend Equity ETF', assetType: 'ETF' },
      { symbol: 'GLD', name: 'SPDR Gold Shares', assetType: 'ETF' },
    ],
  },
  {
    id: 'tech',
    items: [
      { symbol: 'AAPL', name: 'Apple Inc.', assetType: 'STOCK' },
      { symbol: 'MSFT', name: 'Microsoft Corporation', assetType: 'STOCK' },
      { symbol: 'NVDA', name: 'NVIDIA Corporation', assetType: 'STOCK' },
      { symbol: 'GOOGL', name: 'Alphabet Inc.', assetType: 'STOCK' },
      { symbol: 'AMZN', name: 'Amazon.com, Inc.', assetType: 'STOCK' },
      { symbol: 'META', name: 'Meta Platforms, Inc.', assetType: 'STOCK' },
      { symbol: 'TSLA', name: 'Tesla, Inc.', assetType: 'STOCK' },
      { symbol: 'AMD', name: 'Advanced Micro Devices, Inc.', assetType: 'STOCK' },
      { symbol: 'AVGO', name: 'Broadcom Inc.', assetType: 'STOCK' },
      { symbol: 'NFLX', name: 'Netflix, Inc.', assetType: 'STOCK' },
    ],
  },
  {
    id: 'finance',
    items: [
      { symbol: 'JPM', name: 'JPMorgan Chase & Co.', assetType: 'STOCK' },
      { symbol: 'V', name: 'Visa Inc.', assetType: 'STOCK' },
      { symbol: 'MA', name: 'Mastercard Incorporated', assetType: 'STOCK' },
      { symbol: 'BAC', name: 'Bank of America Corporation', assetType: 'STOCK' },
      { symbol: 'GS', name: 'The Goldman Sachs Group, Inc.', assetType: 'STOCK' },
      { symbol: 'BLK', name: 'BlackRock, Inc.', assetType: 'STOCK' },
      { symbol: 'AXP', name: 'American Express Company', assetType: 'STOCK' },
    ],
  },
  {
    id: 'healthcare',
    items: [
      { symbol: 'LLY', name: 'Eli Lilly and Company', assetType: 'STOCK' },
      { symbol: 'UNH', name: 'UnitedHealth Group Incorporated', assetType: 'STOCK' },
      { symbol: 'JNJ', name: 'Johnson & Johnson', assetType: 'STOCK' },
      { symbol: 'ABBV', name: 'AbbVie Inc.', assetType: 'STOCK' },
      { symbol: 'MRK', name: 'Merck & Co., Inc.', assetType: 'STOCK' },
      { symbol: 'PFE', name: 'Pfizer Inc.', assetType: 'STOCK' },
    ],
  },
  {
    id: 'consumer',
    items: [
      { symbol: 'WMT', name: 'Walmart Inc.', assetType: 'STOCK' },
      { symbol: 'COST', name: 'Costco Wholesale Corporation', assetType: 'STOCK' },
      { symbol: 'KO', name: 'The Coca-Cola Company', assetType: 'STOCK' },
      { symbol: 'PEP', name: 'PepsiCo, Inc.', assetType: 'STOCK' },
      { symbol: 'MCD', name: "McDonald's Corporation", assetType: 'STOCK' },
      { symbol: 'DIS', name: 'The Walt Disney Company', assetType: 'STOCK' },
      { symbol: 'HD', name: 'The Home Depot, Inc.', assetType: 'STOCK' },
      { symbol: 'CAT', name: 'Caterpillar Inc.', assetType: 'STOCK' },
    ],
  },
];
