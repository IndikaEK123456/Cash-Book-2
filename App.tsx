import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { AppState, OutPartyEntry, Section2Entry, ExchangeRates, DailyRecord } from './types';
import { fetchExchangeRates } from './services/geminiService';
import { 
  PlusCircle, Trash2, RefreshCw, Monitor, Smartphone, Lock, Unlock, Calendar,
  Wifi, QrCode, X, Zap, CheckCircle2, History, ChevronLeft, ArrowRight,
  TrendingUp, FileText, Settings, Database, CloudSync, LayoutDashboard,
  ShieldCheck, AlertCircle, RefreshCcw, ArrowDownCircle, ArrowUpCircle,
  Loader2, Link2, Unlink
} from 'lucide-react';
import Peer, { DataConnection } from 'peerjs';

const STORAGE_KEY = 'sbc_pro_vault_v3';
const SYNC_KEY_STORAGE = 'sbc_sync_secret';

// PeerJS ID constraints: alphanumeric, -, or _
const sanitizeId = (id: string) => id.trim().replace(/[^A-Za-z0-9-_]/g, '');

const MIN_RECONNECT_DELAY = 2000;
const MAX_RECONNECT_DELAY = 60000;

const App: React.FC = () => {
  const [deviceType, setDeviceType] = useState<'laptop' | 'mobile'>(
    window.innerWidth < 768 ? 'mobile' : 'laptop'
  );
  const [exchangeRates, setExchangeRates] = useState<(ExchangeRates & { sources?: any[] }) | null>(null);
  const [activeTab, setActiveTab] = useState<'entries' | 'history' | 'stats'>('entries');
  
  // Persistence & Sync
  const [syncKey, setSyncKey] = useState<string>(() => localStorage.getItem(SYNC_KEY_STORAGE) || '');
  const [peerId, setPeerId] = useState<string>('');
  const [connections, setConnections] = useState<DataConnection[]>([]);
  const [isSyncModalOpen, setIsSyncModalOpen] = useState(!localStorage.getItem(SYNC_KEY_STORAGE));
  const [selectedHistoryDate, setSelectedHistoryDate] = useState<string | null>(null);
  const [syncStatus, setSyncStatus] = useState<'disconnected' | 'connecting' | 'connected' | 'error'>('disconnected');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reconnectDelay, setReconnectDelay] = useState(MIN_RECONNECT_DELAY);
  const [nextAttemptIn, setNextAttemptIn] = useState<number>(0);
  
  const peerRef = useRef<Peer | null>(null);
  const reconnectTimeoutRef = useRef<any>(null);
  const countdownIntervalRef = useRef<any>(null);

  const initialAppState: AppState = {
    outPartyEntries: [],
    section2Entries: [],
    finalBalanceFromPreviousDay: 0,
    currentDate: new Date().toISOString().split('T')[0],
    history: []
  };

  const [state, setState] = useState<AppState>(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved ? JSON.parse(saved) : initialAppState;
  });

  const isViewOnly = !!selectedHistoryDate;

  // Connection Attempt Logic
  const attemptConnection = useCallback((hostId: string) => {
    if (!peerRef.current || deviceType !== 'mobile') return;
    
    setSyncStatus('connecting');
    const conn = peerRef.current.connect(hostId, { reliable: true });
    
    conn.on('open', () => {
      setConnections([conn]);
      setSyncStatus('connected');
      setReconnectDelay(MIN_RECONNECT_DELAY); // Reset backoff on success
      setNextAttemptIn(0);
    });
    
    conn.on('data', (data: any) => {
      setState(data as AppState);
    });
    
    conn.on('close', () => {
      handleDisconnection(hostId);
    });
    
    conn.on('error', (err) => {
      console.error('Connection error:', err);
      handleDisconnection(hostId);
    });
  }, [deviceType]);

  const handleDisconnection = (hostId: string) => {
    setConnections([]);
    if (syncStatus !== 'connected') return;
    
    setSyncStatus('disconnected');
    scheduleReconnect(hostId);
  };

  const scheduleReconnect = (hostId: string) => {
    if (reconnectTimeoutRef.current) clearTimeout(reconnectTimeoutRef.current);
    if (countdownIntervalRef.current) clearInterval(countdownIntervalRef.current);

    const delay = reconnectDelay;
    setReconnectDelay(prev => Math.min(prev * 2, MAX_RECONNECT_DELAY)); // Exponential increase
    
    let secondsLeft = Math.ceil(delay / 1000);
    setNextAttemptIn(secondsLeft);

    countdownIntervalRef.current = setInterval(() => {
      secondsLeft -= 1;
      setNextAttemptIn(secondsLeft);
      if (secondsLeft <= 0) clearInterval(countdownIntervalRef.current);
    }, 1000);

    reconnectTimeoutRef.current = setTimeout(() => {
      attemptConnection(hostId);
    }, delay);
  };

  // Peer Initialization
  const initPeer = useCallback((key: string) => {
    const cleanKey = sanitizeId(key);
    if (!cleanKey) return;
    
    const hostId = `sbc-host-${cleanKey.toLowerCase()}`;
    const clientId = `sbc-client-${cleanKey.toLowerCase()}-${Math.floor(Math.random() * 9999)}`;
    const myId = deviceType === 'laptop' ? hostId : clientId;

    if (peerRef.current) peerRef.current.destroy();

    const peer = new Peer(myId);
    peerRef.current = peer;

    peer.on('open', (id) => {
      setPeerId(id);
      setErrorMessage(null);
      
      if (deviceType === 'mobile') {
        attemptConnection(hostId);
      } else {
        setSyncStatus('disconnected'); // Laptop sits and waits
      }
    });

    peer.on('connection', (conn) => {
      setConnections(prev => [...prev.filter(p => p.peer !== conn.peer), conn]);
      setSyncStatus('connected');
      conn.on('open', () => conn.send(state));
      conn.on('data', (data: any) => setState(data as AppState));
      conn.on('close', () => {
        setConnections(prev => prev.filter(c => c.peer !== conn.peer));
        if (connections.length <= 1) setSyncStatus('disconnected');
      });
    });

    peer.on('error', (err) => {
      console.error('Peer error:', err);
      if (err.type === 'invalid-id') {
        setSyncStatus('error');
        setErrorMessage("Invalid key. Use letters and numbers only.");
      } else {
        setSyncStatus('error');
      }
    });
  }, [deviceType, state, connections.length, attemptConnection]);

  useEffect(() => {
    if (syncKey) initPeer(syncKey);
    return () => {
      clearTimeout(reconnectTimeoutRef.current);
      clearInterval(countdownIntervalRef.current);
    };
  }, [syncKey, deviceType]);

  // Handle Visibility Change for instant re-sync
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && syncKey && deviceType === 'mobile' && syncStatus !== 'connected') {
        setReconnectDelay(MIN_RECONNECT_DELAY);
        attemptConnection(`sbc-host-${sanitizeId(syncKey).toLowerCase()}`);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [syncKey, deviceType, syncStatus, attemptConnection]);

  // Local Storage and State Push
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    if (connections.length > 0) {
      connections.forEach(conn => { if (conn.open) conn.send(state); });
    }
  }, [state, connections]);

  const saveSyncKey = (val: string) => {
    const clean = val.trim();
    if (clean) {
      setSyncKey(clean);
      localStorage.setItem(SYNC_KEY_STORAGE, clean);
      setIsSyncModalOpen(false);
      setErrorMessage(null);
    }
  };

  // Rates Fetching
  useEffect(() => {
    const getRates = async () => {
      const rates = await fetchExchangeRates();
      setExchangeRates(rates);
    };
    getRates();
    const interval = setInterval(getRates, 300000);
    return () => clearInterval(interval);
  }, []);

  // Calculation Logic
  const currentCalculations = useMemo(() => {
    const outParty = state.outPartyEntries;
    const section2 = state.section2Entries;
    const prevBalance = state.finalBalanceFromPreviousDay;

    const opCash = outParty.reduce((sum, e) => sum + Number(e.cash || 0), 0);
    const opCard = outParty.reduce((sum, e) => sum + Number(e.card || 0), 0);
    const opPayPal = outParty.reduce((sum, e) => sum + Number(e.paypal || 0), 0);

    let s2RowAdj = 0;
    section2.forEach(e => { if (e.isCard || e.isPayPal) s2RowAdj += Number(e.cashIn || 0); });

    const s2CashIn = section2.reduce((sum, e) => sum + Number(e.cashIn || 0), 0);
    const s2CashOut = section2.reduce((sum, e) => sum + Number(e.cashOut || 0), 0);
    const s2Card = section2.filter(e => e.isCard).reduce((sum, e) => sum + Number(e.cashIn || 0), 0);
    const s2PayPal = section2.filter(e => e.isPayPal).reduce((sum, e) => sum + Number(e.cashIn || 0), 0);

    const totalIn = s2CashIn + opCash + opCard + opPayPal + prevBalance;
    const totalOut = s2CashOut + opCard + opPayPal + s2RowAdj;
    
    return {
      outPartyCash: opCash,
      outPartyCard: opCard,
      outPartyPayPal: opPayPal,
      totalCashIn: totalIn,
      totalCashOut: totalOut,
      combinedCard: opCard + s2Card,
      combinedPayPal: opPayPal + s2PayPal,
      drawerBalance: totalIn - totalOut
    };
  }, [state]);

  const displayedData = useMemo(() => {
    if (selectedHistoryDate) {
      const record = state.history.find(h => h.date === selectedHistoryDate);
      if (record) return record;
    }
    return {
      date: state.currentDate,
      outPartyEntries: state.outPartyEntries,
      section2Entries: state.section2Entries,
      openingBalance: state.finalBalanceFromPreviousDay,
      totals: currentCalculations
    };
  }, [selectedHistoryDate, state, currentCalculations]);

  const handleDayEnd = () => {
    if (isViewOnly || !window.confirm("Safe End? Today's record will be archived and balance carried forward.")) return;
    const record: DailyRecord = {
      date: state.currentDate,
      outPartyEntries: [...state.outPartyEntries],
      section2Entries: [...state.section2Entries],
      openingBalance: state.finalBalanceFromPreviousDay,
      closingBalance: currentCalculations.drawerBalance,
      totals: { ...currentCalculations }
    };
    setState(prev => ({
      ...prev,
      history: [record, ...prev.history].slice(0, 100),
      outPartyEntries: [],
      section2Entries: [],
      finalBalanceFromPreviousDay: currentCalculations.drawerBalance,
      currentDate: new Date().toISOString().split('T')[0]
    }));
  };

  const updateOutParty = (id: string, field: keyof OutPartyEntry, value: any) => {
    if (isViewOnly) return;
    setState(prev => ({ ...prev, outPartyEntries: prev.outPartyEntries.map(e => e.id === id ? { ...e, [field]: value } : e) }));
  };
  const updateSection2 = (id: string, field: keyof Section2Entry, value: any) => {
    if (isViewOnly) return;
    setState(prev => ({ ...prev, section2Entries: prev.section2Entries.map(e => e.id === id ? { ...e, [field]: value } : e) }));
  };

  return (
    <div className={`min-h-screen flex flex-col ${deviceType === 'laptop' ? 'bg-[#f8fafc]' : 'bg-white'}`}>
      
      {/* Sync Key Setup Modal */}
      {isSyncModalOpen && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center p-6 bg-slate-900/60 backdrop-blur-xl animate-in fade-in duration-300">
          <div className="bg-white rounded-[2.5rem] w-full max-w-sm p-8 shadow-2xl border border-white/40 text-center scale-up animate-in zoom-in-95 duration-300">
            <div className="w-24 h-24 bg-indigo-600 rounded-[2rem] flex items-center justify-center mx-auto mb-8 text-white shadow-xl shadow-indigo-200">
              <CloudSync size={44} />
            </div>
            <h3 className="text-3xl font-extrabold text-slate-900 mb-3 tracking-tight">Sync Vault</h3>
            <p className="text-slate-500 text-sm mb-10 leading-relaxed">Enter your secret key to link your Laptop, Android, and iPhone together instantly.</p>
            <div className="space-y-5">
              <input 
                autoFocus
                type="text"
                placeholder="Secret Key (e.g. shivas123)" 
                className="w-full px-8 py-5 bg-slate-50 rounded-2xl border-2 border-slate-100 focus:border-indigo-500 focus:bg-white transition-all outline-none font-bold text-center uppercase tracking-widest"
                onKeyDown={(e) => e.key === 'Enter' && saveSyncKey((e.target as HTMLInputElement).value)}
                defaultValue={syncKey}
              />
              <button 
                onClick={() => saveSyncKey((document.querySelector('input') as HTMLInputElement).value)}
                className="w-full bg-slate-900 hover:bg-black text-white py-5 rounded-2xl font-bold shadow-2xl transition-all active:scale-95 flex items-center justify-center gap-3"
              >
                Connect Devices <ArrowRight size={20} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Connection Indicator Bar */}
      <div className="sticky top-0 z-[100] h-1.5 w-full bg-slate-100 overflow-hidden">
        {syncStatus === 'connecting' && <div className="h-full bg-indigo-500 animate-[loading_2s_infinite_linear]" style={{width: '30%', backgroundSize: '200% 100%'}}></div>}
        {syncStatus === 'connected' && <div className="h-full bg-emerald-500 w-full transition-all duration-1000"></div>}
        {syncStatus === 'disconnected' && <div className="h-full bg-amber-500 w-full transition-all duration-1000 opacity-50"></div>}
      </div>

      <style>{`
        @keyframes loading {
          0% { transform: translateX(-100%); }
          100% { transform: translateX(350%); }
        }
      `}</style>

      {/* Header */}
      <header className="glass border-b border-slate-200/50 px-4 md:px-10 py-5">
        <div className="max-w-7xl mx-auto flex justify-between items-center">
          <div className="flex items-center gap-5">
            <div className="relative">
              <div className="w-14 h-14 bg-slate-900 rounded-[1.25rem] flex items-center justify-center text-white shadow-lg">
                <Database size={28} />
              </div>
              <div className={`absolute -bottom-1 -right-1 w-5 h-5 rounded-full border-4 border-white flex items-center justify-center shadow-sm ${
                syncStatus === 'connected' ? 'bg-emerald-500 status-pulse-green' : 
                syncStatus === 'connecting' ? 'bg-amber-500 animate-pulse' : 'bg-slate-300'
              }`}>
                {syncStatus === 'connected' ? <CheckCircle2 size={10} className="text-white" /> : <Wifi size={10} className="text-white" />}
              </div>
            </div>
            <div>
              <h1 className="text-2xl font-black text-slate-900 tracking-tight leading-none mb-1.5">SBC Vault</h1>
              <div className="flex items-center gap-3">
                <div className={`flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest ${
                  syncStatus === 'connected' ? 'text-emerald-600' : 
                  syncStatus === 'connecting' ? 'text-amber-600' : 'text-slate-400'
                }`}>
                  {syncStatus === 'connected' ? 'Live & Synced' : 
                   syncStatus === 'connecting' ? `Retrying in ${nextAttemptIn}s...` : 'Offline Mode'}
                </div>
                <span className="w-1 h-1 rounded-full bg-slate-200"></span>
                <span className="text-[10px] font-black text-indigo-600 uppercase tracking-widest">{displayedData.date}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <div className="hidden sm:flex bg-slate-100 p-1 rounded-xl">
              <button onClick={() => setDeviceType('laptop')} className={`p-2 rounded-lg transition-all ${deviceType === 'laptop' ? 'bg-white shadow-sm text-indigo-600' : 'text-slate-400'}`}><Monitor size={18} /></button>
              <button onClick={() => setDeviceType('mobile')} className={`p-2 rounded-lg transition-all ${deviceType === 'mobile' ? 'bg-white shadow-sm text-indigo-600' : 'text-slate-400'}`}><Smartphone size={18} /></button>
            </div>
            <button onClick={() => setIsSyncModalOpen(true)} className="p-3 bg-white border border-slate-100 text-slate-500 rounded-xl hover:bg-slate-50 transition-all shadow-sm">
              <Settings size={20} />
            </button>
            {!isViewOnly && deviceType === 'laptop' && (
              <button onClick={handleDayEnd} className="bg-rose-500 text-white hover:bg-rose-600 px-6 py-3 rounded-xl font-bold text-sm flex items-center gap-2 shadow-lg shadow-rose-100 transition-all">
                <RefreshCw size={16} /> End Day
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Prominent Connectivity Status (For Mobile) */}
      {deviceType === 'mobile' && syncStatus !== 'connected' && (
        <div className={`px-4 py-3 text-center border-b transition-all duration-500 ${
          syncStatus === 'connecting' ? 'bg-amber-50 border-amber-100 text-amber-700' : 'bg-slate-50 border-slate-200 text-slate-500'
        }`}>
          <div className="flex items-center justify-center gap-3">
            {syncStatus === 'connecting' ? <Loader2 size={16} className="animate-spin" /> : <Unlink size={16} />}
            <p className="text-xs font-black uppercase tracking-widest">
              {syncStatus === 'connecting' ? `RECONNECTING IN ${nextAttemptIn}S...` : 'HOST OFFLINE - WAITING TO RECONNECT'}
            </p>
          </div>
        </div>
      )}

      <main className="flex-1 max-w-7xl mx-auto w-full p-4 md:p-10 space-y-10 pb-36">
        
        {/* Market Rates Widget */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
          <div className="md:col-span-2 bg-gradient-to-br from-slate-900 to-indigo-950 p-8 rounded-[2.5rem] shadow-2xl shadow-indigo-100 text-white flex justify-between items-center relative overflow-hidden group">
            <div className="absolute inset-0 bg-[url('https://www.transparenttextures.com/patterns/carbon-fibre.png')] opacity-10"></div>
            <div className="relative z-10">
              <div className="flex items-center gap-2 mb-2 opacity-60">
                <ShieldCheck size={14} className="text-indigo-400" />
                <span className="text-[10px] font-black uppercase tracking-[0.2em]">Net Drawer Balance</span>
              </div>
              <div className="text-4xl font-black tracking-tight">Rs. {displayedData.totals.drawerBalance.toLocaleString()}</div>
            </div>
            <div className="relative z-10 p-5 bg-white/10 backdrop-blur-md rounded-3xl border border-white/10 shadow-lg">
              <Zap size={28} className="text-yellow-400" />
            </div>
          </div>
          
          <div className="bg-white p-7 rounded-[2rem] border border-slate-100 card-shadow flex flex-col justify-between hover:translate-y-[-4px] transition-transform">
            <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-4">USD to LKR</span>
            <div className="flex items-end justify-between">
              <span className="text-2xl font-black text-slate-900 leading-none">Rs. {exchangeRates?.usdToLkr || '---'}</span>
              <div className="w-10 h-10 bg-emerald-50 text-emerald-600 rounded-2xl flex items-center justify-center"><TrendingUp size={20} /></div>
            </div>
          </div>
          
          <div className="bg-white p-7 rounded-[2rem] border border-slate-100 card-shadow flex flex-col justify-between hover:translate-y-[-4px] transition-transform">
            <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-4">EUR to LKR</span>
            <div className="flex items-end justify-between">
              <span className="text-2xl font-black text-slate-900 leading-none">Rs. {exchangeRates?.eurToLkr || '---'}</span>
              <div className="w-10 h-10 bg-emerald-50 text-emerald-600 rounded-2xl flex items-center justify-center"><TrendingUp size={20} /></div>
            </div>
          </div>
        </div>

        {selectedHistoryDate && (
          <div className="bg-indigo-600 p-5 rounded-[2rem] flex items-center justify-between text-white shadow-xl shadow-indigo-100 animate-in slide-in-from-left duration-500">
            <div className="flex items-center gap-5">
              <div className="w-14 h-14 bg-white/20 backdrop-blur-md rounded-2xl flex items-center justify-center"><History size={28} /></div>
              <div>
                <span className="text-[10px] font-black text-indigo-200 uppercase tracking-[0.2em] mb-1 block">Browsing Archive</span>
                <p className="text-2xl font-black tracking-tight leading-none">{selectedHistoryDate}</p>
              </div>
            </div>
            <button onClick={() => setSelectedHistoryDate(null)} className="px-6 py-3 bg-white text-indigo-600 rounded-2xl font-black text-sm shadow-xl transition-all">Back to Live</button>
          </div>
        )}

        <div className={`grid grid-cols-1 ${deviceType === 'laptop' ? 'lg:grid-cols-12' : ''} gap-10`}>
          
          {/* Main Entries Area */}
          <div className={`${deviceType === 'laptop' ? 'lg:col-span-9' : ''} space-y-10`}>
            
            {/* Out Party Section */}
            <section className="bg-white rounded-[2.5rem] shadow-sm border border-slate-100 overflow-hidden">
              <div className="px-8 py-6 border-b border-slate-50 flex justify-between items-center bg-[#fcfdfe]">
                <div className="flex items-center gap-3">
                  <div className="w-2.5 h-2.5 rounded-full bg-orange-500 shadow-lg shadow-orange-200"></div>
                  <h2 className="font-black text-slate-900 tracking-tight text-xl">Out-Party Log</h2>
                </div>
                {!isViewOnly && (
                  <button 
                    onClick={() => setState(prev => ({ ...prev, outPartyEntries: [...prev.outPartyEntries, { id: crypto.randomUUID(), date: prev.currentDate, cash: 0, card: 0, paypal: 0 }] }))}
                    className="p-3 bg-slate-900 text-white rounded-2xl hover:bg-black transition-all active:scale-90"
                  >
                    <PlusCircle size={22} />
                  </button>
                )}
              </div>
              <div className="overflow-x-auto custom-scrollbar">
                <table className="w-full">
                  <thead>
                    <tr className="text-[10px] font-black uppercase text-slate-400 border-b border-slate-50 bg-[#fafbfc]/50">
                      <th className="px-8 py-5 text-left tracking-widest">Date</th>
                      <th className="px-8 py-5 text-left tracking-widest">Cash</th>
                      <th className="px-8 py-5 text-left tracking-widest">Card</th>
                      <th className="px-8 py-5 text-left tracking-widest">PayPal</th>
                      {!isViewOnly && <th className="px-8 py-5"></th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-50">
                    {displayedData.outPartyEntries.map(entry => (
                      <tr key={entry.id} className="group hover:bg-slate-50/50 transition-colors">
                        <td className="px-8 py-5"><input type="date" value={entry.date} disabled={isViewOnly} onChange={e => updateOutParty(entry.id, 'date', e.target.value)} className="bg-transparent font-black text-slate-700 outline-none w-36" /></td>
                        <td className="px-8 py-5"><input type="number" placeholder="0" value={entry.cash || ''} disabled={isViewOnly} onChange={e => updateOutParty(entry.id, 'cash', Number(e.target.value))} className="w-28 px-4 py-3 bg-slate-100 rounded-xl font-bold text-slate-900 outline-none focus:bg-white" /></td>
                        <td className="px-8 py-5"><input type="number" placeholder="0" value={entry.card || ''} disabled={isViewOnly} onChange={e => updateOutParty(entry.id, 'card', Number(e.target.value))} className="w-28 px-4 py-3 bg-orange-50/80 rounded-xl font-bold text-orange-700 outline-none focus:bg-white" /></td>
                        <td className="px-8 py-5"><input type="number" placeholder="0" value={entry.paypal || ''} disabled={isViewOnly} onChange={e => updateOutParty(entry.id, 'paypal', Number(e.target.value))} className="w-28 px-4 py-3 bg-indigo-50/80 rounded-xl font-bold text-indigo-700 outline-none focus:bg-white" /></td>
                        {!isViewOnly && <td className="px-8 py-5 text-center"><button onClick={() => setState(prev => ({ ...prev, outPartyEntries: prev.outPartyEntries.filter(e => e.id !== entry.id) }))} className="p-3 text-slate-300 hover:text-rose-500 transition-all"><Trash2 size={18} /></button></td>}
                      </tr>
                    ))}
                    {displayedData.outPartyEntries.length === 0 && (
                      <tr><td colSpan={5} className="px-8 py-16 text-center text-slate-300 font-bold uppercase tracking-[0.2em] text-xs italic">No out-party entries today</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Cash Book Section */}
            <section className="bg-white rounded-[2.5rem] shadow-sm border border-slate-100 overflow-hidden">
              <div className="px-8 py-6 border-b border-slate-50 flex justify-between items-center bg-[#fcfdfe]">
                <div className="flex items-center gap-3">
                  <div className="w-2.5 h-2.5 rounded-full bg-indigo-600 shadow-lg shadow-indigo-200"></div>
                  <h2 className="font-black text-slate-900 tracking-tight text-xl">Daily Ledger</h2>
                </div>
                <div className="px-5 py-2.5 bg-white border border-slate-200 rounded-2xl shadow-sm flex items-center gap-3">
                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest border-r border-slate-100 pr-3">Opening</span>
                  <span className="text-base font-black text-slate-900">Rs. {displayedData.openingBalance.toLocaleString()}</span>
                </div>
              </div>
              <div className="overflow-x-auto custom-scrollbar">
                <table className="w-full">
                  <thead>
                    <tr className="text-[10px] font-black uppercase text-slate-400 border-b border-slate-50 bg-[#fafbfc]/50">
                      <th className="px-8 py-5 text-left tracking-widest">RM</th>
                      <th className="px-8 py-5 text-left tracking-widest">Description</th>
                      <th className="px-8 py-5 text-left tracking-widest">IN (+)</th>
                      <th className="px-8 py-5 text-left tracking-widest">OUT (-)</th>
                      <th className="px-8 py-5 text-center tracking-widest">TYPE</th>
                      {!isViewOnly && <th className="px-8 py-5"></th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-50">
                    {displayedData.section2Entries.map(entry => (
                      <tr key={entry.id} className={`group transition-colors ${entry.isCard ? 'bg-orange-50/30' : entry.isPayPal ? 'bg-indigo-50/30' : ''}`}>
                        <td className="px-8 py-5"><input type="text" placeholder="#" value={entry.roomNo} disabled={isViewOnly} onChange={e => updateSection2(entry.id, 'roomNo', e.target.value)} className="w-14 bg-transparent font-black text-slate-900 outline-none" /></td>
                        <td className="px-8 py-5"><input type="text" placeholder="Entry details..." value={entry.description} disabled={isViewOnly} onChange={e => updateSection2(entry.id, 'description', e.target.value)} className="w-full min-w-[250px] bg-transparent font-medium text-slate-600 outline-none" /></td>
                        <td className="px-8 py-5"><input type="number" placeholder="0" value={entry.cashIn || ''} disabled={isViewOnly} onChange={e => updateSection2(entry.id, 'cashIn', Number(e.target.value))} className="w-32 px-4 py-3 bg-emerald-50 rounded-xl font-bold text-emerald-700 outline-none focus:bg-white" /></td>
                        <td className="px-8 py-5"><input type="number" placeholder="0" value={entry.cashOut || ''} disabled={isViewOnly} onChange={e => updateSection2(entry.id, 'cashOut', Number(e.target.value))} className="w-32 px-4 py-3 bg-rose-50 rounded-xl font-bold text-rose-700 outline-none focus:bg-white" /></td>
                        <td className="px-8 py-5">
                           <div className="flex justify-center gap-2">
                              <button onClick={() => !isViewOnly && updateSection2(entry.id, 'isCard', !entry.isCard)} className={`w-10 h-10 rounded-xl flex items-center justify-center font-black transition-all ${entry.isCard ? 'bg-orange-500 text-white shadow-lg' : 'bg-slate-100 text-slate-400 opacity-50'}`}>C</button>
                              <button onClick={() => !isViewOnly && updateSection2(entry.id, 'isPayPal', !entry.isPayPal)} className={`w-10 h-10 rounded-xl flex items-center justify-center font-black transition-all ${entry.isPayPal ? 'bg-indigo-600 text-white shadow-lg' : 'bg-slate-100 text-slate-400 opacity-50'}`}>P</button>
                           </div>
                        </td>
                        {!isViewOnly && <td className="px-8 py-5 text-center"><button onClick={() => setState(prev => ({ ...prev, section2Entries: prev.section2Entries.filter(e => e.id !== entry.id) }))} className="p-3 text-slate-300 hover:text-rose-500 transition-all"><Trash2 size={18} /></button></td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!isViewOnly && (
                <div className="p-10 flex justify-center bg-[#fafbfc]/30">
                  <button 
                    onClick={() => setState(prev => ({ ...prev, section2Entries: [...prev.section2Entries, { id: crypto.randomUUID(), date: prev.currentDate, isCard: false, isPayPal: false, roomNo: '', description: '', cashIn: 0, cashOut: 0 }] }))}
                    className="flex items-center gap-4 px-10 py-5 bg-white border border-slate-200 rounded-3xl font-black text-slate-900 shadow-sm hover:shadow-xl hover:-translate-y-1 transition-all active:scale-95 group"
                  >
                    <PlusCircle size={24} className="text-indigo-600" /> Add New Ledger Entry
                  </button>
                </div>
              )}
            </section>
          </div>

          {/* Sidebar Area */}
          <div className={`${deviceType === 'laptop' ? 'lg:col-span-3' : ''} space-y-10`}>
            
            <div className="bg-white p-8 rounded-[2.5rem] border border-slate-100 card-shadow">
              <h3 className="font-black text-slate-900 mb-6 flex items-center gap-3 text-lg"><LayoutDashboard size={22} className="text-indigo-600" /> Analytics</h3>
              <div className="space-y-6">
                <div className="p-6 bg-emerald-50/50 rounded-3xl border border-emerald-100">
                   <div className="flex justify-between items-center mb-1">
                      <span className="text-[10px] font-black text-emerald-600 uppercase tracking-widest">Total Inflow</span>
                      <ArrowUpCircle size={16} className="text-emerald-500" />
                   </div>
                   <p className="text-2xl font-black text-emerald-950">Rs. {displayedData.totals.totalCashIn.toLocaleString()}</p>
                </div>
                
                <div className="p-6 bg-rose-50/50 rounded-3xl border border-rose-100">
                   <div className="flex justify-between items-center mb-1">
                      <span className="text-[10px] font-black text-rose-600 uppercase tracking-widest">Total Outflow</span>
                      <ArrowDownCircle size={16} className="text-rose-500" />
                   </div>
                   <p className="text-2xl font-black text-rose-950">Rs. {displayedData.totals.totalCashOut.toLocaleString()}</p>
                </div>

                <div className="h-px bg-slate-100 my-4"></div>

                <div className="p-5 bg-orange-50/50 rounded-2xl">
                  <span className="text-[10px] font-black text-orange-600 uppercase tracking-widest block mb-1">Cards Total</span>
                  <p className="text-xl font-black text-orange-950">Rs. {displayedData.totals.combinedCard.toLocaleString()}</p>
                </div>
                <div className="p-5 bg-indigo-50/50 rounded-2xl">
                  <span className="text-[10px] font-black text-indigo-600 uppercase tracking-widest block mb-1">PayPal Total</span>
                  <p className="text-xl font-black text-indigo-950">Rs. {displayedData.totals.combinedPayPal.toLocaleString()}</p>
                </div>
              </div>
            </div>

            <div className="bg-white p-8 rounded-[2.5rem] border border-slate-100 card-shadow">
              <div className="flex justify-between items-center mb-6">
                <h3 className="font-black text-slate-900 flex items-center gap-3 text-lg"><History size={22} className="text-indigo-600" /> Archive</h3>
                <span className="text-[10px] font-black bg-slate-100 text-slate-500 px-3 py-1 rounded-full">{state.history.length}</span>
              </div>
              <div className="space-y-3 max-h-[400px] overflow-y-auto custom-scrollbar pr-2">
                {state.history.length === 0 ? (
                  <div className="py-12 text-center">
                    <History size={40} className="mx-auto text-slate-100 mb-4" />
                    <p className="text-xs text-slate-300 font-bold uppercase tracking-widest">Vault is empty</p>
                  </div>
                ) : (
                  state.history.map(record => (
                    <button 
                      key={record.date}
                      onClick={() => setSelectedHistoryDate(record.date)}
                      className={`w-full p-5 rounded-2xl border text-left transition-all group ${selectedHistoryDate === record.date ? 'bg-slate-900 border-slate-900 text-white shadow-xl' : 'bg-slate-50 border-transparent hover:border-slate-200 text-slate-600'}`}
                    >
                      <div className="flex justify-between items-center mb-2">
                        <span className="font-black text-sm">{record.date}</span>
                        <ArrowRight size={16} className={`transition-transform group-hover:translate-x-1 ${selectedHistoryDate === record.date ? 'text-white' : 'text-slate-300'}`} />
                      </div>
                      <p className={`text-[10px] font-black tracking-widest uppercase ${selectedHistoryDate === record.date ? 'text-indigo-300' : 'text-slate-400'}`}>Rs. {record.closingBalance.toLocaleString()}</p>
                    </button>
                  ))
                )}
              </div>
            </div>

          </div>
        </div>
      </main>

      {/* Sync Status Floating Pill for Mobile */}
      {deviceType === 'mobile' && (
        <div className={`fixed bottom-32 left-1/2 -translate-x-1/2 px-8 py-4 rounded-[2rem] shadow-2xl flex items-center gap-3 font-black text-[10px] z-50 ring-4 ring-white transition-all duration-500 ${
          syncStatus === 'connected' ? 'bg-emerald-600 text-white animate-bounce' : 
          syncStatus === 'connecting' ? 'bg-amber-500 text-white animate-pulse-slow' : 'bg-slate-700 text-slate-300'
        }`}>
          {syncStatus === 'connected' ? <CloudSync size={20} /> : <Loader2 size={20} className="animate-spin" />}
          <span className="uppercase tracking-widest">
            {syncStatus === 'connected' ? 'SECURE LIVE SYNC ACTIVE' : 
             syncStatus === 'connecting' ? `RECONNECTING IN ${nextAttemptIn}S` : 'VAULT OFFLINE'}
          </span>
        </div>
      )}

      {/* Mobile Bottom Navigation */}
      {deviceType === 'mobile' && (
        <nav className="fixed bottom-0 left-0 right-0 glass border-t border-slate-200 px-8 py-6 flex justify-between items-center z-[100] pb-10">
          <button 
            onClick={() => { setSelectedHistoryDate(null); setActiveTab('entries'); }}
            className={`flex flex-col items-center gap-1.5 transition-all ${activeTab === 'entries' && !selectedHistoryDate ? 'text-indigo-600 scale-110' : 'text-slate-300'}`}
          >
            <LayoutDashboard size={28} strokeWidth={2.5} />
            <span className="text-[10px] font-black uppercase tracking-widest">Entries</span>
          </button>
          
          <button 
            onClick={() => handleDayEnd()}
            className="w-20 h-20 bg-rose-500 rounded-[2.5rem] flex items-center justify-center text-white shadow-2xl shadow-rose-200 -mt-16 border-[6px] border-white active:scale-90 transition-all group"
          >
            <RefreshCcw size={32} strokeWidth={2.5} className="group-active:rotate-180 transition-transform duration-500" />
          </button>
          
          <button 
             onClick={() => { setActiveTab('history'); }}
             className={`flex flex-col items-center gap-1.5 transition-all ${activeTab === 'history' ? 'text-indigo-600 scale-110' : 'text-slate-300'}`}
          >
            <History size={28} strokeWidth={2.5} />
            <span className="text-[10px] font-black uppercase tracking-widest">Vault</span>
          </button>
        </nav>
      )}

      <footer className="bg-slate-50/50 border-t border-slate-100 p-8 mt-auto">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row justify-between items-center gap-6">
          <div className="flex items-center gap-3 text-slate-300 text-[10px] font-black uppercase tracking-[0.3em]">
            <FileText size={16} /> SBC Internal Management
          </div>
          <div className="flex items-center gap-8">
            <div className="flex items-center gap-2">
              <div className={`w-2.5 h-2.5 rounded-full ${syncStatus === 'connected' ? 'bg-emerald-500 status-pulse-green' : 'bg-slate-300'}`}></div>
              <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Secure Cloud Active</span>
            </div>
            <div className="text-[10px] font-black text-indigo-600 bg-white border border-slate-200 px-5 py-2 rounded-2xl shadow-sm">
              SBC VAULT PRO v3.5
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default App;