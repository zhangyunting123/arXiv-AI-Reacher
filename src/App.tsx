import React, { useState, useEffect, useCallback } from "react";
import { motion, AnimatePresence } from "motion/react";
import { 
  Search, 
  Download, 
  Calendar, 
  FileText, 
  ChevronRight, 
  LayoutGrid, 
  List, 
  Loader2, 
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  Archive,
  RefreshCcw,
  X,
  Sparkles
} from "lucide-react";
import { cn } from "@/src/lib/utils";
import { GoogleGenAI } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || "" });

interface Paper {
  id: string;
  full_id: string;
  title: string;
  summary: string;
  authors: string[];
  published: string;
  updated: string;
  pdf_url: string;
}

export default function App() {
  const [query, setQuery] = useState("cat:cs.AI");
  const categories = [
    { name: "AI 核心", query: "cat:cs.AI" },
    { name: "AIGC / LLM", query: "(abs:\"Generative AI\" OR abs:\"LLM\" OR abs:\"Diffusion\")" },
    { name: "3DGS (3D高斯)", query: "(abs:\"Gaussian Splatting\")" },
    { name: "视觉技术", query: "cat:cs.CV" },
    { name: "机器人学", query: "cat:cs.RO" },
    { name: "机器学习", query: "cat:cs.LG" },
    { name: "自动驾驶", query: "(abs:\"Autonomous Driving\" OR abs:\"Self-driving\")" },
  ];
  const [startDate, setStartDate] = useState("2026-03-01");
  const [endDate, setEndDate] = useState("2026-05-10");
  const [results, setResults] = useState<Paper[]>([]);
  const [totalResults, setTotalResults] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedPapers, setSelectedPapers] = useState<Set<string>>(new Set());
  const [viewMode, setViewMode] = useState<"grid" | "list">("list");
  const [batchName, setBatchName] = useState("arXiv_Downloader");
  const [localPath, setLocalPath] = useState("C:\\Downloads\\AI");
  const [isZipping, setIsZipping] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [translations, setTranslations] = useState<{ [key: string]: { text: string; loading: boolean } }>({});

  const [abortController, setAbortController] = useState<AbortController | null>(null);

  const handleSearch = useCallback(async (customQuery?: string) => {
    const searchQ = customQuery || query;
    if (!searchQ.trim()) {
      setError("请输入关键词后再进行搜索。");
      return;
    }
    setIsLoading(true);
    setError(null);
    setResults([]);
    setSelectedPapers(new Set());
    setTotalResults(null);

    try {
      const start = startDate.replace(/-/g, "") + "0000";
      const end = endDate.replace(/-/g, "") + "2359";
      const fullQuery = `${searchQ} AND submittedDate:[${start} TO ${end}]`;
      
      const response = await fetch(`/api/search?q=${encodeURIComponent(fullQuery)}&max_results=200`);
      
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error || "搜索请求失败，arXiv 服务器可能忙碌。");
      }
      
      const data = await response.json();
      setResults(data.papers);
      setTotalResults(data.total);
      if (data.papers.length === 0) setError("未找到匹配论文，请调整关键词或日期范围。");
    } catch (err: any) {
      if (err.name !== 'AbortError') {
        setError(err.message || "由于网络问题，搜索失败");
      }
    } finally {
      setIsLoading(false);
    }
  }, [query, startDate, endDate]);

  const toggleSelectAll = () => {
    if (results.length === 0) return;
    if (selectedPapers.size === results.length) {
      setSelectedPapers(new Set());
    } else {
      setSelectedPapers(new Set(results.map(p => p.id)));
    }
  };

  const toggleSelect = useCallback((id: string) => {
    setSelectedPapers(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const translatePaper = async (paper: Paper) => {
    if (translations[paper.id]?.text) return;
    
    setTranslations(prev => ({
      ...prev,
      [paper.id]: { text: "", loading: true }
    }));

    try {
      const response = await ai.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: `Translate the following academic paper abstract into professional, clear Chinese. Keep scientific terms accurate. Abstract:\n\n${paper.summary}`
      });
      
      const translatedText = response.text || "翻译完成，但内容为空。";
      
      setTranslations(prev => ({
        ...prev,
        [paper.id]: { text: translatedText, loading: false }
      }));
    } catch (err) {
      setTranslations(prev => ({
        ...prev,
        [paper.id]: { text: "翻译出错了，请重试。", loading: false }
      }));
    }
  };

  const cancelDownload = () => {
    if (abortController) {
      abortController.abort();
      setAbortController(null);
      setIsZipping(false);
    }
  };

  const handleBatchDownload = async () => {
    if (selectedPapers.size === 0) return;
    
    const controller = new AbortController();
    setAbortController(controller);
    setIsZipping(true);
    setDownloadProgress(0);

    const paperIds = Array.from(selectedPapers);
    const total = paperIds.length;

    try {
      for (let i = 0; i < total; i++) {
        if (controller.signal.aborted) break;

        const id = paperIds[i];
        const paper = results.find(p => p.id === id);
        if (!paper) continue;

        const url = `/api/download?id=${paper.id}&title=${encodeURIComponent(paper.title)}`;
        window.open(url, "_blank");
        
        setDownloadProgress(Math.round(((i + 1) / total) * 100));
        
        // Wait 1 second between downloads to prevent browser blocking
        await new Promise(resolve => {
          const timeout = setTimeout(resolve, 1000);
          controller.signal.addEventListener('abort', () => clearTimeout(timeout));
        });
      }
    } catch (err) {
      console.error("Batch download interrupted:", err);
    } finally {
      setIsZipping(false);
      setAbortController(null);
      if (!controller?.signal?.aborted) {
        setTimeout(() => setDownloadProgress(0), 3000);
      } else {
        setDownloadProgress(0);
      }
    }
  };

  const downloadPaper = (paper: Paper) => {
    const url = `/api/download?id=${paper.id}&title=${encodeURIComponent(paper.title)}`;
    window.open(url, "_blank");
  };

  return (
    <div className="max-w-6xl mx-auto px-4 py-12 min-h-screen">
      {/* Header */}
      <motion.div 
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ type: "spring", damping: 20 }}
        className="text-center mb-12"
      >
        <h1 className="text-6xl font-black tracking-tight text-slate-900 mb-6 font-sans">
          arXiv AI <span className="text-blue-600">RESEARCH</span> HUB
        </h1>
        <p className="text-slate-500 text-xl max-w-2xl mx-auto font-light leading-relaxed">
          极简、高效、智能。发现并批量下载最前沿的人工智能研究论文。
        </p>
      </motion.div>

      {/* Control Panel */}
      <motion.div 
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="glass rounded-[2rem] p-10 mb-12 shadow-2xl shadow-blue-900/5 border-white/40"
      >
        <form onSubmit={(e) => { e.preventDefault(); handleSearch(); }} className="grid grid-cols-1 md:grid-cols-4 gap-8">
          <div className="md:col-span-2">
            <label className="text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400 mb-3 block">发现关键词</label>
            <div className="relative group">
              <Search className="absolute left-5 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400 group-focus-within:text-blue-500 transition-colors" />
              <input 
                type="text" 
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索感兴趣的领域..."
                className="w-full pl-14 pr-6 py-4 bg-slate-50 border-2 border-transparent rounded-2xl focus:border-blue-500/20 focus:bg-white transition-all outline-none text-lg font-medium placeholder:text-slate-300"
              />
            </div>
            {/* Quick Categories */}
            <div className="flex flex-wrap gap-2 mt-4">
              {categories.map((cat) => (
                <button
                  key={cat.name}
                  type="button"
                  onClick={() => {
                    setQuery(cat.query);
                    setTimeout(() => handleSearch(cat.query), 0);
                  }}
                  className={cn(
                    "px-4 py-2 text-xs font-bold rounded-xl border transition-all active:scale-95",
                    query === cat.query 
                      ? "bg-blue-600 border-blue-600 text-white shadow-lg shadow-blue-200" 
                      : "bg-white border-slate-100 text-slate-500 hover:border-blue-200 hover:text-blue-600 hover:bg-blue-50/30"
                  )}
                >
                  {cat.name}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400 mb-3 block">起始日期</label>
            <div className="relative">
              <Calendar className="absolute left-5 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
              <input 
                type="date" 
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full pl-14 pr-4 py-4 bg-slate-50 border-2 border-transparent rounded-2xl focus:border-blue-500/20 focus:bg-white transition-all outline-none font-medium"
              />
            </div>
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400 mb-3 block">截止日期</label>
            <div className="relative">
              <Calendar className="absolute left-5 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
              <input 
                type="date" 
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full pl-14 pr-4 py-4 bg-slate-50 border-2 border-transparent rounded-2xl focus:border-blue-500/20 focus:bg-white transition-all outline-none font-medium"
              />
            </div>
          </div>
          
          <div className="md:col-span-4 flex flex-col sm:flex-row justify-between items-center gap-6 pt-8 border-t border-slate-100/50">
             <div className="flex gap-6 items-center">
                <div className="flex p-1 bg-slate-100/50 rounded-xl">
                  <button 
                    type="button"
                    onClick={() => setViewMode("list")}
                    className={cn("p-2 rounded-lg transition-all", viewMode === "list" ? "bg-white shadow-sm text-blue-600" : "text-slate-400 hover:text-slate-600")}
                  >
                    <List className="w-5 h-5" />
                  </button>
                  <button 
                    type="button"
                    onClick={() => setViewMode("grid")}
                    className={cn("p-2 rounded-lg transition-all", viewMode === "grid" ? "bg-white shadow-sm text-blue-600" : "text-slate-400 hover:text-slate-600")}
                  >
                    <LayoutGrid className="w-5 h-5" />
                  </button>
                </div>
                {results.length > 0 && (
                  <button
                    type="button"
                    onClick={toggleSelectAll}
                    className="text-xs font-bold text-slate-400 hover:text-blue-600 flex items-center gap-2 px-4 py-2 rounded-xl hover:bg-blue-50 transition-all uppercase tracking-wider group"
                  >
                    {selectedPapers.size === results.length ? "取消全选" : "一键全选"}
                    <span className="text-[10px] bg-slate-200 text-slate-500 px-2 py-0.5 rounded-lg group-hover:bg-blue-100 group-hover:text-blue-600">
                      {results.length}
                    </span>
                  </button>
                )}
             </div>

             <div className="flex flex-col sm:flex-row gap-6 items-center w-full sm:w-auto">
               <div className="flex flex-col items-center sm:items-end w-full sm:w-auto">
                 <label className="text-[9px] font-black uppercase text-slate-400 mb-2 tracking-tighter">
                   期望保存路径 (需手动在下载时指向)
                 </label>
                 <div className="relative w-full sm:w-64 group">
                   <Download className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-300 group-focus-within:text-blue-500 transition-colors" />
                   <input 
                      type="text" 
                      value={localPath}
                      onChange={(e) => setLocalPath(e.target.value)}
                      placeholder="例如: D:\Research\AI"
                      className="w-full bg-white border border-slate-100 rounded-xl pl-9 pr-4 py-2 text-xs font-bold text-slate-700 outline-none focus:border-blue-300 focus:ring-4 focus:ring-blue-50/50 transition-all text-left sm:text-right"
                   />
                 </div>
               </div>

               <div className="flex flex-col items-center sm:items-end w-full sm:w-auto">
                 <label className="text-[9px] font-black uppercase text-slate-400 mb-2 tracking-tighter">
                   保存名称 (ZIP 文件名)
                 </label>
                 <div className="relative w-full sm:w-48 group">
                   <Archive className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-300 group-focus-within:text-blue-500 transition-colors" />
                   <input 
                      type="text" 
                      value={batchName}
                      onChange={(e) => setBatchName(e.target.value)}
                      placeholder="例如: My_Research"
                      className="w-full bg-white border border-slate-100 rounded-xl pl-9 pr-4 py-2 text-xs font-bold text-slate-700 outline-none focus:border-blue-300 focus:ring-4 focus:ring-blue-50/50 transition-all text-left sm:text-right"
                   />
                 </div>
               </div>
               
               <div className="flex gap-4 w-full sm:w-auto">
                 <AnimatePresence>
                   {selectedPapers.size > 0 && (
                     <div className="flex gap-2 flex-1 sm:flex-none">
                       {isZipping && (
                         <motion.button
                           initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }}
                           type="button" onClick={cancelDownload}
                           className="px-4 py-4 bg-rose-50 text-rose-500 hover:bg-rose-100 rounded-2xl font-bold transition-all border border-rose-100"
                           title="取消下载"
                         >
                           <X className="w-5 h-5" />
                         </motion.button>
                       )}
                       <motion.button
                         initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 20 }}
                         type="button" onClick={handleBatchDownload} disabled={isZipping}
                         className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-8 py-4 bg-emerald-500 hover:bg-emerald-600 text-white rounded-2xl font-bold shadow-xl shadow-emerald-200 transition-all active:scale-95 disabled:opacity-80 relative overflow-hidden"
                       >
                         {isZipping && (
                           <div 
                             className="absolute inset-0 bg-white/20 transition-all duration-300 origin-left"
                             style={{ transform: `scaleX(${downloadProgress / 100})` }}
                           />
                         )}
                         <div className="relative flex items-center gap-2">
                           {isZipping ? (
                             <>
                               <Loader2 className="w-5 h-5 animate-spin" />
                               <span>下载中 {downloadProgress}%</span>
                             </>
                           ) : (
                             <>
                               <Download className="w-5 h-5" />
                               <span>批量下载 ({selectedPapers.size})</span>
                             </>
                           )}
                         </div>
                       </motion.button>
                     </div>
                   )}
                 </AnimatePresence>
                 <button 
                   type="submit" disabled={isLoading}
                   className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-10 py-4 bg-blue-600 hover:bg-blue-700 text-white rounded-2xl font-bold shadow-xl shadow-blue-200 transition-all active:scale-95 disabled:opacity-50 group"
                 >
                   {isLoading ? <Loader2 className="w-5 h-5 animate-spin" /> : <RefreshCcw className="w-5 h-5 group-hover:rotate-180 transition-transform duration-500" />}
                   立刻搜索
                 </button>
               </div>
             </div>
          </div>
        </form>
      </motion.div>

      {/* Results Section */}
      <AnimatePresence mode="wait">
        {error ? (
          <motion.div 
            key="error" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
            className="flex flex-col items-center justify-center p-24 glass rounded-[2.5rem] text-center border-rose-100"
          >
            <AlertCircle className="w-20 h-20 text-rose-500 mb-6" />
            <h2 className="text-2xl font-bold text-slate-800 mb-2">哎呀，出错了</h2>
            <p className="text-slate-500 text-lg max-w-md mx-auto">{error}</p>
          </motion.div>
        ) : results.length > 0 ? (
          <div className="space-y-8">
            <div className="flex justify-between items-center px-4">
              <div className="flex items-center gap-3">
                <div className="w-2 h-2 rounded-full bg-blue-500 animate-pulse" />
                <p className="text-slate-500 text-sm font-medium">
                  共找到 <span className="font-black text-slate-900 border-b-2 border-blue-100">{totalResults || results.length}</span> 篇文献
                </p>
              </div>
            </div>
            
            <motion.div 
              key="results" initial="hidden" animate="visible"
              variants={{ visible: { transition: { staggerChildren: 0.05 } } }}
              className={cn("gap-8", viewMode === "grid" ? "grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3" : "flex flex-col")}
            >
              {results.map((paper) => (
                <motion.div
                  key={paper.id}
                  variants={{ hidden: { opacity: 0, y: 20 }, visible: { opacity: 1, y: 0 } }}
                  onClick={() => toggleSelect(paper.id)}
                  className={cn(
                    "group relative glass cursor-pointer transition-all hover:shadow-[0_32px_64px_-12px_rgba(0,0,0,0.12)] overflow-hidden",
                    viewMode === "grid" ? "p-8 rounded-[2rem] h-full flex flex-col" : "p-6 rounded-2xl flex items-center gap-8",
                    selectedPapers.has(paper.id) && "ring-4 ring-blue-500/20 bg-blue-50/40 border-blue-200"
                  )}
                >
                  <div className={cn(
                    "absolute top-6 right-6 w-7 h-7 rounded-full border-2 flex items-center justify-center transition-all z-10",
                    selectedPapers.has(paper.id) ? "bg-blue-600 border-blue-600 scale-110 shadow-lg" : "border-slate-200 bg-white group-hover:border-blue-300"
                  )}>
                    {selectedPapers.has(paper.id) && <CheckCircle2 className="w-4 h-4 text-white" />}
                  </div>

                  {viewMode === "grid" ? (
                    <>
                      <div className="flex items-center gap-3 mb-6">
                        <div className="px-3 py-1 bg-blue-100/50 text-blue-700 text-[9px] font-black rounded-lg uppercase tracking-wider">
                          {paper.id.split('.')[0] || 'cs.AI'}
                        </div>
                        <span className="text-[10px] text-slate-400 font-mono font-bold">{paper.published.split('T')[0]}</span>
                      </div>
                      
                      <h3 className="text-xl font-black text-slate-900 mb-4 line-clamp-2 leading-tight group-hover:text-blue-600 transition-colors font-sans">
                        {paper.title}
                      </h3>

                      <div className="relative mb-6">
                        <p className={cn("text-slate-500 text-sm leading-relaxed transition-all", translations[paper.id]?.text ? "line-clamp-2 opacity-50" : "line-clamp-4")}>
                          {paper.summary}
                        </p>
                        
                        {translations[paper.id]?.text ? (
                          <motion.div 
                            initial={{ opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }}
                            className="mt-4 p-4 bg-white/60 rounded-2xl border border-blue-50 text-slate-700 text-sm leading-relaxed"
                          >
                            <div className="text-[9px] uppercase font-black text-blue-500 mb-2 flex items-center gap-1.5">
                              <Sparkles className="w-3 h-3" /> AI 核心摘要翻译
                            </div>
                            <p>{translations[paper.id].text}</p>
                          </motion.div>
                        ) : (
                          <button
                            onClick={(e) => { e.stopPropagation(); translatePaper(paper); }}
                            disabled={translations[paper.id]?.loading}
                            className="mt-3 text-[10px] font-black text-blue-600 hover:text-blue-800 flex items-center gap-2 py-1 px-3 bg-blue-50/50 rounded-lg transition-all disabled:opacity-50 uppercase tracking-widest"
                          >
                            {translations[paper.id]?.loading ? <><Loader2 className="w-3 h-3 animate-spin"/> Translating...</> : <><RefreshCcw className="w-3 h-3"/> AI 中文翻译</>}
                          </button>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-1.5 mt-auto pt-6 border-t border-slate-100/50">
                        {paper.authors.slice(0, 3).map(author => (
                          <span key={author} className="text-[10px] font-bold px-3 py-1 bg-slate-50 text-slate-400 rounded-lg">{author}</span>
                        ))}
                      </div>

                      <div className="flex items-center gap-3 mt-8">
                        <button 
                          onClick={(e) => { e.stopPropagation(); downloadPaper(paper); }}
                          className="flex-1 flex items-center justify-center gap-2 py-4 px-6 bg-slate-900 text-white rounded-2xl text-[10px] font-black uppercase tracking-widest hover:bg-blue-600 transition-all shadow-lg active:scale-95"
                        >
                          <Download className="w-4 h-4" /> PDF 下载
                        </button>
                        <a href={`https://arxiv.org/abs/${paper.id}`} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="p-4 bg-slate-100 text-slate-400 rounded-2xl hover:bg-slate-200 transition-all">
                          <ExternalLink className="w-5 h-5" />
                        </a>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-4 mb-2">
                          <span className="text-xs text-slate-400 font-mono font-bold whitespace-nowrap">{paper.published.split('T')[0]}</span>
                          <h3 className="text-lg font-black text-slate-900 truncate group-hover:text-blue-600 transition-colors font-sans">{paper.title}</h3>
                        </div>
                        <p className="text-slate-400 text-xs truncate italic font-medium">{paper.authors.join(", ")}</p>
                      </div>
                      <div className="flex items-center gap-4">
                        <button onClick={(e) => { e.stopPropagation(); downloadPaper(paper); }} className="flex items-center gap-2 py-3 px-6 bg-slate-900 text-white rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-blue-600 transition-all">
                          <Download className="w-4 h-4" /> 下载
                        </button>
                        <a href={`https://arxiv.org/abs/${paper.id}`} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="p-3 bg-slate-50 text-slate-300 rounded-xl hover:bg-slate-100 transition-all">
                          <ExternalLink className="w-5 h-5" />
                        </a>
                      </div>
                    </>
                  )}
                </motion.div>
              ))}
            </motion.div>
          </div>
        ) : !isLoading && (
          <motion.div 
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} 
            className="flex flex-col items-center justify-center p-32 glass rounded-[3rem] text-center border-dashed border-4 border-slate-100 bg-transparent"
          >
            <div className="w-24 h-24 bg-slate-50 rounded-full flex items-center justify-center mb-8">
              <FileText className="w-12 h-12 text-slate-200" />
            </div>
            <h2 className="text-3xl font-black text-slate-400 mb-4 font-sans">准备绪，静候指令</h2>
            <p className="text-slate-300 text-lg max-w-sm mx-auto">输入分类关键词或点击快捷标签，探索 arXiv 上的科研新视界</p>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Loading Overlay */}
      {isLoading && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-white/40 backdrop-blur-md">
          <div className="glass p-12 rounded-[2.5rem] flex flex-col items-center shadow-2xl border-white/60">
            <Loader2 className="w-16 h-16 text-blue-600 animate-spin mb-8" />
            <p className="text-slate-800 text-lg font-black tracking-tight mb-2">正在同步 arXiv 数据...</p>
          </div>
        </div>
      )}
    </div>
  );
}
