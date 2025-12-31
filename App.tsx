
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { AppState, OutPartyEntry, Section2Entry, ExchangeRates, DailyRecord } from './types';
import { fetchExchangeRates } from './services/geminiService';
import { 
  PlusCircle, 
  Trash2, 
  RefreshCw, 
  Monitor, 
  Smartphone, 
  Lock, 
  Unlock, 
  Calendar,
  ExternalLink,
  Wifi,
  QrCode,
  X,
  Zap,
  CheckCircle2,
  History,
  ChevronLeft,
  ArrowRight,
  TrendingUp,
  FileText
} from 'lucide-react';
import Peer, { DataConnection } from 'peerjs';

const STORAGE_KEY = 'shivas_beach_cabanas_state_v2';

const App: React.FC = () => {
  const [deviceType, setDeviceType] = useState<'laptop' | 'mobile'>('laptop');
  const [exchangeRates, setExchangeRates] = useState<(ExchangeRates & { sources?: any[] }) | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  
  // PeerJS State
  const [peerId, setPeerId] = useState<string>('');
  const [targetPeerId, setTargetPeerId] = useState<string>('');
  const [connections, setConnections] = useState<DataConnection[]>([]);
  const [isSyncModalOpen, setIsSyncModalOpen] = useState(false);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [selectedHistoryDate, setSelectedHistoryDate] = useState<string | null>(null);
  const [syncStatus, setSyncStatus] = useState<'idle' | 'hosting' | 'connected'>('idle');
  const peerRef = useRef<Peer | null>(null);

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

  const isViewOnly = deviceType === 'mobile' || !!selectedHistoryDate;

  // Sync Logic
  useEffect(() => {
    const peer = new Peer();
    peerRef.current = peer;
    peer.on('open', (id) => setPeerId(id));
    peer.on('connection', (conn) => {
      setConnections(prev => [...prev, conn]);
      setSyncStatus('hosting');
    });
    return () => peer.destroy();
  }, []);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    setIsSyncing(true);
    if (deviceType === 'laptop' && connections.length > 0) {
      connections.forEach(conn => {
        if (conn.open) conn.send(state);
      });
    }
    const timer = setTimeout(() => setIsSyncing(false), 800);
    return () => clearTimeout(timer);
  }, [state, connections, deviceType]);

  const connectToHost = () => {
    if (!targetPeerId || !peerRef.current) return;
    const conn = peerRef.current.connect(targetPeerId);
    conn.on('open', () => {
      setConnections([conn]);
      setSyncStatus('connected');
      setIsSyncModalOpen(false);
    });
    conn.on('data', (data: any) => {
      setState(data as AppState);
    });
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
  const getCalculationsForEntries = (
    outParty: OutPartyEntry[], 
    section2: Section2Entry[], 
    prevBalance: number
  ) => {
    const opCash = outParty.reduce((sum, e) => sum + Number(e.cash || 0), 0);
    const opCard = outParty.reduce((sum, e) => sum + Number(e.card || 0), 0);
    const opPayPal = outParty.reduce((sum, e) => sum + Number(e.paypal || 0), 0);

    let s2RowAdj = 0;
    section2.forEach(e => {
      if (e.isCard || e.isPayPal) s2RowAdj += Number(e.cashIn || 0);
    });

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
  };

  const currentCalculations = useMemo(() => 
    getCalculationsForEntries(state.outPartyEntries, state.section2Entries, state.finalBalanceFromPreviousDay),
    [state]
  );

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
    if (isViewOnly || !window.confirm("End Day? This saves today's record and carries over the balance.")) return;
    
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
      history: [record, ...prev.history].slice(0, 100), // Keep last 100 days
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
    <div className="min-h-screen flex flex-col bg-slate-50">
      
      {/* Modals: Sync & History */}
      {isSyncModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div className="bg-white rounded-3xl w-full max-w-md shadow-2xl relative border border-slate-200 p-8 text-center">
            <button onClick={() => setIsSyncModalOpen(false)} className="absolute top-4 right-4 text-slate-400"><X size={24} /></button>
            <div className="w-16 h-16 bg-indigo-100 text-indigo-600 rounded-2xl flex items-center justify-center mx-auto mb-4"><Wifi size={32} /></div>
            <h3 className="text-xl font-bold mb-6">Multi-Device Live Sync</h3>
            {deviceType === 'laptop' ? (
              <div className="space-y-4">
                <div className="p-4 bg-slate-50 rounded-xl border-2 border-dashed border-slate-200 font-mono text-xl font-black text-indigo-600 tracking-wider">
                  {peerId || '...'}
                </div>
                {peerId && <img src={`https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${peerId}`} className="mx-auto w-40 h-40 border p-2 bg-white rounded-xl" />}
                <p className="text-xs text-slate-400">Scan code on Android/iPhone to link live.</p>
              </div>
            ) : (
              <div className="space-y-4">
                <input value={targetPeerId} onChange={e => setTargetPeerId(e.target.value)} placeholder="Laptop Sync ID" className="w-full px-4 py-3 bg-slate-100 rounded-xl text-center font-bold" />
                <button onClick={connectToHost} className="w-full bg-indigo-600 text-white py-3 rounded-xl font-bold flex items-center justify-center gap-2 shadow-lg"><Zap size={18} /> Connect Now</button>
              </div>
            )}
          </div>
        </div>
      )}

      {isHistoryOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div className="bg-white rounded-3xl w-full max-w-xl shadow-2xl relative border border-slate-200 overflow-hidden flex flex-col max-h-[80vh]">
            <div className="p-6 border-b border-slate-100 flex justify-between items-center bg-slate-50">
               <h3 className="text-xl font-bold text-slate-800 flex items-center gap-2"><History size={20} className="text-indigo-600" /> Daily History</h3>
               <button onClick={() => setIsHistoryOpen(false)} className="text-slate-400"><X size={24} /></button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 custom-scrollbar space-y-2">
              <button 
                onClick={() => { setSelectedHistoryDate(null); setIsHistoryOpen(false); }}
                className={`w-full p-4 rounded-2xl border text-left flex justify-between items-center transition-all ${!selectedHistoryDate ? 'bg-indigo-50 border-indigo-200' : 'bg-white hover:bg-slate-50 border-slate-100'}`}
              >
                <div>
                  <div className="font-bold text-slate-800">Current Day (Live)</div>
                  <div className="text-xs text-slate-400 font-bold">{state.currentDate}</div>
                </div>
                <ArrowRight size={18} className="text-indigo-400" />
              </button>
              <div className="h-[1px] bg-slate-100 my-4"></div>
              {state.history.length === 0 ? (
                <div className="text-center py-10 text-slate-400 text-sm font-bold">No historical records found.</div>
              ) : (
                state.history.map(record => (
                  <button 
                    key={record.date}
                    onClick={() => { setSelectedHistoryDate(record.date); setIsHistoryOpen(false); }}
                    className={`w-full p-4 rounded-2xl border text-left flex justify-between items-center transition-all ${selectedHistoryDate === record.date ? 'bg-indigo-50 border-indigo-200' : 'bg-white hover:bg-slate-50 border-slate-100'}`}
                  >
                    <div>
                      <div className="font-bold text-slate-800">{record.date}</div>
                      <div className="text-xs text-slate-900 font-bold">Closing Balance: <span className="font-black text-green-700">Rs. {record.closingBalance.toLocaleString()}</span></div>
                    </div>
                    <ArrowRight size={18} className="text-slate-400" />
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Header */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-50 px-4 py-3 shadow-sm">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row justify-between items-center gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-indigo-600 rounded-xl flex items-center justify-center text-white font-bold shadow-lg">SBC</div>
            <div>
              <h1 className="text-xl font-bold text-slate-800">Shivas Beach Cabanas</h1>
              <div className="flex items-center gap-2">
                <button onClick={() => setIsHistoryOpen(true)} className="text-[10px] text-indigo-700 font-black uppercase tracking-tight flex items-center gap-1 hover:underline">
                  <Calendar size={10} /> {displayedData.date} {selectedHistoryDate && "(History)"}
                </button>
                {syncStatus !== 'idle' && (
                  <div className="flex items-center gap-1 px-1.5 py-0.5 bg-green-100 text-green-700 text-[9px] font-black uppercase rounded-full animate-pulse-green">
                    <Wifi size={8} /> Live Sync
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2">
               <button onClick={() => setIsHistoryOpen(true)} className="p-2 text-slate-700 hover:text-indigo-600 bg-slate-100 rounded-lg transition-colors"><History size={20} /></button>
               <button onClick={() => setIsSyncModalOpen(true)} className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-black ${syncStatus !== 'idle' ? 'bg-green-50 text-green-700 border-green-200' : 'bg-slate-50 text-slate-700 border-slate-200'}`}>
                 <Wifi size={14} /> {syncStatus === 'hosting' ? `${connections.length} Mobiles` : syncStatus === 'connected' ? 'Connected' : 'Sync'}
               </button>
            </div>

            <div className="flex bg-slate-100 p-1 rounded-lg">
              <button onClick={() => setDeviceType('laptop')} className={`p-1.5 rounded-md transition-all ${deviceType === 'laptop' ? 'bg-white shadow text-indigo-600' : 'text-slate-500'}`}><Monitor size={18} /></button>
              <button onClick={() => setDeviceType('mobile')} className={`p-1.5 rounded-md transition-all ${deviceType === 'mobile' ? 'bg-white shadow text-indigo-600' : 'text-slate-500'}`}><Smartphone size={18} /></button>
            </div>

            {!isViewOnly && (
              <button onClick={handleDayEnd} className="flex items-center gap-2 text-sm font-black text-white bg-red-600 hover:bg-red-700 px-4 py-1.5 rounded-lg shadow-md transition-all">
                <RefreshCw size={14} /> Day End
              </button>
            )}
            {selectedHistoryDate && (
              <button onClick={() => setSelectedHistoryDate(null)} className="flex items-center gap-2 text-sm font-black text-indigo-700 bg-indigo-50 px-4 py-1.5 rounded-lg border border-indigo-200">
                <ChevronLeft size={14} /> Back to Live
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl mx-auto w-full p-4 md:p-6 space-y-8 pb-24">
        
        {/* Google Finance Rates */}
        <div className="flex gap-3 overflow-x-auto pb-2 custom-scrollbar">
           <div className="flex-shrink-0 bg-white p-4 rounded-2xl border border-slate-200 shadow-sm min-w-[160px]">
              <div className="flex items-center justify-between mb-1">
                <div className="text-[10px] text-slate-500 font-black uppercase tracking-widest">USD TO LKR</div>
                <TrendingUp size={12} className="text-green-500" />
              </div>
              <div className="text-2xl font-black text-black leading-none">Rs. {exchangeRates?.usdToLkr || '---'}</div>
           </div>
           <div className="flex-shrink-0 bg-white p-4 rounded-2xl border border-slate-200 shadow-sm min-w-[160px]">
              <div className="flex items-center justify-between mb-1">
                <div className="text-[10px] text-slate-500 font-black uppercase tracking-widest">EUR TO LKR</div>
                <TrendingUp size={12} className="text-green-500" />
              </div>
              <div className="text-2xl font-black text-black leading-none">Rs. {exchangeRates?.eurToLkr || '---'}</div>
           </div>
        </div>

        {selectedHistoryDate && (
          <div className="bg-amber-50 border border-amber-200 p-4 rounded-2xl flex items-center gap-3 text-black font-black text-sm shadow-sm">
            <Lock size={18} className="text-amber-600" /> Viewing history record for {selectedHistoryDate}. Data is read-only.
          </div>
        )}

        {/* Section 1: Out Party Section */}
        <section className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
          <div className="p-4 bg-slate-50 border-b border-slate-200 flex justify-between items-center">
            <h2 className="font-black text-black flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-orange-500"></span> Out Party Section
            </h2>
            {!isViewOnly && (
              <button onClick={() => setState(prev => ({ ...prev, outPartyEntries: [...prev.outPartyEntries, { id: crypto.randomUUID(), date: prev.currentDate, cash: 0, card: 0, paypal: 0 }] }))} className="text-xs font-black text-indigo-700 hover:text-indigo-800 flex items-center gap-1">
                <PlusCircle size={14} /> Add Entry
              </button>
            )}
          </div>
          <div className="overflow-x-auto custom-scrollbar">
            <table className="w-full text-left">
              <thead className="bg-slate-100 text-[10px] uppercase tracking-widest font-black text-slate-600 border-b border-slate-200">
                <tr><th className="px-4 py-3 min-w-[120px]">Date</th><th className="px-4 py-3">Cash (Rs.)</th><th className="px-4 py-3">Card (Rs.)</th><th className="px-4 py-3">PayPal (Rs.)</th>{!isViewOnly && <th className="px-4 py-3 w-10"></th>}</tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {displayedData.outPartyEntries.map(entry => (
                  <tr key={entry.id} className="hover:bg-slate-50/50">
                    <td className="px-4 py-2"><input type="date" value={entry.date} disabled={isViewOnly} onChange={e => updateOutParty(entry.id, 'date', e.target.value)} className="w-full bg-transparent border-none focus:ring-0 text-sm font-black text-black" /></td>
                    <td className="px-4 py-2"><input type="number" value={entry.cash || ''} disabled={isViewOnly} placeholder="0" onChange={e => updateOutParty(entry.id, 'cash', Number(e.target.value))} className="w-full bg-blue-50/50 px-2 py-1 rounded text-sm font-black text-black placeholder:text-slate-400" /></td>
                    <td className="px-4 py-2"><input type="number" value={entry.card || ''} disabled={isViewOnly} placeholder="0" onChange={e => updateOutParty(entry.id, 'card', Number(e.target.value))} className="w-full bg-yellow-50 px-2 py-1 rounded text-sm font-black text-black placeholder:text-slate-400" /></td>
                    <td className="px-4 py-2"><input type="number" value={entry.paypal || ''} disabled={isViewOnly} placeholder="0" onChange={e => updateOutParty(entry.id, 'paypal', Number(e.target.value))} className="w-full bg-purple-50 px-2 py-1 rounded text-sm font-black text-black placeholder:text-slate-400" /></td>
                    {!isViewOnly && <td className="px-4 py-2"><button onClick={() => setState(prev => ({ ...prev, outPartyEntries: prev.outPartyEntries.filter(e => e.id !== entry.id) }))} className="text-red-500 hover:text-red-700"><Trash2 size={16} /></button></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Section 2: Cash Book Section */}
        <section className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
          <div className="p-4 bg-slate-50 border-b border-slate-200 flex justify-between items-center">
            <h2 className="font-black text-black flex items-center gap-2"><span className="w-2 h-2 rounded-full bg-blue-500"></span> Cash Book Section</h2>
            <div className="text-xs font-black text-black bg-white px-2 py-1 rounded border border-slate-300">Opening: Rs. {displayedData.openingBalance.toLocaleString()}</div>
          </div>
          <div className="overflow-x-auto custom-scrollbar">
            <table className="w-full text-left">
              <thead className="bg-slate-100 text-[10px] uppercase tracking-widest font-black text-slate-600 border-b border-slate-200">
                <tr><th className="px-4 py-3">Date</th><th className="px-4 py-3 w-14">Crd</th><th className="px-4 py-3 w-14">Ppl</th><th className="px-4 py-3 w-16">Rm</th><th className="px-4 py-3 min-w-[200px]">Description</th><th className="px-4 py-3">In (Rs.)</th><th className="px-4 py-3">Out (Rs.)</th>{!isViewOnly && <th className="px-4 py-3 w-10"></th>}</tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {displayedData.section2Entries.map(entry => (
                  <tr key={entry.id} className={`${entry.isCard ? 'bg-yellow-50/40' : entry.isPayPal ? 'bg-purple-50/40' : ''}`}>
                    <td className="px-4 py-2 text-xs font-black text-black">{entry.date}</td>
                    <td className="px-4 py-2 text-center"><input type="checkbox" checked={entry.isCard} disabled={isViewOnly} onChange={e => updateSection2(entry.id, 'isCard', e.target.checked)} className="w-4 h-4 rounded text-indigo-600" /></td>
                    <td className="px-4 py-2 text-center"><input type="checkbox" checked={entry.isPayPal} disabled={isViewOnly} onChange={e => updateSection2(entry.id, 'isPayPal', e.target.checked)} className="w-4 h-4 rounded text-indigo-600" /></td>
                    <td className="px-4 py-2"><input type="text" value={entry.roomNo} disabled={isViewOnly} placeholder="Rm" onChange={e => updateSection2(entry.id, 'roomNo', e.target.value)} className="w-full bg-transparent border-none font-black text-black placeholder:text-slate-400" /></td>
                    <td className="px-4 py-2"><input type="text" value={entry.description} disabled={isViewOnly} placeholder="Details" onChange={e => updateSection2(entry.id, 'description', e.target.value)} className="w-full bg-transparent border-none font-black text-black placeholder:text-slate-400" /></td>
                    <td className="px-4 py-2"><input type="number" value={entry.cashIn || ''} disabled={isViewOnly} placeholder="0" onChange={e => updateSection2(entry.id, 'cashIn', Number(e.target.value))} className="w-full bg-green-50 px-1 rounded font-black text-black placeholder:text-slate-500" /></td>
                    <td className="px-4 py-2"><input type="number" value={entry.cashOut || ''} disabled={isViewOnly} placeholder="0" onChange={e => updateSection2(entry.id, 'cashOut', Number(e.target.value))} className="w-full bg-red-50 px-1 rounded font-black text-black placeholder:text-slate-500" /></td>
                    {!isViewOnly && <td className="px-4 py-2"><button onClick={() => setState(prev => ({ ...prev, section2Entries: prev.section2Entries.filter(e => e.id !== entry.id) }))} className="text-red-400 hover:text-red-600"><Trash2 size={16} /></button></td>}
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-slate-50 font-black border-t-2 border-slate-200">
                <tr><td colSpan={5} className="px-4 py-3 text-[10px] uppercase text-slate-500">Totals</td><td className="px-4 py-3 text-green-700">Rs. {displayedData.totals.totalCashIn.toLocaleString()}</td><td className="px-4 py-3 text-red-700">Rs. {displayedData.totals.totalCashOut.toLocaleString()}</td>{!isViewOnly && <td></td>}</tr>
              </tfoot>
            </table>
          </div>
          {!isViewOnly && (
            <div className="p-4 bg-white border-t border-slate-100 flex justify-center">
               <button onClick={() => setState(prev => ({ ...prev, section2Entries: [...prev.section2Entries, { id: crypto.randomUUID(), date: prev.currentDate, isCard: false, isPayPal: false, roomNo: '', description: '', cashIn: 0, cashOut: 0 }] }))} className="flex items-center gap-2 text-indigo-700 font-black text-sm hover:bg-indigo-50 px-4 py-2 rounded-xl transition-colors"><PlusCircle size={18} /> New Entry</button>
            </div>
          )}
        </section>

        {/* Dashboard */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
           <div className="bg-white p-6 rounded-3xl shadow-sm border border-slate-200">
             <div className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1">Combined Cards</div>
             <div className="text-3xl font-black text-black">Rs. {displayedData.totals.combinedCard.toLocaleString()}</div>
           </div>
           <div className="bg-white p-6 rounded-3xl shadow-sm border border-slate-200">
             <div className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1">Combined PayPal</div>
             <div className="text-3xl font-black text-black">Rs. {displayedData.totals.combinedPayPal.toLocaleString()}</div>
           </div>
           <div className="bg-indigo-700 p-6 rounded-3xl shadow-xl shadow-indigo-100 text-white flex flex-col justify-between">
             <div className="text-[10px] font-black text-indigo-100 uppercase tracking-widest mb-1">Final Drawer Balance</div>
             <div className="text-4xl font-black">Rs. {displayedData.totals.drawerBalance.toLocaleString()}</div>
           </div>
        </div>
      </main>

      {syncStatus === 'connected' && (
        <div className="fixed bottom-24 sm:bottom-6 left-1/2 -translate-x-1/2 px-6 py-2 bg-green-700 text-white rounded-full shadow-2xl flex items-center gap-2 font-black text-sm animate-bounce z-[60]">
          <Zap size={16} /> Live Linked to Laptop
        </div>
      )}

      <footer className="bg-white border-t border-slate-200 p-4 mt-auto">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row justify-between items-center gap-2 text-[10px] text-slate-500 font-black uppercase tracking-wider">
          <div className="flex items-center gap-2 text-black"><FileText size={12} /> Shivas Beach Cabanas Management</div>
          <div className="flex gap-4">
            <span className="flex items-center gap-1"><div className="w-2 h-2 rounded-full bg-green-500"></div> System Online</span>
            <span className="text-black font-black">v1.3.1 - Enhanced Visibility</span>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default App;
