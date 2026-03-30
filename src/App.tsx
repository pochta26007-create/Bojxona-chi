/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef } from 'react';
import { GoogleGenAI, Type } from "@google/genai";
import { 
  Camera, 
  Upload, 
  Mic, 
  MicOff, 
  Search, 
  Calculator, 
  FileText, 
  AlertCircle,
  CheckCircle2,
  Loader2,
  Image as ImageIcon,
  History,
  X
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import ReactMarkdown from 'react-markdown';
import { cn } from './lib/utils';

// --- Types ---

interface CustomsResult {
  tiftnCode: string;
  productName: string;
  description: string;
  dutyRate: number; // %
  vatRate: number;  // %
  exciseRate: number; // %
  customsFee: number; // % or fixed
  additionalNotes: string;
  legalReferences: string; // New field for laws and decrees
}

interface CalculationResult {
  valueUsd: number;
  dutyAmount: number;
  vatAmount: number;
  exciseAmount: number;
  feeAmount: number;
  totalTaxes: number;
  totalCost: number;
}

// --- Constants ---

const GEMINI_MODEL = "gemini-3-flash-preview";
const BHM_UZS = 412000;
const USD_TO_UZS = 12850; // O'rtacha kurs, hisob-kitob uchun

export default function App() {
  const [image, setImage] = useState<string | null>(null);
  const [description, setDescription] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [result, setResult] = useState<CustomsResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [valueUsd, setValueUsd] = useState<number>(0);
  const [calcResult, setCalcResult] = useState<CalculationResult | null>(null);
  
  const fileInputRef = useRef<HTMLInputElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  // --- AI Logic ---

  const identifyProduct = async (base64Image?: string, textInput?: string, audioBase64?: string) => {
    setIsLoading(true);
    setError(null);
    setResult(null);
    setCalcResult(null);

    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });
      
      const prompt = `
        Siz O'zbekiston Respublikasi bojxona ekspertisiz. 
        Sizga taqdim etilgan rasm, matn yoki ovozli habar asosida tovarning TIFTN (HS) kodini aniqlashingiz kerak.
        
        Quyidagi ma'lumotlarni JSON formatida qaytaring:
        1. tiftnCode: 10 xonali TIFTN kodi.
        2. productName: Tovarning qisqa nomi.
        3. description: Tovar haqida batafsil ma'lumot va nima uchun ushbu kod tanlangani.
        4. dutyRate: Import boj stavkasi (foizda, masalan 5, 10, 20).
        5. vatRate: QQS stavkasi (O'zbekistonda hozirda 12%).
        6. exciseRate: Aksiz solig'i stavkasi (agar bo'lsa, foizda, bo'lmasa 0).
        7. customsFee: Bojxona yig'imi (foizda, odatda 0.01% yoki qiymatga qarab).
        8. additionalNotes: Qo'shimcha sertifikatlar (sertifikatlash, fitosanitariya va h.k.) haqida eslatma.
        9. legalReferences: To'lovlar va notarif choralar qaysi qonun hujjatlari (Prezident farmonlari, Vazirlar Mahkamasi qarorlari, Bojxona kodeksi) bilan belgilanganligi haqida qisqacha ma'lumot.

        Javob faqat JSON formatida bo'lsin.
      `;

      const parts: any[] = [{ text: prompt }];
      
      if (base64Image) {
        parts.push({
          inlineData: {
            mimeType: "image/jpeg",
            data: base64Image.split(',')[1]
          }
        });
      }

      if (textInput) {
        parts.push({ text: `Tovar tavsifi: ${textInput}` });
      }

      if (audioBase64) {
        parts.push({
          inlineData: {
            mimeType: "audio/webm",
            data: audioBase64
          }
        });
      }

      const response = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: [{ parts }],
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              tiftnCode: { type: Type.STRING },
              productName: { type: Type.STRING },
              description: { type: Type.STRING },
              dutyRate: { type: Type.NUMBER },
              vatRate: { type: Type.NUMBER },
              exciseRate: { type: Type.NUMBER },
              customsFee: { type: Type.NUMBER },
              additionalNotes: { type: Type.STRING },
              legalReferences: { type: Type.STRING }
            },
            required: ["tiftnCode", "productName", "description", "dutyRate", "vatRate", "exciseRate", "customsFee", "additionalNotes", "legalReferences"]
          }
        }
      });

      const data = JSON.parse(response.text || "{}") as CustomsResult;
      setResult(data);
    } catch (err) {
      console.error(err);
      setError("Tovarni aniqlashda xatolik yuz berdi. Iltimos qaytadan urinib ko'ring.");
    } finally {
      setIsLoading(false);
    }
  };

  // --- Handlers ---

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setImage(reader.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder;
      audioChunksRef.current = [];

      mediaRecorder.ondataavailable = (e) => {
        audioChunksRef.current.push(e.data);
      };

      mediaRecorder.onstop = async () => {
        const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        const reader = new FileReader();
        reader.onloadend = () => {
          const base64Audio = (reader.result as string).split(',')[1];
          identifyProduct(image || undefined, description, base64Audio);
        };
        reader.readAsDataURL(audioBlob);
      };

      mediaRecorder.start();
      setIsRecording(true);
    } catch (err) {
      console.error("Mic error:", err);
      setError("Mikrofonga ruxsat berilmadi.");
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
    }
  };

  const calculateTaxes = () => {
    if (!result || valueUsd <= 0) return;

    const duty = (valueUsd * result.dutyRate) / 100;
    const excise = (valueUsd * result.exciseRate) / 100;
    
    // VAT is calculated on (Value + Duty + Excise)
    const vatBase = valueUsd + duty + excise;
    const vat = (vatBase * result.vatRate) / 100;
    
    // Customs Fee based on BHM scale
    let feeBhmMultiplier = 1;
    if (valueUsd <= 10000) feeBhmMultiplier = 1;
    else if (valueUsd <= 20000) feeBhmMultiplier = 1.5;
    else if (valueUsd <= 40000) feeBhmMultiplier = 2.5;
    else if (valueUsd <= 60000) feeBhmMultiplier = 4;
    else if (valueUsd <= 100000) feeBhmMultiplier = 7;
    else if (valueUsd <= 200000) feeBhmMultiplier = 10;
    else if (valueUsd <= 500000) feeBhmMultiplier = 15;
    else if (valueUsd <= 1000000) feeBhmMultiplier = 20;
    else feeBhmMultiplier = 25;

    const feeUzs = feeBhmMultiplier * BHM_UZS;
    const feeAmount = feeUzs / USD_TO_UZS; // Convert to USD for total

    const totalTaxes = duty + vat + excise + feeAmount;
    
    setCalcResult({
      valueUsd,
      dutyAmount: duty,
      vatAmount: vat,
      exciseAmount: excise,
      feeAmount,
      totalTaxes,
      totalCost: valueUsd + totalTaxes
    });
  };

  return (
    <div className="min-h-screen bg-[#F8F9FA] text-[#1A1A1A] font-sans selection:bg-orange-100">
      {/* Header */}
      <header className="sticky top-0 z-50 bg-white/80 backdrop-blur-md border-b border-gray-200">
        <div className="max-w-5xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-10 h-10 bg-orange-600 rounded-xl flex items-center justify-center shadow-lg shadow-orange-200">
              <Calculator className="text-white w-6 h-6" />
            </div>
            <div>
              <h1 className="font-bold text-lg tracking-tight">Bojxona Eksperti</h1>
              <p className="text-[10px] uppercase tracking-widest text-gray-500 font-semibold">Uzbekistan Customs AI</p>
            </div>
          </div>
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-gray-600">
            <a href="#" className="hover:text-orange-600 transition-colors">TIFTN Qidiruv</a>
            <a href="#" className="hover:text-orange-600 transition-colors">Stavkalar</a>
            <a href="#" className="hover:text-orange-600 transition-colors">Qoidalar</a>
          </nav>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 py-8 md:py-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          
          {/* Input Section */}
          <div className="lg:col-span-5 space-y-6">
            <section className="bg-white rounded-3xl p-6 shadow-sm border border-gray-100">
              <h2 className="text-xl font-bold mb-6 flex items-center gap-2">
                <ImageIcon className="w-5 h-5 text-orange-600" />
                Tovar ma'lumotlari
              </h2>
              
              <div className="space-y-6">
                {/* Image Upload */}
                <div 
                  onClick={() => fileInputRef.current?.click()}
                  className={cn(
                    "relative aspect-video rounded-2xl border-2 border-dashed flex flex-col items-center justify-center cursor-pointer transition-all overflow-hidden group",
                    image ? "border-orange-500 bg-orange-50" : "border-gray-200 hover:border-orange-400 hover:bg-gray-50"
                  )}
                >
                  {image ? (
                    <>
                      <img src={image} alt="Preview" className="w-full h-full object-cover" />
                      <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                        <p className="text-white text-sm font-medium">Rasmni almashtirish</p>
                      </div>
                      <button 
                        onClick={(e) => { e.stopPropagation(); setImage(null); }}
                        className="absolute top-2 right-2 w-8 h-8 bg-white/90 rounded-full flex items-center justify-center shadow-md hover:bg-white transition-colors"
                      >
                        <X className="w-4 h-4 text-gray-600" />
                      </button>
                    </>
                  ) : (
                    <div className="text-center p-6">
                      <div className="w-12 h-12 bg-gray-100 rounded-full flex items-center justify-center mx-auto mb-3 group-hover:scale-110 transition-transform">
                        <Upload className="w-6 h-6 text-gray-400" />
                      </div>
                      <p className="text-sm font-medium text-gray-600">Tovar rasmini yuklang</p>
                      <p className="text-xs text-gray-400 mt-1">JPG, PNG formatlar</p>
                    </div>
                  )}
                  <input 
                    type="file" 
                    ref={fileInputRef} 
                    onChange={handleImageUpload} 
                    accept="image/*" 
                    className="hidden" 
                  />
                </div>

                {/* Description Input */}
                <div className="space-y-2">
                  <label className="text-xs font-bold uppercase tracking-wider text-gray-400 ml-1">Qo'shimcha izoh</label>
                  <textarea 
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Tovar nomi, tarkibi, ishlatilish sohasi haqida yozing..."
                    className="w-full min-h-[100px] bg-gray-50 border border-gray-200 rounded-2xl p-4 text-sm focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500 outline-none transition-all resize-none"
                  />
                </div>

                {/* Actions */}
                <div className="flex gap-3">
                  <button 
                    onClick={isRecording ? stopRecording : startRecording}
                    className={cn(
                      "flex-1 h-14 rounded-2xl flex items-center justify-center gap-2 font-bold transition-all",
                      isRecording 
                        ? "bg-red-500 text-white animate-pulse shadow-lg shadow-red-200" 
                        : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                    )}
                  >
                    {isRecording ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                    {isRecording ? "To'xtatish" : "Ovozli habar"}
                  </button>
                  
                  <button 
                    disabled={isLoading || (!image && !description)}
                    onClick={() => identifyProduct(image || undefined, description)}
                    className="flex-[2] h-14 bg-orange-600 text-white rounded-2xl flex items-center justify-center gap-2 font-bold shadow-lg shadow-orange-200 hover:bg-orange-700 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
                  >
                    {isLoading ? <Loader2 className="w-5 h-5 animate-spin" /> : <Search className="w-5 h-5" />}
                    TIFTN Kodini aniqlash
                  </button>
                </div>
              </div>
            </section>

            {error && (
              <motion.div 
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="bg-red-50 border border-red-100 p-4 rounded-2xl flex items-start gap-3"
              >
                <AlertCircle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
                <p className="text-sm text-red-700 font-medium">{error}</p>
              </motion.div>
            )}
          </div>

          {/* Results Section */}
          <div className="lg:col-span-7 space-y-6">
            <AnimatePresence mode="wait">
              {!result && !isLoading && (
                <motion.div 
                  key="empty"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="h-full min-h-[400px] bg-white rounded-3xl border border-dashed border-gray-200 flex flex-col items-center justify-center text-center p-12"
                >
                  <div className="w-20 h-20 bg-gray-50 rounded-full flex items-center justify-center mb-6">
                    <FileText className="w-10 h-10 text-gray-300" />
                  </div>
                  <h3 className="text-xl font-bold text-gray-800 mb-2">Natijalar bu yerda ko'rinadi</h3>
                  <p className="text-gray-500 max-w-xs">Tovar rasmini yuklang yoki tavsifini yozing, AI sizga TIFTN kodi va bojxona to'lovlarini aniqlab beradi.</p>
                </motion.div>
              )}

              {isLoading && (
                <motion.div 
                  key="loading"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="h-full min-h-[400px] bg-white rounded-3xl border border-gray-100 flex flex-col items-center justify-center text-center p-12"
                >
                  <div className="relative mb-8">
                    <div className="w-24 h-24 border-4 border-orange-100 border-t-orange-600 rounded-full animate-spin" />
                    <div className="absolute inset-0 flex items-center justify-center">
                      <Search className="w-8 h-8 text-orange-600 animate-pulse" />
                    </div>
                  </div>
                  <h3 className="text-xl font-bold text-gray-800 mb-2">Tahlil qilinmoqda...</h3>
                  <p className="text-gray-500">Sun'iy intellekt tovarni o'rganmoqda va TIFTN kodini qidirmoqda.</p>
                </motion.div>
              )}

              {result && (
                <motion.div 
                  key="result"
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="space-y-6"
                >
                  {/* Identification Card */}
                  <div className="bg-white rounded-3xl p-8 shadow-sm border border-gray-100 relative overflow-hidden">
                    <div className="absolute top-0 right-0 w-32 h-32 bg-orange-50 rounded-bl-full -mr-16 -mt-16 opacity-50" />
                    
                    <div className="flex items-start justify-between mb-8">
                      <div>
                        <div className="flex items-center gap-2 text-green-600 font-bold text-sm mb-2">
                          <CheckCircle2 className="w-4 h-4" />
                          Muvaffaqiyatli aniqlandi
                        </div>
                        <h2 className="text-3xl font-black text-gray-900 leading-tight">{result.productName}</h2>
                      </div>
                      <div className="text-right">
                        <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1">TIFTN KODI</p>
                        <p className="text-2xl font-mono font-bold text-orange-600 tracking-tighter">{result.tiftnCode}</p>
                      </div>
                    </div>

                    <div className="prose prose-sm max-w-none text-gray-600 mb-8">
                      <ReactMarkdown>{result.description}</ReactMarkdown>
                    </div>

                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4 py-6 border-y border-gray-100">
                      <div className="space-y-1">
                        <p className="text-[10px] font-bold text-gray-400 uppercase">Boj</p>
                        <p className="text-lg font-bold">{result.dutyRate}%</p>
                      </div>
                      <div className="space-y-1">
                        <p className="text-[10px] font-bold text-gray-400 uppercase">QQS</p>
                        <p className="text-lg font-bold">{result.vatRate}%</p>
                      </div>
                      <div className="space-y-1">
                        <p className="text-[10px] font-bold text-gray-400 uppercase">Aksiz</p>
                        <p className="text-lg font-bold">{result.exciseRate}%</p>
                      </div>
                      <div className="space-y-1">
                        <p className="text-[10px] font-bold text-gray-400 uppercase">Yig'im</p>
                        <p className="text-lg font-bold">{result.customsFee}%</p>
                      </div>
                    </div>

                    <div className="mt-6 flex flex-col gap-4">
                      <div className="flex items-start gap-3 bg-blue-50 p-4 rounded-2xl">
                        <AlertCircle className="w-5 h-5 text-blue-500 shrink-0 mt-0.5" />
                        <p className="text-xs text-blue-700 leading-relaxed">
                          <span className="font-bold block mb-1">Muhim eslatma va notarif choralar:</span>
                          {result.additionalNotes}
                        </p>
                      </div>

                      <div className="flex items-start gap-3 bg-gray-50 p-4 rounded-2xl border border-gray-100">
                        <FileText className="w-5 h-5 text-gray-500 shrink-0 mt-0.5" />
                        <div className="text-xs text-gray-600 leading-relaxed">
                          <span className="font-bold block mb-1 text-gray-800">Huquqiy asoslar (Normativ hujjatlar):</span>
                          <ReactMarkdown>{result.legalReferences}</ReactMarkdown>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Calculator Card */}
                  <div className="bg-white rounded-3xl p-8 shadow-sm border border-gray-100">
                    <h3 className="text-xl font-bold mb-6 flex items-center gap-2">
                      <Calculator className="w-5 h-5 text-orange-600" />
                      To'lovlar hisob-kitobi
                    </h3>
                    
                    <div className="flex flex-col md:flex-row gap-6 items-end">
                      <div className="flex-1 space-y-2">
                        <label className="text-xs font-bold uppercase tracking-wider text-gray-400 ml-1">Tovar qiymati (USD)</label>
                        <div className="relative">
                          <span className="absolute left-4 top-1/2 -translate-y-1/2 font-bold text-gray-400">$</span>
                          <input 
                            type="number" 
                            value={valueUsd || ''}
                            onChange={(e) => setValueUsd(Number(e.target.value))}
                            placeholder="0.00"
                            className="w-full h-14 bg-gray-50 border border-gray-200 rounded-2xl pl-8 pr-4 font-bold text-lg focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500 outline-none transition-all"
                          />
                        </div>
                      </div>
                      <button 
                        onClick={calculateTaxes}
                        className="h-14 px-8 bg-[#1A1A1A] text-white rounded-2xl font-bold hover:bg-black transition-all shadow-lg shadow-gray-200"
                      >
                        Hisoblash
                      </button>
                    </div>

                    {calcResult && (
                      <motion.div 
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="mt-8 space-y-4"
                      >
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div className="p-4 bg-gray-50 rounded-2xl border border-gray-100 flex justify-between items-center">
                            <span className="text-sm text-gray-500">Boj to'lovi</span>
                            <span className="font-bold">${calcResult.dutyAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                          </div>
                          <div className="p-4 bg-gray-50 rounded-2xl border border-gray-100 flex justify-between items-center">
                            <span className="text-sm text-gray-500">QQS (12%)</span>
                            <span className="font-bold">${calcResult.vatAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                          </div>
                          <div className="p-4 bg-gray-50 rounded-2xl border border-gray-100 flex justify-between items-center">
                            <span className="text-sm text-gray-500">Aksiz solig'i</span>
                            <span className="font-bold">${calcResult.exciseAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                          </div>
                          <div className="p-4 bg-gray-50 rounded-2xl border border-gray-100 flex justify-between items-center">
                            <div className="flex flex-col">
                              <span className="text-sm text-gray-500">Bojxona yig'imi</span>
                              <span className="text-[10px] text-gray-400 font-mono">BHM asosida</span>
                            </div>
                            <div className="text-right">
                              <p className="font-bold">${calcResult.feeAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}</p>
                              <p className="text-[10px] text-gray-400">~{(calcResult.feeAmount * USD_TO_UZS).toLocaleString()} UZS</p>
                            </div>
                          </div>
                        </div>

                        <div className="p-6 bg-orange-600 rounded-2xl text-white flex flex-col md:flex-row justify-between items-center gap-4 shadow-xl shadow-orange-100">
                          <div>
                            <p className="text-orange-100 text-xs font-bold uppercase tracking-widest mb-1">Jami to'lovlar</p>
                            <p className="text-3xl font-black">${calcResult.totalTaxes.toLocaleString(undefined, { minimumFractionDigits: 2 })}</p>
                            <p className="text-xs text-orange-100 font-medium mt-1">~{(calcResult.totalTaxes * USD_TO_UZS).toLocaleString()} UZS</p>
                          </div>
                          <div className="text-right">
                            <p className="text-orange-100 text-xs font-bold uppercase tracking-widest mb-1">Jami tannarx</p>
                            <p className="text-xl font-bold">${calcResult.totalCost.toLocaleString(undefined, { minimumFractionDigits: 2 })}</p>
                            <p className="text-xs text-orange-100 font-medium mt-1">~{(calcResult.totalCost * USD_TO_UZS).toLocaleString()} UZS</p>
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="bg-white border-t border-gray-200 mt-20 py-12">
        <div className="max-w-5xl mx-auto px-4 grid grid-cols-1 md:grid-cols-3 gap-8">
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 bg-orange-600 rounded-lg flex items-center justify-center">
                <Calculator className="text-white w-5 h-5" />
              </div>
              <span className="font-bold">Bojxona Eksperti</span>
            </div>
            <p className="text-sm text-gray-500 leading-relaxed">
              O'zbekiston Respublikasi bojxona qonunchiligi asosida TIFTN kodlarini aniqlash va to'lovlarni hisoblashda yordam beruvchi aqlli tizim.
            </p>
          </div>
          <div>
            <h4 className="font-bold mb-4 text-sm uppercase tracking-widest text-gray-400">Foydali havolalar</h4>
            <ul className="space-y-2 text-sm text-gray-600">
              <li><a href="https://customs.uz" target="_blank" className="hover:text-orange-600">Davlat Bojxona Qo'mitasi</a></li>
              <li><a href="#" className="hover:text-orange-600">TIFTN Ma'lumotnomasi</a></li>
              <li><a href="#" className="hover:text-orange-600">Bojxona Kalkulyatori</a></li>
            </ul>
          </div>
          <div>
            <h4 className="font-bold mb-4 text-sm uppercase tracking-widest text-gray-400">Bog'lanish</h4>
            <p className="text-sm text-gray-600">Savollar yoki takliflar bo'lsa, biz bilan bog'laning.</p>
            <div className="mt-4 flex gap-4">
              <div className="w-10 h-10 bg-gray-100 rounded-full flex items-center justify-center hover:bg-orange-100 hover:text-orange-600 transition-colors cursor-pointer">
                <History className="w-5 h-5" />
              </div>
            </div>
          </div>
        </div>
        <div className="max-w-5xl mx-auto px-4 mt-12 pt-8 border-t border-gray-100 text-center text-xs text-gray-400">
          © 2026 Bojxona Eksperti AI. Barcha huquqlar himoyalangan. 
          <br />
          <span className="mt-2 block italic">Ushbu ma'lumotlar sun'iy intellekt tomonidan taqdim etilgan va faqat tanishish uchun mo'ljallangan. Rasmiy ma'lumot uchun bojxona organlariga murojaat qiling.</span>
        </div>
      </footer>
    </div>
  );
}
