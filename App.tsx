
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { AppState, OutPartyEntry, Section2Entry, ExchangeRates, DailyRecord } from './types';
import { fetchExchangeRates } from './services/geminiService';
import { 
  PlusCircle, Trash2, RefreshCw, Monitor, Smartphone,
  Wifi, Zap, CheckCircle2, History, ArrowRight,
  TrendingUp, FileText, Settings, Database, CloudSync, LayoutDashboard,
  ShieldCheck, RefreshCcw, ArrowDownCircle, ArrowUpCircle,
  Loader2, Unlink, Tablet, Smartphone as IphoneIcon, MoreVertical, Menu
} from 'lucide-react';
import Peer, { DataConnection } from 'peerjs';

const STORAGE_KEY = 'sbc_pro_vault_v3';
const SYNC_KEY_STORAGE = 'sbc_sync_secret';

// Strict sanitization for PeerJS IDs
const sanitizeId = (id: string) => id.trim().toLowerCase().replace(/[^a-z0-9-]/g, '') || 'default-sbc-vault';

const App: React.FC = () => {
  // Device mode state: laptop, android, or iphone
  const [uiMode, setUiMode] = useState<'laptop' | 'android' | 'iphone'>(() => {
    const ua = navigator.userAgent.toLowerCase();
    if (ua.includes('iphone')) return 'iphone';
    if (ua.includes('android')) return 'android';
    return window.innerWidth < 768 ? 'android' : 'laptop';
  });

  const [exchangeRates, setExchangeRates] = useState<(ExchangeRates & { sources?: any[] }) | null>(null);
  const [activeTab, setActiveTab] = useState<'ledger' | 'archive' | 'stats'>('ledger');
  
  // Persistence & Sync
  const [syncKey, setSyncKey] = useState<string>(() => localStorage.getItem(SYNC_KEY_STORAGE) || '');
  const [connections, setConnections] = useState<DataConnection[]>([]);
  const [isSyncModalOpen, setIsSyncModalOpen] = useState(!localStorage.getItem(SYNC_KEY_STORAGE));
  const [selectedHistoryDate, setSelectedHistoryDate] = useState<string | null>(null);
  const [syncStatus, setSyncStatus] = useState<'disconnected' | 'connecting' | 'connected' | 'error'>('disconnected');
  
  const peerRef = useRef<Peer | null>(null);
  const reconnectTimeoutRef = useRef<any>(null);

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

  // PeerJS Connection Management
  const attemptConnection = useCallback((hostId: string) => {
    if (!peerRef.current || uiMode === 'laptop') return;
    
    setSyncStatus('connecting');
    const conn = peerRef.current.connect(hostId, { reliable: true });
    
    conn.on('open', () => {
      setConnections([conn]);
      setSyncStatus('connected');
    });
    
    conn.on('data', (data: any) => {
      setState(data as AppState);
    });
    
    conn.on('close', () => {
      setConnections([]);
      setSyncStatus('disconnected');
    });
  }, [uiMode]);

  const initPeer = useCallback((key: string) => {
    const cleanKey = sanitizeId(key);
    const hostId = `sbc-vault-host-${cleanKey}`;
    const myId = uiMode === 'laptop' ? hostId : `sbc-client-${cleanKey}-${Math.floor(Math.random() * 10000)}`;

    if (peerRef.current) peerRef.current.destroy();

    const peer = new Peer(myId);
    peerRef.current = peer;

    peer.on('open', () => {
      if (uiMode !== 'laptop') attemptConnection(hostId);
    });

    peer.on('connection', (conn) => {
      setConnections(prev => [...prev, conn]);
      setSyncStatus('connected');
      conn.on('open', () => conn.send(state));
      conn.on('data', (data: any) => setState(data as AppState));
      conn.on('close', () => setConnections(prev => prev.filter(c => c.peer !== conn.peer)));
    });

    peer.on('error', (err) => {
      console.error('Peer error:', err);
      if (err.type === 'peer-unavailable' && uiMode !== 'laptop') {
        reconnectTimeoutRef.current = setTimeout(() => attemptConnection(hostId), 5000);
      }
    });
  }, [uiMode, state, attemptConnection]);

  useEffect(() => {
    if (syncKey) initPeer(syncKey);
    return () => clearTimeout(reconnectTimeoutRef.current);
  }, [syncKey, uiMode]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    if (connections.length > 0) {
      connections.forEach(conn => conn.open && conn.send(state));
    }
  }, [state, connections]);

  useEffect(() => {
    const getRates = async () => {
      const rates = await fetchExchangeRates();
      setExchangeRates(rates);
    };
    getRates();
    const interval = setInterval(getRates, 600000);
    return () => clearInterval(interval);
  }, []);

  const totals = useMemo(() => {
    const opCash = state.outPartyEntries.reduce((s, e) => s + (Number(e.cash) || 0), 0);
    const opCard = state.outPartyEntries.reduce((s, e) => s + (Number(e.card) || 0), 0);
    const opPayPal = state.outPartyEntries.reduce((s, e) => s + (Number(e.paypal) || 0), 0);

    const s2CashIn = state.section2Entries.reduce((s, e) => s + (Number(e.cashIn) || 0), 0);
    const s2CashOut = state.section2Entries.reduce((s, e) => s + (Number(e.cashOut) || 0), 0);
    const s2Card = state.section2Entries.filter(e => e.isCard).reduce((s, e) => s + (Number(e.cashIn) || 0), 0);
    const s2PayPal = state.section2Entries.filter(e => e.isPayPal).reduce((s, e) => s + (Number(e.cashIn) || 0), 0);

    const totalIn = s2CashIn + opCash + opCard + opPayPal + state.finalBalanceFromPreviousDay;
    const cardPayPalTotal = opCard + opPayPal + s2Card + s2PayPal;
    
    // Updated property names to combinedCard and combinedPayPal to match DailyRecord interface
    return {
      totalIn,
      totalOut: s2CashOut + cardPayPalTotal,
      drawerBalance: totalIn - (s2CashOut + cardPayPalTotal),
      combinedCard: opCard + s2Card,
      combinedPayPal: opPayPal + s2PayPal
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
      // Map properties to satisfy union type of DailyRecord.totals
      totals: { ...totals, totalCashIn: totals.totalIn, totalCashOut: totals.totalOut }
    };
  }, [selectedHistoryDate, state, totals]);

  const handleEndDay = () => {
    if (isViewOnly || !window.confirm("Archiving today's records. Continue?")) return;
    const record: DailyRecord = {
      date: state.currentDate,
      outPartyEntries: [...state.outPartyEntries],
      section2Entries: [...state.section2Entries],
      openingBalance: state.finalBalanceFromPreviousDay,
      closingBalance: totals.drawerBalance,
      totals: { 
        ...totals, 
        totalCashIn: totals.totalIn, 
        totalCashOut: totals.totalOut, 
        outPartyCash: 0, 
        outPartyCard: 0, 
        outPartyPayPal: 0, 
        combinedCard: totals.combinedCard, 
        combinedPayPal: totals.combinedPayPal 
      }
    };
    setState(prev => ({
      ...prev,
      history: [record, ...prev.history].slice(0, 100),
      outPartyEntries: [],
      section2Entries: [],
      finalBalanceFromPreviousDay: totals.drawerBalance,
      currentDate: new Date().toISOString().split('T')[0]
    }));
  };

  const updateEntry = (type: 'outParty' | 'section2', id: string, field: string, value: any) => {
    if (isViewOnly) return;
    setState(prev => {
      const key = type === 'outParty' ? 'outPartyEntries' : 'section2Entries';
      return {
        ...prev,
        [key]: (prev[key] as any[]).map(e => e.id === id ? { ...e, [field]: value } : e)
      };
    });
  };

  const isIOS = uiMode === 'iphone';
  const isAndroid = uiMode === 'android';
  const isLaptop = uiMode === 'laptop';

  return (
    <div className={`min-h-screen flex flex-col transition-colors duration-500 ${isLaptop ? 'bg-[#f1f5f9]' : 'bg-white'}`}>
      
      {/* Platform Simulator (For Demo/Dev) */}
      <div className="fixed top-2 right-2 z-[300] hidden sm:flex bg-white/50 backdrop-blur rounded-full border border-slate-200 p-1">
        <button onClick={() => setUiMode('laptop')} className={`p-2 rounded-full ${isLaptop ? 'bg-white shadow text-indigo-600' : 'text-slate-400'}`}><Monitor size={16} /></button>
        <button onClick={() => setUiMode('android')} className={`p-2 rounded-full ${isAndroid ? 'bg-white shadow text-emerald-600' : 'text-slate-400'}`}><Smartphone size={16} /></button>
        <button onClick={() => setUiMode('iphone')} className={`p-2 rounded-full ${isIOS ? 'bg-white shadow text-slate-900' : 'text-slate-400'}`}><IphoneIcon size={16} /></button>
      </div>

      {/* Sync Modal */}
      {isSyncModalOpen && (
        <div className="fixed inset-0 z-[500] flex items-center justify-center p-6 bg-slate-900/60 backdrop-blur-md">
          <div className="bg-white w-full max-w-sm rounded-[2.5rem] p-8 text-center shadow-2xl border border-white/20">
            <div className="w-20 h-20 bg-indigo-600 rounded-3xl flex items-center justify-center text-white mx-auto mb-6 shadow-xl"><CloudSync size={40} /></div>
            <h2 className="text-2xl font-black mb-2">Vault Sync</h2>
            <p className="text-slate-500 text-sm mb-8 leading-relaxed">Enter your private secret key to link all devices instantly.</p>
            <input 
              type="text" 
              placeholder="e.g. shivas-vault-pro"
              className="w-full py-4 px-6 bg-slate-50 border-2 border-slate-100 rounded-2xl font-bold text-center outline-none focus:border-indigo-500 transition-all mb-4"
              onKeyDown={e => e.key === 'Enter' && (setSyncKey(e.currentTarget.value), localStorage.setItem(SYNC_KEY_STORAGE, e.currentTarget.value), setIsSyncModalOpen(false))}
            />
            <button 
              onClick={() => {
                const val = (document.querySelector('input') as HTMLInputElement).value;
                if(val) { setSyncKey(val); localStorage.setItem(SYNC_KEY_STORAGE, val); setIsSyncModalOpen(false); }
              }}
              className="w-full py-4 bg-slate-900 text-white rounded-2xl font-bold hover:bg-black transition-all active:scale-95"
            >
              Start Sync
            </button>
          </div>
        </div>
      )}

      {/* HEADER: Dynamic per OS */}
      <header className={`sticky top-0 z-[200] ${isIOS ? 'glass border-b border-slate-200/50' : isAndroid ? 'bg-indigo-700 text-white shadow-lg' : 'bg-white border-b border-slate-200'}`}>
        <div className={`max-w-7xl mx-auto px-6 py-4 flex items-center justify-between ${isIOS ? 'pt-[max(1rem,env(safe-area-inset-top))]' : ''}`}>
          <div className="flex items-center gap-4">
            {isLaptop && <div className="p-2 bg-indigo-600 text-white rounded-xl shadow-lg shadow-indigo-200"><Database size={24} /></div>}
            <div>
              <h1 className={`font-black tracking-tight leading-none ${isIOS ? 'text-xl' : isAndroid ? 'text-lg' : 'text-2xl'} ${isIOS ? 'text-slate-900' : ''}`}>SBC VAULT</h1>
              <div className="flex items-center gap-2 mt-1">
                <div className={`w-2 h-2 rounded-full ${syncStatus === 'connected' ? 'bg-emerald-500' : 'bg-rose-500 status-pulse'}`}></div>
                <span className={`text-[10px] font-bold uppercase tracking-widest opacity-60`}>{syncStatus === 'connected' ? 'Synced' : 'Offline'}</span>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className={`px-4 py-1.5 rounded-full text-[10px] font-black uppercase tracking-tighter ${isAndroid ? 'bg-indigo-600' : 'bg-slate-100 text-slate-500'}`}>{displayedData.date}</span>
            {isLaptop && !isViewOnly && (
              <button onClick={handleEndDay} className="px-5 py-2.5 bg-rose-500 text-white font-bold rounded-xl text-xs hover:bg-rose-600 transition-all flex items-center gap-2">
                <RefreshCcw size={14} /> End Day
              </button>
            )}
            {!isLaptop && <button onClick={() => setIsSyncModalOpen(true)} className="p-2 opacity-70"><Settings size={20} /></button>}
          </div>
        </div>
      </header>

      {/* MAIN CONTENT AREA */}
      <main className={`flex-1 max-w-7xl mx-auto w-full p-4 md:p-10 space-y-8 ${isIOS ? 'pb-32' : 'pb-24'}`}>
        
        {/* TOP METRICS GRID */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className={`p-8 rounded-[2.5rem] relative overflow-hidden group transition-all duration-500 ${isAndroid ? 'bg-slate-900 text-white android-shadow' : 'bg-white border border-slate-100 ios-shadow'}`}>
            <div className="absolute top-0 right-0 p-8 opacity-10 group-hover:scale-125 transition-transform"><ShieldCheck size={80} /></div>
            <span className="text-[10px] font-black uppercase tracking-[0.2em] opacity-60 mb-2 block">Net Drawer Balance</span>
            <div className={`text-4xl font-black ${isIOS ? 'text-slate-900' : ''}`}>Rs. {displayedData.totals.drawerBalance.toLocaleString()}</div>
          </div>
          <div className="bg-white p-6 rounded-[2.2rem] border border-slate-50 shadow-sm flex items-center gap-5">
            <div className="w-14 h-14 bg-emerald-50 text-emerald-600 rounded-2xl flex items-center justify-center"><TrendingUp size={24} /></div>
            <div>
              <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">USD Rate</span>
              <p className="text-xl font-black text-slate-900">Rs. {exchangeRates?.usdToLkr || '310'}</p>
            </div>
          </div>
          <div className="bg-white p-6 rounded-[2.2rem] border border-slate-50 shadow-sm flex items-center gap-5">
            <div className="w-14 h-14 bg-amber-50 text-amber-600 rounded-2xl flex items-center justify-center"><Zap size={24} /></div>
            <div>
              <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">EUR Rate</span>
              <p className="text-xl font-black text-slate-900">Rs. {exchangeRates?.eurToLkr || '335'}</p>
            </div>
          </div>
        </div>

        {/* View mode toggle or active section indicator */}
        {selectedHistoryDate && (
          <div className="bg-indigo-600 p-4 rounded-3xl flex items-center justify-between text-white shadow-xl">
             <div className="flex items-center gap-4">
               <History size={20} />
               <p className="font-bold text-sm uppercase tracking-widest">Archive Mode: {selectedHistoryDate}</p>
             </div>
             <button onClick={() => setSelectedHistoryDate(null)} className="px-4 py-2 bg-white text-indigo-600 rounded-xl font-black text-[10px]">Back to Live</button>
          </div>
        )}

        <div className={`grid grid-cols-1 ${isLaptop ? 'lg:grid-cols-12' : ''} gap-10`}>
          
          <div className={`${isLaptop ? 'lg:col-span-8' : ''} space-y-10`}>
            
            {/* LEDGER SECTION */}
            <section className={`bg-white rounded-[2.5rem] border border-slate-100 overflow-hidden ${isAndroid ? 'android-shadow' : 'ios-shadow'}`}>
              <div className="px-8 py-6 border-b border-slate-50 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-3 h-3 rounded-full bg-indigo-500"></div>
                  <h2 className="font-black text-lg tracking-tight">Ledger entries</h2>
                </div>
                {!isViewOnly && (
                  <button 
                    onClick={() => setState(prev => ({ ...prev, section2Entries: [{ id: Math.random().toString(), date: prev.currentDate, roomNo: '', description: '', cashIn: 0, cashOut: 0, isCard: false, isPayPal: false }, ...prev.section2Entries] }))}
                    className={`flex items-center gap-2 font-bold text-xs ${isAndroid ? 'bg-indigo-600 text-white px-4 py-2 rounded-full' : 'text-indigo-600'}`}
                  >
                    <PlusCircle size={18} /> {isLaptop ? 'Add Entry' : ''}
                  </button>
                )}
              </div>
              
              <div className="overflow-x-auto custom-scrollbar">
                <table className="w-full">
                  <thead className="bg-slate-50/50">
                    <tr className="text-[10px] font-black uppercase text-slate-400 tracking-widest">
                      <th className="px-8 py-4 text-left">RM</th>
                      <th className="px-8 py-4 text-left">Detail</th>
                      <th className="px-8 py-4 text-left">In</th>
                      <th className="px-8 py-4 text-left">Out</th>
                      <th className="px-8 py-4 text-center">Type</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-50">
                    {displayedData.section2Entries.map(entry => (
                      <tr key={entry.id} className="hover:bg-slate-50/50 transition-colors">
                        <td className="px-8 py-4"><input type="text" value={entry.roomNo} onChange={e => updateEntry('section2', entry.id, 'roomNo', e.target.value)} disabled={isViewOnly} className="w-12 bg-transparent font-black text-slate-900 outline-none" placeholder="#" /></td>
                        <td className="px-8 py-4"><input type="text" value={entry.description} onChange={e => updateEntry('section2', entry.id, 'description', e.target.value)} disabled={isViewOnly} className="w-full min-w-[200px] bg-transparent font-medium text-slate-600 outline-none" placeholder="Description..." /></td>
                        <td className="px-8 py-4"><input type="number" value={entry.cashIn || ''} onChange={e => updateEntry('section2', entry.id, 'cashIn', Number(e.target.value))} disabled={isViewOnly} className="w-24 bg-emerald-50 text-emerald-700 font-bold px-3 py-2 rounded-xl outline-none" placeholder="0" /></td>
                        <td className="px-8 py-4"><input type="number" value={entry.cashOut || ''} onChange={e => updateEntry('section2', entry.id, 'cashOut', Number(e.target.value))} disabled={isViewOnly} className="w-24 bg-rose-50 text-rose-700 font-bold px-3 py-2 rounded-xl outline-none" placeholder="0" /></td>
                        <td className="px-8 py-4">
                          <div className="flex justify-center gap-2">
                            <button onClick={() => updateEntry('section2', entry.id, 'isCard', !entry.isCard)} className={`w-8 h-8 rounded-lg font-black text-xs ${entry.isCard ? 'bg-orange-500 text-white' : 'bg-slate-100 text-slate-400'}`}>C</button>
                            <button onClick={() => updateEntry('section2', entry.id, 'isPayPal', !entry.isPayPal)} className={`w-8 h-8 rounded-lg font-black text-xs ${entry.isPayPal ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-400'}`}>P</button>
                          </div>
                        </td>
                      </tr>
                    ))}
                    {displayedData.section2Entries.length === 0 && (
                      <tr><td colSpan={5} className="py-12 text-center text-slate-300 font-bold text-xs uppercase tracking-widest italic">No entries for this period</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>

          {/* SIDEBAR / ANALYTICS */}
          <div className={`${isLaptop ? 'lg:col-span-4' : ''} space-y-8`}>
            
            <div className={`p-8 bg-white rounded-[2.5rem] border border-slate-100 ${isIOS ? 'ios-shadow' : 'android-shadow'}`}>
              <h3 className="font-black text-slate-900 flex items-center gap-3 mb-6"><LayoutDashboard size={20} className="text-indigo-600" /> Stats summary</h3>
              <div className="space-y-4">
                <div className="flex justify-between items-center p-4 bg-slate-50 rounded-2xl">
                  <span className="text-xs font-bold text-slate-500">Inflow Total</span>
                  <span className="font-black text-emerald-600">Rs. {displayedData.totals.totalCashIn.toLocaleString()}</span>
                </div>
                <div className="flex justify-between items-center p-4 bg-slate-50 rounded-2xl">
                  <span className="text-xs font-bold text-slate-500">Outflow Total</span>
                  <span className="font-black text-rose-600">Rs. {displayedData.totals.totalCashOut.toLocaleString()}</span>
                </div>
                <div className="h-px bg-slate-100 my-2"></div>
                <div className="flex justify-between items-center p-4">
                  <span className="text-xs font-bold text-slate-500">Card Revenue</span>
                  <span className="font-black text-orange-500">Rs. {displayedData.totals.combinedCard.toLocaleString()}</span>
                </div>
                <div className="flex justify-between items-center p-4">
                  <span className="text-xs font-bold text-slate-500">PayPal Revenue</span>
                  <span className="font-black text-indigo-600">Rs. {displayedData.totals.combinedPayPal.toLocaleString()}</span>
                </div>
              </div>
            </div>

            <div className={`p-8 bg-white rounded-[2.5rem] border border-slate-100 ${isIOS ? 'ios-shadow' : 'android-shadow'}`}>
              <h3 className="font-black text-slate-900 flex items-center gap-3 mb-6"><History size={20} className="text-indigo-600" /> Daily Archive</h3>
              <div className="space-y-3 max-h-[300px] overflow-y-auto custom-scrollbar pr-2">
                {state.history.map(record => (
                  <button 
                    key={record.date}
                    onClick={() => setSelectedHistoryDate(record.date)}
                    className={`w-full p-4 flex items-center justify-between rounded-2xl border transition-all ${selectedHistoryDate === record.date ? 'bg-slate-900 text-white border-slate-900' : 'bg-white border-slate-50 hover:border-indigo-100 text-slate-600'}`}
                  >
                    <span className="text-xs font-bold">{record.date}</span>
                    <span className="text-[10px] font-black opacity-60 tracking-tighter">Rs. {record.closingBalance.toLocaleString()}</span>
                  </button>
                ))}
              </div>
            </div>

          </div>
        </div>
      </main>

      {/* MOBILE NAV: Dynamic per OS */}
      {!isLaptop && (
        <nav className={`fixed bottom-0 left-0 right-0 z-[300] border-t flex justify-around items-center px-4 py-4 ${isIOS ? 'glass border-slate-200 ios-tab-bar' : 'bg-white border-slate-100 pb-6'}`}>
           <button onClick={() => { setActiveTab('ledger'); setSelectedHistoryDate(null); }} className={`flex flex-col items-center gap-1 transition-colors ${activeTab === 'ledger' ? 'text-indigo-600' : 'text-slate-400'}`}>
              <LayoutDashboard size={24} strokeWidth={activeTab === 'ledger' ? 2.5 : 2} />
              <span className="text-[10px] font-bold uppercase tracking-widest">Ledger</span>
           </button>
           
           {!isViewOnly && (
             <button 
               onClick={handleEndDay}
               className={`w-14 h-14 rounded-2xl flex items-center justify-center text-white -mt-10 shadow-2xl transition-transform active:scale-90 ${isAndroid ? 'bg-indigo-600 rounded-full' : 'bg-slate-900 ios-shadow'}`}
             >
               <RefreshCcw size={28} />
             </button>
           )}

           <button onClick={() => setActiveTab('archive')} className={`flex flex-col items-center gap-1 transition-colors ${activeTab === 'archive' ? 'text-indigo-600' : 'text-slate-400'}`}>
              <History size={24} strokeWidth={activeTab === 'archive' ? 2.5 : 2} />
              <span className="text-[10px] font-bold uppercase tracking-widest">Archive</span>
           </button>
        </nav>
      )}

      {/* FOOTER */}
      {isLaptop && (
        <footer className="bg-white border-t border-slate-200 p-8 mt-auto">
          <div className="max-w-7xl mx-auto flex items-center justify-between opacity-40">
            <div className="flex items-center gap-3 text-[10px] font-black uppercase tracking-[0.3em]"><FileText size={16} /> SBC Internal Management</div>
            <div className="text-[10px] font-black uppercase tracking-widest">Vault Pro v1.4.0 — High Availability Cloud</div>
          </div>
        </footer>
      )}

    </div>
  );
};

export default App;
