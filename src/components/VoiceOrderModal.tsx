import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Mic,
  MicOff,
  X,
  Volume2,
  ArrowRight,
  Sparkles,
  CheckCircle2,
} from 'lucide-react';
import type { Dish } from '../types/fusion.ts';
import { parseVoiceOrderCommand } from '../utils/ordering.ts';
import {
  playOrderFeedbackTone,
  speakHindiHinglish,
  stopSpeaking,
} from '../utils/accessibilityAudio.ts';
import { FoodImage } from './FoodImage.tsx';

interface VoiceOrderModalProps {
  isOpen: boolean;
  dishes: Dish[];
  onConfirmVoiceSelection: (
    primaryDish: Dish,
    quantity: number,
    specialInstructions: string
  ) => void;
  onClose: () => void;
}

const SAMPLE_VOICE_PHRASES = [
  'Mujhe ek Butter Chicken chahiye',
  'मुझे दो बटर पनीर चाहिए कम तीखा',
  '2 Masala Biryani chahiye',
  'Ek Tandoori Chicken aur Cheese Naan',
];

export const VoiceOrderModal: React.FC<VoiceOrderModalProps> = ({
  isOpen,
  dishes,
  onConfirmVoiceSelection,
  onClose,
}) => {
  const [transcript, setTranscript] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [statusMessage, setStatusMessage] = useState(
    'माइक बटन दबाएं और बोलें: "मुझे एक बटर चिकन चाहिए"'
  );

  useEffect(() => {
    if (isOpen) {
      setTranscript('');
      setIsListening(false);
      setStatusMessage('माइक बटन दबाएं और बोलें: "मुझे एक बटर चिकन चाहिए"');
    }
    return () => {
      stopSpeaking();
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const parsedResult = parseVoiceOrderCommand(transcript, dishes);

  const handleStartListening = () => {
    playOrderFeedbackTone('tap');
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: any; webkitSpeechRecognition?: any })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: any })
        .webkitSpeechRecognition;

    if (!SpeechRec) {
      setStatusMessage(
        'आपके ब्राउज़र में माइक उपलब्ध नहीं है। नीचे दिए गए उदाहरण चुनें या टाइप करें।'
      );
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = 'hi-IN';
      rec.interimResults = true;
      setIsListening(true);
      setStatusMessage('🎙️ सुन रहे हैं... कृपया बोलें (Listening...)');

      rec.onresult = (event: any) => {
        const spoken = Array.from(event.results || [])
          .map((r: any) => r[0]?.transcript || '')
          .join(' ');
        setTranscript(spoken);
      };

      rec.onerror = () => {
        setIsListening(false);
        setStatusMessage(
          'माइक की अनुमति नहीं मिली। आप नीचे बटन दबाकर या बोलने वाला वाक्य चुनकर ऑर्डर कर सकते हैं।'
        );
      };

      rec.onend = () => {
        setIsListening(false);
        setStatusMessage('✅ हमने आपकी बात सुन ली है! नीचे अपना खाना देखें:');
        playOrderFeedbackTone('add');
      };

      rec.start();
    } catch {
      setIsListening(false);
    }
  };

  const handleApplyPhrase = (phrase: string) => {
    playOrderFeedbackTone('add');
    setTranscript(phrase);
    const res = parseVoiceOrderCommand(phrase, dishes);
    if (res.matchedItems.length > 0) {
      const first = res.matchedItems[0];
      speakHindiHinglish(
        `आपने मांगा है ${first.dish.name}, मात्रा ${first.quantity}, कीमत ${
          first.dish.price * first.quantity
        } रुपये। ऑर्डर करने के लिए नारंगी बटन दबाएं।`
      );
    }
  };

  return (
    <AnimatePresence>
      <div
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/85 backdrop-blur-md p-0 sm:p-4"
        role="dialog"
        aria-modal="true"
        aria-label="Voice Ordering Assistant"
      >
        <motion.div
          initial={{ y: '100%', opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: '100%', opacity: 0 }}
          className="relative w-full max-w-lg bg-[#160F0B] border-t-2 sm:border-2 border-[#F26522]/40 rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden p-5 sm:p-6 space-y-5 text-[#F9F4EF]"
        >
          {/* Header */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-2xl bg-[#F26522]/20 border border-[#F26522]/40 flex items-center justify-center text-[#F26522]">
                <Mic className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-serif-display text-xl sm:text-2xl font-bold text-white">
                  🎤 बोलकर ऑर्डर करें (Voice Order)
                </h2>
                <p className="text-xs text-[#C4B29F]">
                  हिंदी या इंग्लिश में बोलें: &ldquo;Mujhe ek Butter Chicken chahiye&rdquo;
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close voice order assistant"
              className="w-9 h-9 rounded-full bg-[#2A1D16] hover:bg-[#38271E] text-[#E5D5C5] flex items-center justify-center"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Big Microphone Trigger */}
          <div className="bg-[#1F1510] border border-[#38261C] rounded-3xl p-5 text-center space-y-3">
            <button
              type="button"
              onClick={handleStartListening}
              className={`w-20 h-20 rounded-full mx-auto flex items-center justify-center shadow-2xl transition-all ${
                isListening
                  ? 'bg-red-600 text-white animate-pulse ring-8 ring-red-500/30'
                  : 'bg-gradient-to-br from-[#F26522] to-[#E04F16] hover:scale-105 text-white shadow-[#F26522]/40'
              }`}
            >
              {isListening ? (
                <MicOff className="w-9 h-9" />
              ) : (
                <Mic className="w-9 h-9" />
              )}
            </button>

            <p className="text-sm font-bold text-[#F9F4EF]">{statusMessage}</p>

            {/* Editable Voice / Text Box */}
            <input
              type="text"
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              placeholder='यहाँ बोलें या लिखें: "Mujhe ek Butter Chicken chahiye"'
              aria-label="Voice order transcript"
              className="w-full px-4 py-3 rounded-2xl bg-[#120C09] border border-[#422D21] text-sm font-semibold text-white placeholder-[#7D6859] text-center focus:outline-none focus:border-[#F26522]"
            />
          </div>

          {/* Quick Tap Voice Phrase Examples */}
          <div className="space-y-2">
            <p className="text-xs font-bold uppercase tracking-wider text-[#9E8A78]">
              एक टैप में बोलें / उदाहरण चुनें (Try saying):
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {SAMPLE_VOICE_PHRASES.map((phrase) => (
                <button
                  key={phrase}
                  type="button"
                  onClick={() => handleApplyPhrase(phrase)}
                  className="px-3.5 py-2.5 rounded-2xl bg-[#1F1510] hover:bg-[#2A1D16] border border-[#38261C] text-left text-xs font-semibold text-[#E5D5C5] flex items-center gap-2 transition-colors"
                >
                  <Volume2 className="w-4 h-4 text-[#F26522] shrink-0" />
                  <span className="truncate">&ldquo;{phrase}&rdquo;</span>
                </button>
              ))}
            </div>
          </div>

          {/* Matched Dish Confirmation Preview */}
          {parsedResult.matchedItems.length > 0 && (
            <div className="bg-emerald-500/10 border-2 border-emerald-500/40 rounded-3xl p-4 space-y-3">
              <div className="flex items-center gap-2 text-emerald-300 text-xs font-bold">
                <CheckCircle2 className="w-4 h-4" />
                <span>पहचाना गया ऑर्डर (Identified Dish &amp; Quantity):</span>
              </div>

              {parsedResult.matchedItems.map((item) => (
                <div
                  key={item.dish.id}
                  className="flex items-center justify-between gap-3 bg-[#160F0B] p-3 rounded-2xl border border-[#2F2017]"
                >
                  <div className="flex items-center gap-3">
                    <FoodImage
                      src={item.dish.image}
                      alt={item.dish.name}
                      className="w-14 h-14 rounded-xl object-cover shrink-0"
                    />
                    <div>
                      <h3 className="text-base font-bold text-white">
                        {item.dish.name}
                      </h3>
                      <p className="text-xs text-[#C4B29F]">
                        मात्रा (Quantity):{' '}
                        <strong className="text-[#F26522]">× {item.quantity}</strong>
                      </p>
                    </div>
                  </div>
                  <div className="text-right font-mono text-lg font-extrabold text-[#F26522]">
                    ₹{item.dish.price * item.quantity}
                  </div>
                </div>
              ))}

              <button
                type="button"
                onClick={() => {
                  const primary = parsedResult.matchedItems[0];
                  onConfirmVoiceSelection(
                    primary.dish,
                    primary.quantity,
                    parsedResult.specialInstructions
                  );
                }}
                className="w-full py-4 px-5 rounded-2xl bg-gradient-to-r from-[#F26522] to-[#E04F16] hover:from-[#FF7433] hover:to-[#F26522] text-white font-extrabold text-base shadow-xl flex items-center justify-center gap-2"
              >
                <span>हाँ, यह ऑर्डर आगे बढ़ाएं (Confirm Selection)</span>
                <ArrowRight className="w-5 h-5" />
              </button>
            </div>
          )}
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
