
export enum PaymentMethod {
  CASH = 'CASH',
  CARD = 'CARD',
  PAYPAL = 'PAYPAL'
}

export interface OutPartyEntry {
  id: string;
  date: string;
  cash: number;
  card: number;
  paypal: number;
}

export interface Section2Entry {
  id: string;
  date: string;
  isCard: boolean;
  isPayPal: boolean;
  roomNo: string;
  description: string;
  cashIn: number;
  cashOut: number;
}

export interface DailyRecord {
  date: string;
  outPartyEntries: OutPartyEntry[];
  section2Entries: Section2Entry[];
  openingBalance: number;
  closingBalance: number;
  totals: {
    outPartyCash: number;
    outPartyCard: number;
    outPartyPayPal: number;
    totalCashIn: number;
    totalCashOut: number;
    combinedCard: number;
    combinedPayPal: number;
    drawerBalance: number;
  };
}

export interface AppState {
  outPartyEntries: OutPartyEntry[];
  section2Entries: Section2Entry[];
  finalBalanceFromPreviousDay: number;
  currentDate: string;
  history: DailyRecord[];
}

export interface ExchangeRates {
  usdToLkr: number;
  eurToLkr: number;
  lastUpdated: string;
}
