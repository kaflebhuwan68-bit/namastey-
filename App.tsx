
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { GoogleGenAI, LiveServerMessage, Modality } from '@google/genai';
import { decode, decodeAudioData, createBlob } from './utils/audioUtils';
import { TranscriptionEntry } from './types';

const APP_NAME = "नमस्ते नेपाली";
const SYSTEM_INSTRUCTION = "You are a friendly, helpful, and culturally aware Nepali AI assistant named 'नमस्ते नेपाली'. Your primary language is Nepali. You speak naturally and warmly. If users speak English, you can understand and reply, but prioritize Nepali unless requested otherwise. Use polite honorifics (Hajur, Tapai). Help with translations, general knowledge, or just friendly conversation.";

const App: React.FC = () => {
  const [isConnected, setIsConnected] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [transcripts, setTranscripts] = useState<TranscriptionEntry[]>([]);
  const [error, setError] = useState<string | null>(null);

  const sessionRef = useRef<any>(null);
  const nextStartTimeRef = useRef(0);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const sourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const streamRef = useRef<MediaStream | null>(null);

  const transcriptsEndRef = useRef<HTMLDivElement>(null);

  // Buffer for transcript accumulation
  const currentInputTranscription = useRef('');
  const currentOutputTranscription = useRef('');

  const scrollToBottom = () => {
    transcriptsEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [transcripts]);

  const stopConversation = useCallback(() => {
    if (sessionRef.current) {
      sessionRef.current.close();
      sessionRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    sourcesRef.current.forEach(source => source.stop());
    sourcesRef.current.clear();
    setIsConnected(false);
    setIsConnecting(false);
  }, []);

  const startConversation = async () => {
    try {
      setIsConnecting(true);
      setError(null);

      const ai = new GoogleGenAI({ apiKey: process.env.API_KEY || '' });
      
      const inputCtx = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 16000 });
      const outputCtx = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });
      inputAudioCtxRef.current = inputCtx;
      outputAudioCtxRef.current = outputCtx;

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const sessionPromise = ai.live.connect({
        model: 'gemini-2.5-flash-native-audio-preview-12-2025',
        callbacks: {
          onopen: () => {
            console.log('Session opened');
            setIsConnected(true);
            setIsConnecting(false);

            const source = inputCtx.createMediaStreamSource(stream);
            const scriptProcessor = inputCtx.createScriptProcessor(4096, 1, 1);
            
            scriptProcessor.onaudioprocess = (e) => {
              const inputData = e.inputBuffer.getChannelData(0);
              const pcmBlob = createBlob(inputData);
              sessionPromise.then((session) => {
                if (session) {
                  session.sendRealtimeInput({ media: pcmBlob });
                }
              });
            };

            source.connect(scriptProcessor);
            scriptProcessor.connect(inputCtx.destination);
          },
          onmessage: async (message: LiveServerMessage) => {
            // Handle Transcription
            if (message.serverContent?.outputTranscription) {
              currentOutputTranscription.current += message.serverContent.outputTranscription.text;
            } else if (message.serverContent?.inputTranscription) {
              currentInputTranscription.current += message.serverContent.inputTranscription.text;
            }

            if (message.serverContent?.turnComplete) {
              if (currentInputTranscription.current) {
                setTranscripts(prev => [...prev, {
                  role: 'user',
                  text: currentInputTranscription.current,
                  timestamp: new Date()
                }]);
              }
              if (currentOutputTranscription.current) {
                setTranscripts(prev => [...prev, {
                  role: 'assistant',
                  text: currentOutputTranscription.current,
                  timestamp: new Date()
                }]);
              }
              currentInputTranscription.current = '';
              currentOutputTranscription.current = '';
            }

            // Handle Audio Data
            const base64Audio = message.serverContent?.modelTurn?.parts[0]?.inlineData?.data;
            if (base64Audio) {
              const audioCtx = outputAudioCtxRef.current;
              if (audioCtx) {
                nextStartTimeRef.current = Math.max(nextStartTimeRef.current, audioCtx.currentTime);
                const audioBuffer = await decodeAudioData(decode(base64Audio), audioCtx, 24000, 1);
                const source = audioCtx.createBufferSource();
                source.buffer = audioBuffer;
                source.connect(audioCtx.destination);
                source.addEventListener('ended', () => {
                  sourcesRef.current.delete(source);
                });
                source.start(nextStartTimeRef.current);
                nextStartTimeRef.current += audioBuffer.duration;
                sourcesRef.current.add(source);
              }
            }

            // Handle Interruption
            if (message.serverContent?.interrupted) {
              sourcesRef.current.forEach(s => s.stop());
              sourcesRef.current.clear();
              nextStartTimeRef.current = 0;
            }
          },
          onerror: (e) => {
            console.error('Session error:', e);
            setError('सञ्जालमा समस्या आयो। कृपया फेरि प्रयास गर्नुहोस्।');
            stopConversation();
          },
          onclose: () => {
            console.log('Session closed');
            stopConversation();
          }
        },
        config: {
          responseModalities: [Modality.AUDIO],
          systemInstruction: SYSTEM_INSTRUCTION,
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } }
          },
          outputAudioTranscription: {},
          inputAudioTranscription: {},
        }
      });

      sessionRef.current = await sessionPromise;
    } catch (err: any) {
      console.error('Failed to start conversation:', err);
      setError('माइक्रोफोन अनुमति वा सञ्जालमा समस्या देखियो।');
      setIsConnecting(false);
    }
  };

  return (
    <div className="flex flex-col h-screen bg-[#FDFCFB] text-slate-800 overflow-hidden">
      {/* Header */}
      <header className="flex items-center justify-between px-6 py-4 bg-white border-b border-slate-100 shadow-sm z-10">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-red-600 rounded-full flex items-center justify-center text-white text-xl font-bold shadow-md">
            न
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900 leading-tight">{APP_NAME}</h1>
            <p className="text-xs text-slate-500 font-medium">Gemini Live AI Powered</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {isConnected && (
            <span className="flex items-center gap-1.5 px-3 py-1 bg-green-50 text-green-600 text-xs font-semibold rounded-full border border-green-100">
              <span className="w-2 h-2 bg-green-500 rounded-full animate-pulse" />
              अनलाइन
            </span>
          )}
          <button 
            className="p-2 text-slate-400 hover:text-slate-600 transition-colors"
            title="Help"
          >
            <i className="fa-solid fa-circle-question text-lg" />
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 overflow-y-auto px-4 py-6 md:px-12 lg:px-24">
        {transcripts.length === 0 && !isConnected && !isConnecting && (
          <div className="flex flex-col items-center justify-center h-full text-center max-w-md mx-auto space-y-6">
            <div className="w-24 h-24 bg-red-50 rounded-full flex items-center justify-center">
              <i className="fa-solid fa-microphone-lines text-red-500 text-4xl" />
            </div>
            <div className="space-y-2">
              <h2 className="text-2xl font-bold text-slate-900">नमस्ते! म तपाईँको नेपाली साथी।</h2>
              <p className="text-slate-500">
                तपाईँ मसँग नेपालीमा कुरा गर्न सक्नुहुन्छ। सुरु गर्नको लागि तलको बटन थिच्नुहोस्।
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3 w-full">
              <div className="p-3 bg-white border border-slate-100 rounded-xl text-sm font-medium shadow-sm">
                "नेपालको बारेमा भन्नुहोस्"
              </div>
              <div className="p-3 bg-white border border-slate-100 rounded-xl text-sm font-medium shadow-sm">
                "कस्तो छ आजको मौसम?"
              </div>
            </div>
          </div>
        )}

        <div className="space-y-6 max-w-3xl mx-auto">
          {transcripts.map((entry, idx) => (
            <div 
              key={idx} 
              className={`flex ${entry.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div 
                className={`max-w-[85%] px-4 py-3 rounded-2xl shadow-sm ${
                  entry.role === 'user' 
                    ? 'bg-red-600 text-white rounded-tr-none' 
                    : 'bg-white border border-slate-100 text-slate-800 rounded-tl-none'
                }`}
              >
                <p className="text-sm md:text-base leading-relaxed">{entry.text}</p>
                <span className={`text-[10px] mt-1 block opacity-70 ${entry.role === 'user' ? 'text-white' : 'text-slate-400'}`}>
                  {entry.timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>
            </div>
          ))}
          <div ref={transcriptsEndRef} />
        </div>

        {isConnecting && (
          <div className="flex justify-center py-10">
            <div className="flex flex-col items-center gap-4">
              <div className="flex gap-1">
                <span className="w-2 h-8 bg-red-200 rounded-full animate-[bounce_1s_infinite_0.1s]" />
                <span className="w-2 h-12 bg-red-400 rounded-full animate-[bounce_1s_infinite_0.2s]" />
                <span className="w-2 h-10 bg-red-600 rounded-full animate-[bounce_1s_infinite_0.3s]" />
                <span className="w-2 h-14 bg-red-400 rounded-full animate-[bounce_1s_infinite_0.4s]" />
                <span className="w-2 h-8 bg-red-200 rounded-full animate-[bounce_1s_infinite_0.5s]" />
              </div>
              <p className="text-sm font-medium text-slate-500 animate-pulse">जोडिदै छ...</p>
            </div>
          </div>
        )}

        {error && (
          <div className="max-w-md mx-auto mt-6 p-4 bg-red-50 border border-red-100 rounded-xl text-red-600 text-sm flex items-center gap-3">
            <i className="fa-solid fa-triangle-exclamation" />
            <p>{error}</p>
          </div>
        )}
      </main>

      {/* Footer Controls */}
      <footer className="p-6 bg-white border-t border-slate-100 shadow-[0_-4px_20px_rgba(0,0,0,0.03)]">
        <div className="max-w-md mx-auto flex items-center justify-center gap-8">
          {/* Status Indicator for Mobile/Visual */}
          <div className="hidden md:flex flex-col items-center gap-1 w-20">
             <i className={`fa-solid fa-waveform ${isConnected ? 'text-red-500' : 'text-slate-300'} transition-colors`} />
             <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Audio</span>
          </div>

          {/* Main Action Button */}
          <button
            onClick={isConnected ? stopConversation : startConversation}
            disabled={isConnecting}
            className={`group relative w-20 h-20 rounded-full flex items-center justify-center transition-all duration-300 shadow-lg ${
              isConnected 
                ? 'bg-red-600 hover:bg-red-700 shadow-red-200' 
                : 'bg-white border-2 border-slate-100 hover:border-red-500 text-slate-400 hover:text-red-500'
            } ${isConnecting ? 'opacity-50 cursor-not-allowed' : 'active:scale-95'}`}
          >
            {isConnected ? (
              <div className="flex items-center justify-center">
                <div className="absolute inset-0 rounded-full bg-red-500/20 animate-ping" />
                <i className="fa-solid fa-square text-2xl text-white" />
              </div>
            ) : (
              <i className="fa-solid fa-microphone text-3xl" />
            )}
          </button>

          <div className="hidden md:flex flex-col items-center gap-1 w-20">
             <i className={`fa-solid fa-language ${isConnected ? 'text-red-500' : 'text-slate-300'} transition-colors`} />
             <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Nepali</span>
          </div>
        </div>
        <p className="text-center mt-4 text-[10px] text-slate-400 font-medium uppercase tracking-widest">
          {isConnected ? "बोल्नुहोस्... म सुन्दै छु" : "सुरु गर्न थिच्नुहोस्"}
        </p>
      </footer>
    </div>
  );
};

export default App;
