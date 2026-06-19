import { motion } from "motion/react";

interface AudioVisualizerProps {
  isPlaying: boolean;
}

export function AudioVisualizer({ isPlaying }: AudioVisualizerProps) {
  const bars = Array.from({ length: 40 });

  return (
    <div id="audio-visualizer" className="h-12 flex items-center justify-center gap-[2px]">
      {bars.map((_, i) => (
        <motion.div
          key={i}
          animate={{
            height: isPlaying ? [10, Math.random() * 40 + 10, 10] : 4,
            opacity: isPlaying ? [0.4, 1, 0.4] : 0.2
          }}
          transition={{
            duration: 0.5 + Math.random() * 0.5,
            repeat: Infinity,
            ease: "easeInOut"
          }}
          className="w-1 bg-blue-500 rounded-full"
        />
      ))}
    </div>
  );
}
