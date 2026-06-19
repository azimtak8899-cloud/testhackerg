import { motion } from "motion/react";
import { User, Volume2 } from "lucide-react";

interface Voice {
  id: string;
  name: string;
  description: string;
  gender: 'M' | 'F' | 'N';
}

const VOICES: Voice[] = [
  { id: 'Kore', name: 'Kore', description: 'Clear and professional', gender: 'F' },
  { id: 'Zephyr', name: 'Zephyr', description: 'Warm and conversational', gender: 'M' },
  { id: 'Puck', name: 'Puck', description: 'Energetic and bright', gender: 'N' },
  { id: 'Charon', name: 'Charon', description: 'Deep and authoritative', gender: 'M' },
  { id: 'Fenrir', name: 'Fenrir', description: 'Steady and calm', gender: 'M' },
];

interface VoiceSelectorProps {
  selectedVoice: string;
  onSelect: (id: string) => void;
}

export function VoiceSelector({ selectedVoice, onSelect }: VoiceSelectorProps) {
  return (
    <div id="voice-selector" className="space-y-4">
      <div className="flex items-center gap-2 mb-4">
        <Volume2 size={18} className="text-blue-400" />
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
          Voice Character
        </h3>
      </div>
      <div className="grid grid-cols-1 gap-2">
        {VOICES.map((voice) => (
          <motion.button
            key={voice.id}
            whileHover={{ x: 4 }}
            whileTap={{ scale: 0.98 }}
            onClick={() => onSelect(voice.id)}
            className={`w-full flex items-center justify-between p-3 rounded-lg border transition-all ${
              selectedVoice === voice.id
                ? "bg-blue-500/10 border-blue-500/50 text-blue-400"
                : "bg-studio-card/50 border-white/5 text-slate-400 hover:border-white/10 hover:bg-studio-card"
            }`}
          >
            <div className="flex items-center gap-3">
              <div className={`w-8 h-8 rounded-full flex items-center justify-center ${
                selectedVoice === voice.id ? "bg-blue-500 text-white" : "bg-slate-800"
              }`}>
                <User size={16} />
              </div>
              <div className="text-left">
                <p className="text-sm font-medium">{voice.name}</p>
                <p className="text-[10px] opacity-60">{voice.description}</p>
              </div>
            </div>
            <div className="text-[10px] font-mono opacity-40">
              {voice.gender}
            </div>
          </motion.button>
        ))}
      </div>
    </div>
  );
}
