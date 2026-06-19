import { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Play, 
  Pause, 
  Settings2, 
  Wand2, 
  Download, 
  History, 
  Volume2,
  Trash2,
  AlertCircle,
  LogIn,
  LogOut,
  User as UserIcon,
  CloudLightning,
  Sparkles
} from 'lucide-react';
import { VoiceSelector } from './components/VoiceSelector';
import { AudioVisualizer } from './components/AudioVisualizer';
import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import { 
  collection, 
  doc, 
  setDoc, 
  deleteDoc, 
  onSnapshot, 
  query, 
  where, 
  orderBy, 
  serverTimestamp,
  limit
} from 'firebase/firestore';
import { 
  auth, 
  signInWithGoogle, 
  db, 
  handleFirestoreError, 
  OperationType 
} from './lib/firebase';

interface AudioEntry {
  id: string;
  text: string;
  voice: string;
  emotion: string;
  audio: string; // base64
  mimeType: string;
  timestamp: number; // millisecond timestamp for UI sorting
}

export default function App() {
  const [text, setText] = useState('');
  const [selectedVoice, setSelectedVoice] = useState('Kore');
  const [emotion, setEmotion] = useState('neutral');
  const [isGenerating, setIsGenerating] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentAudio, setCurrentAudio] = useState<{ audio: string; mimeType: string } | null>(null);
  const [history, setHistory] = useState<AudioEntry[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Authentication State
  const [user, setUser] = useState<User | null>(null);
  const [isAuthLoading, setIsAuthLoading] = useState(true);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const audioSourceRef = useRef<AudioBufferSourceNode | null>(null);

  // Handle Auth listener and Real-time Firestore sync
  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setIsAuthLoading(false);

      if (currentUser) {
        // Real-time Firestore Sync!
        const q = query(
          collection(db, 'audiotracks'),
          where('userId', '==', currentUser.uid),
          orderBy('timestamp', 'desc'),
          limit(24)
        );

        const unsubscribeSnapshot = onSnapshot(q, (snapshot) => {
          const entries: AudioEntry[] = [];
          snapshot.forEach((doc) => {
            const data = doc.data();
            // Convert Firestore Timestamp to millisecond Epoch
            const jsTimestamp = data.timestamp?.toMillis ? data.timestamp.toMillis() : Date.now();
            entries.push({
              id: doc.id,
              text: data.text || '',
              voice: data.voice || '',
              emotion: data.emotion || '',
              audio: data.audio || '',
              mimeType: data.mimeType || 'audio/wav',
              timestamp: jsTimestamp
            });
          });
          setHistory(entries);
        }, (err) => {
          handleFirestoreError(err, OperationType.LIST, 'audiotracks');
        });

        return () => {
          unsubscribeSnapshot();
        };
      } else {
        // Guest mode: Read history from localStorage
        const stored = localStorage.getItem('voxify_local_history');
        if (stored) {
          try {
            setHistory(JSON.parse(stored));
          } catch (e) {
            console.error("Local history error", e);
          }
        } else {
          setHistory([]);
        }
      }
    });

    return () => {
      unsubscribeAuth();
    };
  }, []);

  // Update local storage history if in guest mode
  useEffect(() => {
    if (!user && !isAuthLoading) {
      localStorage.setItem('voxify_local_history', JSON.stringify(history));
    }
  }, [history, user, isAuthLoading]);

  const generateAudio = async () => {
    if (!text.trim()) return;

    setIsGenerating(true);
    setError(null);
    try {
      const response = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, voice: selectedVoice, emotion }),
      });

      const data = await response.json();
      if (data.error) throw new Error(data.error);

      // Store in standard player config
      setCurrentAudio({ audio: data.audio, mimeType: data.mimeType || 'audio/wav' });
      
      const trackId = Math.random().toString(36).substring(7);

      if (user) {
        // Persist securely to Firestore for Authenticated User
        const docRef = doc(db, 'audiotracks', trackId);
        try {
          await setDoc(docRef, {
            id: trackId,
            userId: user.uid,
            text,
            voice: selectedVoice,
            emotion,
            audio: data.audio,
            mimeType: data.mimeType || 'audio/wav',
            timestamp: serverTimestamp() // Auto-synchronized secure date
          });
        } catch (dbErr: any) {
          handleFirestoreError(dbErr, OperationType.CREATE, `audiotracks/${trackId}`);
        }
      } else {
        // Guest Local Persistence fallback
        const newEntry: AudioEntry = {
          id: trackId,
          text,
          voice: selectedVoice,
          emotion,
          audio: data.audio,
          mimeType: data.mimeType || 'audio/wav',
          timestamp: Date.now(),
        };
        setHistory(prev => [newEntry, ...prev]);
      }
      
      // Play automatically
      playAudio(data.audio, data.mimeType || 'audio/wav');
    } catch (err: any) {
      setError(err.message || 'Failed to generate audio');
    } finally {
      setIsGenerating(false);
    }
  };

  const playAudio = async (base64: string, mimeType: string = 'audio/wav') => {
    try {
      // Disconnect and stop existing audio Context sources
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      if (audioSourceRef.current) {
        try {
          audioSourceRef.current.stop();
        } catch (e) {}
        audioSourceRef.current = null;
      }

      setIsPlaying(true);

      if (mimeType.includes('pcm')) {
        // Handle Raw PCM parameters
        if (!audioContextRef.current) {
          audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
        }
        const ctx = audioContextRef.current;
        if (ctx.state === 'suspended') {
          await ctx.resume();
        }
        
        const binaryString = atob(base64);
        const bytes = new Uint8Array(binaryString.length);
        for (let i = 0; i < binaryString.length; i++) {
          bytes[i] = binaryString.charCodeAt(i);
        }

        const pcm16 = new Int16Array(bytes.buffer);
        const float32 = new Float32Array(pcm16.length);
        for (let i = 0; i < pcm16.length; i++) {
          float32[i] = pcm16[i] / 32768.0;
        }

        const sampleRate = parseInt(mimeType.split('rate=')[1]) || 24000;
        const audioBuffer = ctx.createBuffer(1, float32.length, sampleRate);
        audioBuffer.getChannelData(0).set(float32);

        const source = ctx.createBufferSource();
        source.buffer = audioBuffer;
        source.connect(ctx.destination);
        source.onended = () => setIsPlaying(false);
        source.start(0);
        audioSourceRef.current = source;
      } else {
        // Handle fully synthesized self-contained WAV/MP3 container
        const audioUrl = `data:${mimeType};base64,${base64}`;
        const audio = new Audio(audioUrl);
        audioRef.current = audio;
        audio.onplay = () => setIsPlaying(true);
        audio.onended = () => setIsPlaying(false);
        audio.onerror = (e) => {
          console.error("Playback container error", e);
          setIsPlaying(false);
          setError("Codec or container playback failed.");
        };
        await audio.play();
      }
    } catch (err: any) {
      console.error('Playback exception:', err);
      setIsPlaying(false);
      if (err.name !== 'AbortError') {
        setError('Playback failed: ' + err.message);
      }
    }
  };

  const downloadAudio = (base64: string, filename: string, mimeType: string = 'audio/wav') => {
    const link = document.createElement('a');
    link.href = `data:${mimeType};base64,${base64}`;
    link.download = `${filename}.${mimeType.includes('wav') ? 'wav' : 'wav'}`;
    link.click();
  };

  const handleAuthAction = async () => {
    if (user) {
      setError(null);
      await signOut(auth);
    } else {
      setError(null);
      try {
        await signInWithGoogle();
      } catch (err: any) {
        setError(err.message || 'Login cancelled or failed');
      }
    }
  };

  const clearHistory = async () => {
    if (user) {
      // Clear Firestore user documents sequentially
      const deletePromises = history.map(async (entry) => {
        try {
          await deleteDoc(doc(db, 'audiotracks', entry.id));
        } catch (e) {
          console.error("Delete doc error", e);
        }
      });
      await Promise.all(deletePromises);
    } else {
      setHistory([]);
      localStorage.removeItem('voxify_local_history');
    }
  };

  const removeEntry = async (id: string) => {
    if (user) {
      try {
        await deleteDoc(doc(db, 'audiotracks', id));
      } catch (dbErr: any) {
        handleFirestoreError(dbErr, OperationType.DELETE, `audiotracks/${id}`);
      }
    } else {
      setHistory(prev => prev.filter(entry => entry.id !== id));
    }
  };

  return (
    <div id="app-root" className="min-h-screen bg-studio-bg flex flex-col md:flex-row overflow-hidden font-sans text-studio-text">
      {/* Sidebar - Settings */}
      <aside id="sidebar" className="w-full md:w-80 bg-studio-card border-r border-white/5 p-6 flex flex-col gap-6 overflow-y-auto shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-blue-600 rounded-xl flex items-center justify-center shadow-lg shadow-blue-500/20 animate-pulse">
            <Volume2 className="text-white" size={24} />
          </div>
          <div>
            <h1 className="text-lg font-bold tracking-tight text-white flex items-center gap-1.5">
              <span>Voxify AI</span>
              <Sparkles className="text-yellow-400 fill-yellow-400" size={12} />
            </h1>
            <p className="text-[10px] text-slate-500 font-mono uppercase tracking-widest">TTS Cloud Studio</p>
          </div>
        </div>

        {/* Firebase Authentication Sync Card */}
        <div id="auth-box" className="p-4 rounded-xl bg-slate-900/40 border border-white/5 space-y-3">
          {isAuthLoading ? (
            <div className="flex items-center justify-center py-2 gap-2 text-xs text-slate-500">
              <div className="w-4 h-4 border-2 border-slate-600 border-t-blue-400 rounded-full animate-spin" />
              <span>Verifying authorization...</span>
            </div>
          ) : user ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                {user.photoURL ? (
                  <img src={user.photoURL} alt={user.displayName || "User"} className="w-8 h-8 rounded-full border border-blue-500/30" referrerPolicy="no-referrer" />
                ) : (
                  <div className="w-8 h-8 rounded-full bg-blue-500 flex items-center justify-center text-white text-xs font-bold">
                    {user.displayName?.charAt(0) || "U"}
                  </div>
                )}
                <div className="overflow-hidden">
                  <p className="text-xs font-semibold text-white truncate">{user.displayName}</p>
                  <p className="text-[10px] text-slate-400 truncate flex items-center gap-1">
                    <CloudLightning size={10} className="text-green-400" />
                    <span>Real-time Sync Enabled</span>
                  </p>
                </div>
              </div>
              <button
                onClick={handleAuthAction}
                className="w-full flex items-center justify-center gap-2 py-2 px-3 text-xs font-medium text-red-400 hover:text-white hover:bg-red-500/10 rounded-lg border border-red-500/20 hover:border-red-500/40 transition-all cursor-pointer"
              >
                <LogOut size={12} />
                <span>Sign Out Account</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Unlock permanent cloud backup, audio library sync, and secure history sharing.
              </p>
              <button
                onClick={handleAuthAction}
                className="w-full flex items-center justify-center gap-2 py-2 px-3 text-xs font-medium bg-blue-600 text-white hover:bg-blue-500 rounded-lg border border-transparent shadow-md hover:shadow-blue-600/10 transition-all cursor-pointer"
              >
                <LogIn size={12} />
                <span>Sign in with Google</span>
              </button>
            </div>
          )}
        </div>

        <VoiceSelector selectedVoice={selectedVoice} onSelect={setSelectedVoice} />

        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <Settings2 size={18} className="text-blue-400" />
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Expression
            </h3>
          </div>
          <select 
            value={emotion}
            onChange={(e) => setEmotion(e.target.value)}
            className="w-full bg-studio-bg border border-white/5 rounded-lg p-2.5 text-sm outline-none focus:border-blue-500/50 transition-colors cursor-pointer"
          >
            <option value="neutral">Neutral / Standard</option>
            <option value="cheerful">Cheerful & Energetic</option>
            <option value="serious">Serious & Authoritative</option>
            <option value="whispered">Whispered / Soft</option>
            <option value="excited">Excited & Fast</option>
            <option value="calm">Calm & Soothing</option>
          </select>
        </div>

        <div className="mt-auto pt-4 border-t border-white/5">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <History size={16} className="text-slate-500" />
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                {user ? "Cloud Library" : "Guest Sandbox"}
              </h3>
            </div>
            {history.length > 0 && (
              <button 
                onClick={clearHistory}
                className="text-[10px] text-slate-500 hover:text-red-400 transition-colors uppercase tracking-tighter"
              >
                Clear All
              </button>
            )}
          </div>
          
          <div className="space-y-2 max-h-60 overflow-y-auto pr-2 custom-scrollbar">
            <AnimatePresence>
              {history.map((entry) => (
                <motion.div
                  key={entry.id}
                  initial={{ opacity: 0, x: -20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 20 }}
                  className="bg-studio-bg/50 border border-white/5 rounded-lg p-3 group"
                >
                  <p className="text-[10px] text-slate-300 line-clamp-1 mb-2">"{entry.text}"</p>
                  <div className="flex items-center justify-between">
                    <span className="text-[9px] font-mono text-slate-500">
                      {entry.voice} • {entry.emotion}
                    </span>
                    <div className="flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button onClick={() => playAudio(entry.audio, entry.mimeType)} className="p-1 hover:text-blue-400 cursor-pointer"><Play size={12} /></button>
                      <button onClick={() => downloadAudio(entry.audio, `voxify_${entry.id}`, entry.mimeType)} className="p-1 hover:text-green-400 cursor-pointer"><Download size={12} /></button>
                      <button onClick={() => removeEntry(entry.id)} className="p-1 hover:text-red-400 cursor-pointer"><Trash2 size={12} /></button>
                    </div>
                  </div>
                </motion.div>
              ))}
            </AnimatePresence>
            {history.length === 0 && (
              <p className="text-center py-8 text-xs text-slate-600 italic">No historical speech yet</p>
            )}
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main id="main-content" className="flex-1 flex flex-col relative">
        {/* Background Visual Element */}
        <div className="absolute inset-0 z-0 opacity-20 pointer-events-none overflow-hidden">
          <div className="absolute top-[-10%] right-[-10%] w-[50%] h-[50%] bg-blue-600/20 blur-[120px] rounded-full" />
          <div className="absolute bottom-[-10%] left-[-10%] w-[40%] h-[40%] bg-purple-600/10 blur-[100px] rounded-full" />
        </div>

        <div className="z-10 flex-1 flex flex-col p-8 md:p-12 overflow-y-auto">
          <div className="max-w-4xl w-full mx-auto flex-1 flex flex-col">
            <div className="mb-12">
              <span className="text-[10px] font-mono p-1 px-2 bg-blue-500/10 border border-blue-500/30 text-blue-400 rounded-md uppercase tracking-widest mb-4 inline-block">
                Mode: Generative Speech Studio
              </span>
              <h2 className="text-4xl font-bold tracking-tight text-white mb-4">
                What should we <span className="text-blue-500">voice</span> today?
              </h2>
              <p className="text-slate-400 max-w-xl">
                Enter your text below. Gemini 3.1 TTS uses state-of-the-art neural synthesis to create human-like speech with emotional nuance.
              </p>
            </div>

            <div className="flex-1 relative flex flex-col gap-6">
              <div className="relative group">
                <textarea
                  id="text-input"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="Paste your script here... (e.g. Welcome to the future of AI narration.)"
                  className="w-full h-64 md:h-80 bg-studio-card/30 backdrop-blur-sm border border-white/10 rounded-2xl p-6 text-lg outline-none focus:border-blue-500/30 transition-all resize-none placeholder:text-slate-700 text-white"
                />
                <div className="absolute bottom-4 right-4 flex items-center gap-2 text-[10px] font-mono text-slate-600">
                  <span>{text.length} characters</span>
                  <span>|</span>
                  <span>Max 5000</span>
                </div>
              </div>

              {error && (
                <motion.div 
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="bg-red-500/10 border border-red-500/20 text-red-400 p-4 rounded-xl flex items-start gap-3"
                >
                  <AlertCircle size={18} className="shrink-0 mt-0.5" />
                  <div className="text-sm">
                    <p className="font-bold">System Warning</p>
                    <p className="opacity-80">{error}</p>
                    <button onClick={() => setError(null)} className="mt-2 text-xs underline decoration-red-400/30 hover:decoration-red-400 cursor-pointer">Dismiss</button>
                  </div>
                </motion.div>
              )}

              <div className="flex flex-col md:flex-row items-center gap-4">
                <motion.button
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.98 }}
                  disabled={!text.trim() || isGenerating}
                  onClick={generateAudio}
                  className={`flex-1 w-full md:w-auto h-16 rounded-2xl font-bold flex items-center justify-center gap-3 transition-all cursor-pointer ${
                    !text.trim() || isGenerating
                      ? "bg-slate-800 text-slate-500 cursor-not-allowed"
                      : "bg-blue-600 hover:bg-blue-500 text-white shadow-xl shadow-blue-600/20"
                  }`}
                >
                  {isGenerating ? (
                    <>
                      <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      <span>Synthesizing...</span>
                    </>
                  ) : (
                    <>
                      <Wand2 size={20} />
                      <span>Synthesize Speech</span>
                    </>
                  )}
                </motion.button>

                {currentAudio && (
                  <div className="flex items-center gap-2 bg-studio-card/80 border border-white/5 p-2 rounded-2xl h-16 px-4">
                    <button 
                      onClick={() => playAudio(currentAudio.audio, currentAudio.mimeType)}
                      className="w-12 h-12 bg-white/10 hover:bg-white/20 rounded-xl flex items-center justify-center transition-colors text-white cursor-pointer"
                    >
                      {isPlaying ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" />}
                    </button>
                    <div className="w-32 md:w-64 px-4 overflow-hidden">
                       <AudioVisualizer isPlaying={isPlaying} />
                    </div>
                    <button 
                      onClick={() => downloadAudio(currentAudio.audio, 'voxify_export', currentAudio.mimeType)}
                      className="w-12 h-12 text-slate-400 hover:text-white transition-colors flex items-center justify-center cursor-pointer"
                    >
                      <Download size={20} />
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Footer info */}
        <footer className="z-10 p-6 flex flex-col md:flex-row items-center justify-between text-[10px] text-slate-600 uppercase tracking-widest gap-4">
          <div className="flex items-center gap-6">
            <span>Powered by Gemini 3.1 Flash TTS</span>
            <span className="hidden md:inline">•</span>
            <span>Sample Rate: 24kHz</span>
          </div>
          <div className="flex items-center gap-4">
             <a href="#" className="hover:text-slate-400 transition-colors">Documentation</a>
             <a href="#" className="hover:text-slate-400 transition-colors">Privacy</a>
             <div className="w-2 h-2 rounded-full bg-green-500 animate-pulse ml-2" />
             <span className="text-green-500/70 shadow-lg shadow-green-500/20">Studio Online</span>
          </div>
        </footer>
      </main>

      <style dangerouslySetInnerHTML={{ __html: `
        .custom-scrollbar::-webkit-scrollbar {
          width: 2px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background: transparent;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb {
          background: rgba(255, 255, 255, 0.1);
          border-radius: 10px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover {
          background: rgba(255, 255, 255, 0.2);
        }
      `}} />
    </div>
  );
}
